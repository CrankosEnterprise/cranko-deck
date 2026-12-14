package com.crankodeck.cam;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.util.Size;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

public class CamService extends Service {
    public static final String ACTION_PC_DISCONNECTED = "com.crankodeck.cam.ACTION_PC_DISCONNECTED";
    private static final String CHANNEL_ID = "cranko_cam_channel";
    private static final int NOTIF_ID = 42;
    private static final long DISCONNECT_TOLERANCE_MS = 12000L;
    private static final long WATCHDOG_INTERVAL_MS = 2500L;

    private HandlerThread camThread;
    private Handler camHandler;
    private ExecutorService netExec;

    private CameraDevice cameraDevice;
    private CameraCaptureSession captureSession;
    private ImageReader imageReader;

    private volatile boolean camActive = false;

    private volatile int port = 8765;
    private volatile String token = "";
    private volatile String facing = "environment";
    private volatile String wantedDeviceId = "";
    private volatile int targetW = 1280;
    private volatile int targetH = 720;
    private volatile int targetFps = 30;
    private volatile int quality = 78;

    private volatile String activeCameraId = "";
    private volatile boolean activeIsFront = false;
    private volatile int chosenW = 0;
    private volatile int chosenH = 0;

    private final AtomicBoolean sending = new AtomicBoolean(false);
    private final AtomicInteger capturedCount = new AtomicInteger(0);
    private final AtomicInteger sendErrorCount = new AtomicInteger(0);
    private volatile long lastFrameSentMs = 0;
    private volatile long lastPcOkMs = 0;
    private volatile long lastMetaMs = 0;
    private volatile String lastError = "";

    private final Runnable disconnectWatchdog = new Runnable() {
        @Override
        public void run() {
            if (!camActive) return;
            long now = System.currentTimeMillis();
            if (lastPcOkMs > 0 && (now - lastPcOkMs) > DISCONNECT_TOLERANCE_MS) {
                onPcDisconnected();
                return;
            }
            if (camHandler != null) camHandler.postDelayed(this, WATCHDOG_INTERVAL_MS);
        }
    };

    private void onPcDisconnected() {
        camActive = false;
        closeCamera();
        try {
            Intent bc = new Intent(ACTION_PC_DISCONNECTED);
            bc.setPackage(getPackageName());
            sendBroadcast(bc);
        } catch (Exception ignored) {}
        try {
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(home);
        } catch (Exception ignored) {}
        try { stopForeground(true); } catch (Exception ignored) {}
        stopSelf();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        camThread = new HandlerThread("CrankoCamThread");
        camThread.start();
        camHandler = new Handler(camThread.getLooper());
        netExec = Executors.newSingleThreadExecutor();
        ensureChannel();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Cranko Cam", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Serviço discreto de webcam do Cranko Deck");
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.createNotificationChannel(ch);
        }
    }

    private void updateForegroundNotif() {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);

        Notification.Builder b = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
        b.setContentTitle("Cranko Cam ativo")
         .setContentText("Câmera " + ("user".equals(facing) ? "frontal" : "traseira") + " transmitindo para o PC via USB")
         .setSmallIcon(android.R.drawable.presence_video_online)
         .setContentIntent(pi)
         .setOngoing(true);
        Notification n = b.build();

        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA);
        } else {
            startForeground(NOTIF_ID, n);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getStringExtra("action") : "start";
        if ("stop".equals(action) || "stop_cam".equals(action)) {
            stopAllAndSelf();
            return START_NOT_STICKY;
        }

        boolean needReopenCam = (cameraDevice == null);
        if (intent != null) {
            if (intent.hasExtra("port")) port = intent.getIntExtra("port", port);
            if (intent.hasExtra("token")) {
                String t = intent.getStringExtra("token");
                if (t != null && !t.isEmpty()) token = t;
            }
            if ("flip".equals(action)) {
                facing = "user".equals(facing) ? "environment" : "user";
                wantedDeviceId = "";
                needReopenCam = true;
            } else {
                if (intent.hasExtra("facing")) {
                    String f = intent.getStringExtra("facing");
                    if (f != null && !f.equals(facing)) { facing = f; needReopenCam = true; }
                }
                if (intent.hasExtra("deviceId")) {
                    String d = intent.getStringExtra("deviceId");
                    if (d == null) d = "";
                    if (!d.equals(wantedDeviceId)) { wantedDeviceId = d; needReopenCam = true; }
                }
                if (intent.hasExtra("width") && intent.hasExtra("height")) {
                    int nw = intent.getIntExtra("width", targetW);
                    int nh = intent.getIntExtra("height", targetH);
                    if (nw != targetW || nh != targetH) { targetW = nw; targetH = nh; needReopenCam = true; }
                }
                if (intent.hasExtra("fps")) targetFps = Math.max(5, Math.min(30, intent.getIntExtra("fps", targetFps)));
                if (intent.hasExtra("quality")) quality = Math.max(40, Math.min(95, intent.getIntExtra("quality", quality)));
            }
        }

        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            reportMetaAsync(port, token, "{\"state\":\"permission-denied\",\"error\":\"Permissão de câmera não concedida no Android.\"}");
            stopAllAndSelf();
            return START_NOT_STICKY;
        }

        camActive = true;
        lastPcOkMs = System.currentTimeMillis();
        camHandler.removeCallbacks(disconnectWatchdog);
        camHandler.postDelayed(disconnectWatchdog, WATCHDOG_INTERVAL_MS);
        try {
            updateForegroundNotif();
        } catch (Exception e) {
            reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Falha ao iniciar serviço em primeiro plano: " + esc(e.getMessage()) + "\"}");
            stopAllAndSelf();
            return START_NOT_STICKY;
        }

        if (needReopenCam) {
            camHandler.post(this::openCamera);
        }
        return START_NOT_STICKY;
    }

    private void closeCamera() {
        try { if (captureSession != null) { captureSession.close(); captureSession = null; } } catch (Exception ignored) {}
        try { if (cameraDevice != null) { cameraDevice.close(); cameraDevice = null; } } catch (Exception ignored) {}
        try { if (imageReader != null) { imageReader.close(); imageReader = null; } } catch (Exception ignored) {}
    }

    private void stopAllAndSelf() {
        camActive = false;
        if (camHandler != null) camHandler.removeCallbacks(disconnectWatchdog);
        camHandler.post(() -> {
            closeCamera();
            reportMetaAsync(port, token, "{\"state\":\"idle\",\"error\":\"\"}");
            try { stopForeground(true); } catch (Exception ignored) {}
            stopSelf();
        });
    }

    private void openCamera() {
        closeCamera();
        if (!camActive) return;
        try {
            CameraManager mgr = (CameraManager) getSystemService(Context.CAMERA_SERVICE);
            if (mgr == null) {
                reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"CameraManager indisponível\"}");
                return;
            }
            String[] ids = mgr.getCameraIdList();
            if (ids.length == 0) {
                reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Nenhuma câmera encontrada no celular\"}");
                return;
            }

            StringBuilder devJson = new StringBuilder("[");
            String picked = "";
            int wantLens = "user".equals(facing) ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK;

            for (int i = 0; i < ids.length; i++) {
                String id = ids[i];
                CameraCharacteristics cc = mgr.getCameraCharacteristics(id);
                Integer lens = cc.get(CameraCharacteristics.LENS_FACING);
                String label = (lens != null && lens == CameraCharacteristics.LENS_FACING_FRONT) ? ("Frontal #" + id) : ("Traseira #" + id);
                if (i > 0) devJson.append(",");
                devJson.append("{\"deviceId\":\"").append(esc(id)).append("\",\"label\":\"").append(esc(label)).append("\"}");
                if (!wantedDeviceId.isEmpty() && id.equals(wantedDeviceId)) picked = id;
                if (picked.isEmpty() && lens != null && lens == wantLens) picked = id;
            }
            devJson.append("]");
            if (picked.isEmpty()) picked = ids[0];

            CameraCharacteristics cc = mgr.getCameraCharacteristics(picked);
            Integer lens = cc.get(CameraCharacteristics.LENS_FACING);
            activeIsFront = (lens != null && lens == CameraCharacteristics.LENS_FACING_FRONT);
            activeCameraId = picked;

            StreamConfigurationMap map = cc.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
            Size best = chooseSize(map != null ? map.getOutputSizes(ImageFormat.YUV_420_888) : null, targetW, targetH);
            chosenW = best.getWidth();
            chosenH = best.getHeight();

            imageReader = ImageReader.newInstance(chosenW, chosenH, ImageFormat.YUV_420_888, 2);
            imageReader.setOnImageAvailableListener(this::onImageAvailable, camHandler);

            final String devicesArr = devJson.toString();
            final String activeLabel = (activeIsFront ? "Frontal #" : "Traseira #") + activeCameraId;

            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return;
            mgr.openCamera(picked, new CameraDevice.StateCallback() {
                @Override
                public void onOpened(CameraDevice cam) {
                    if (!camActive) { cam.close(); return; }
                    cameraDevice = cam;
                    try {
                        CaptureRequest.Builder req = cam.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
                        req.addTarget(imageReader.getSurface());
                        req.set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_VIDEO);
                        req.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
                        cam.createCaptureSession(Collections.singletonList(imageReader.getSurface()), new CameraCaptureSession.StateCallback() {
                            @Override
                            public void onConfigured(CameraCaptureSession session) {
                                if (cameraDevice == null || !camActive) return;
                                captureSession = session;
                                try {
                                    session.setRepeatingRequest(req.build(), null, camHandler);
                                    capturedCount.set(0);
                                    sendErrorCount.set(0);
                                    lastError = "";
                                    reportMetaAsync(port, token,
                                        "{\"state\":\"active\",\"error\":\"\",\"facing\":\"" + (activeIsFront ? "user" : "environment") +
                                        "\",\"deviceId\":\"" + esc(activeCameraId) + "\",\"label\":\"" + esc(activeLabel) +
                                        "\",\"w\":" + chosenW + ",\"h\":" + chosenH + ",\"devices\":" + devicesArr + "}");
                                } catch (Exception e) {
                                    reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Erro ao iniciar captura: " + esc(e.getMessage()) + "\"}");
                                }
                            }
                            @Override
                            public void onConfigureFailed(CameraCaptureSession session) {
                                reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Falha ao configurar sessão da câmera\"}");
                            }
                        }, camHandler);
                    } catch (Exception e) {
                        reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Erro Camera2: " + esc(e.getMessage()) + "\"}");
                    }
                }

                @Override
                public void onDisconnected(CameraDevice cam) {
                    closeCamera();
                    reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Câmera desconectada pelo sistema Android\"}");
                }

                @Override
                public void onError(CameraDevice cam, int error) {
                    closeCamera();
                    reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Erro Camera2 código " + error + "\"}");
                }
            }, camHandler);
        } catch (Exception e) {
            reportMetaAsync(port, token, "{\"state\":\"error\",\"error\":\"Falha ao abrir câmera: " + esc(e.getMessage()) + "\"}");
        }
    }

    private static Size chooseSize(Size[] sizes, int wantW, int wantH) {
        if (sizes == null || sizes.length == 0) return new Size(1280, 720);
        Size best = sizes[0];
        long bestScore = Long.MAX_VALUE;
        for (Size s : sizes) {
            if (s.getWidth() > 1920 || s.getHeight() > 1920) continue;
            long dw = Math.abs(s.getWidth() - wantW);
            long dh = Math.abs(s.getHeight() - wantH);
            long score = dw * 2 + dh * 2 + Math.abs((long) s.getWidth() * s.getHeight() - (long) wantW * wantH) / 1000;
            if (score < bestScore) { bestScore = score; best = s; }
        }
        return best;
    }

    private void onImageAvailable(ImageReader reader) {
        Image img = null;
        try {
            img = reader.acquireLatestImage();
            if (img == null || !camActive) return;

            long now = System.currentTimeMillis();
            long minGap = Math.max(25, 1000L / Math.max(5, targetFps));
            if (now - lastFrameSentMs < minGap || !sending.compareAndSet(false, true)) {
                return;
            }
            lastFrameSentMs = now;

            int w = img.getWidth();
            int h = img.getHeight();
            byte[] nv21 = yuv420ToNv21(img);
            img.close();
            img = null;

            final byte[] nv21Copy = nv21;
            final int fw = w;
            final int fh = h;
            netExec.execute(() -> {
                try {
                    encodeAndSend(nv21Copy, fw, fh);
                } finally {
                    sending.set(false);
                }
            });
        } catch (Exception e) {
            lastError = String.valueOf(e.getMessage());
            sending.set(false);
        } finally {
            if (img != null) { try { img.close(); } catch (Exception ignored) {} }
        }
    }

    private byte[] yuv420ToNv21(Image image) {
        int w = image.getWidth();
        int h = image.getHeight();
        int ySize = w * h;
        int uvSize = w * h / 2;
        byte[] out = new byte[ySize + uvSize];

        Image.Plane yPlane = image.getPlanes()[0];
        Image.Plane uPlane = image.getPlanes()[1];
        Image.Plane vPlane = image.getPlanes()[2];

        ByteBuffer yBuf = yPlane.getBuffer();
        int yRowStride = yPlane.getRowStride();
        int yPixelStride = yPlane.getPixelStride();

        int pos = 0;
        if (yPixelStride == 1 && yRowStride == w) {
            yBuf.get(out, 0, ySize);
            pos = ySize;
        } else {
            for (int r = 0; r < h; r++) {
                int rowOff = r * yRowStride;
                for (int c = 0; c < w; c++) {
                    out[pos++] = yBuf.get(rowOff + c * yPixelStride);
                }
            }
        }

        ByteBuffer uBuf = uPlane.getBuffer();
        ByteBuffer vBuf = vPlane.getBuffer();
        int uvRowStride = vPlane.getRowStride();
        int uvPixelStride = vPlane.getPixelStride();
        int halfH = h / 2;
        int halfW = w / 2;

        for (int r = 0; r < halfH; r++) {
            int rowOff = r * uvRowStride;
            for (int c = 0; c < halfW; c++) {
                int idx = rowOff + c * uvPixelStride;
                out[pos++] = vBuf.get(idx);
                out[pos++] = uBuf.get(idx);
            }
        }
        return out;
    }

    private void encodeAndSend(byte[] nv21, int w, int h) {
        try {
            YuvImage yuv = new YuvImage(nv21, ImageFormat.NV21, w, h, null);
            ByteArrayOutputStream rawJpg = new ByteArrayOutputStream(w * h / 6);
            yuv.compressToJpeg(new Rect(0, 0, w, h), quality, rawJpg);
            byte[] jpegBytes = rawJpg.toByteArray();

            URL u = new URL("http://127.0.0.1:" + port + "/api/cam/frame");
            HttpURLConnection conn = (HttpURLConnection) u.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(1500);
            conn.setReadTimeout(2500);
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(jpegBytes.length);
            conn.setRequestProperty("X-Deck-Token", token);
            conn.setRequestProperty("Content-Type", "image/jpeg");
            conn.setRequestProperty("X-Cam-W", String.valueOf(w));
            conn.setRequestProperty("X-Cam-H", String.valueOf(h));
            conn.setRequestProperty("Connection", "keep-alive");

            OutputStream os = conn.getOutputStream();
            os.write(jpegBytes);
            os.flush();
            os.close();

            int code = conn.getResponseCode();
            conn.disconnect();
            if (code == 204 || code == 200) {
                capturedCount.incrementAndGet();
                lastPcOkMs = System.currentTimeMillis();
            } else {
                sendErrorCount.incrementAndGet();
                lastError = "HTTP " + code;
            }

            long now = System.currentTimeMillis();
            if (now - lastMetaMs > 2000) {
                lastMetaMs = now;
                reportMetaAsync(port, token,
                    "{\"state\":\"active\",\"captured\":" + capturedCount.get() +
                    ",\"sendErrors\":" + sendErrorCount.get() +
                    ",\"lastError\":\"" + esc(lastError) + "\",\"w\":" + w + ",\"h\":" + h + "}");
            }
        } catch (Exception e) {
            sendErrorCount.incrementAndGet();
            lastError = String.valueOf(e.getMessage());
        }
    }

    public static void reportMetaAsync(final int port, final String token, final String json) {
        if (token == null || token.isEmpty()) return;
        new Thread(() -> {
            try {
                URL u = new URL("http://127.0.0.1:" + port + "/api/cam/meta");
                HttpURLConnection conn = (HttpURLConnection) u.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(1500);
                conn.setReadTimeout(2000);
                conn.setDoOutput(true);
                conn.setRequestProperty("X-Deck-Token", token);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                byte[] b = json.getBytes("UTF-8");
                conn.setFixedLengthStreamingMode(b.length);
                OutputStream os = conn.getOutputStream();
                os.write(b);
                os.flush();
                os.close();
                conn.getResponseCode();
                conn.disconnect();
            } catch (Exception ignored) {}
        }).start();
    }

    private static String esc(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ");
    }

    @Override
    public void onDestroy() {
        camActive = false;
        closeCamera();
        if (netExec != null) netExec.shutdownNow();
        if (camThread != null) camThread.quitSafely();
        super.onDestroy();
    }
}
