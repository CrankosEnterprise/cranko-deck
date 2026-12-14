package com.crankodeck.cam;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private static final int REQ_PERMS = 101;

    private TextView statusTitle;
    private TextView statusSub;
    private TextView camPill;
    private Intent pendingIntent;

    private final BroadcastReceiver disconnectReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            try { getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); } catch (Exception ignored) {}
            finish();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 21) {
            getWindow().setStatusBarColor(Color.parseColor("#0D0E12"));
            getWindow().setNavigationBarColor(Color.parseColor("#0D0E12"));
        }
        IntentFilter filter = new IntentFilter(CamService.ACTION_PC_DISCONNECTED);
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(disconnectReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(disconnectReceiver, filter);
        }
        buildUi();
        handleIntent(getIntent());
    }

    @Override
    protected void onDestroy() {
        try { unregisterReceiver(disconnectReceiver); } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void buildUi() {
        Typeface fontRegular = Typeface.create("sans-serif", Typeface.NORMAL);
        Typeface fontMedium = Typeface.create("sans-serif-medium", Typeface.NORMAL);
        Typeface fontLight = Typeface.create("sans-serif-light", Typeface.NORMAL);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#0D0E12"));
        root.setPadding(dp(24), dp(32), dp(24), dp(32));

        // Cartão central discreto seguindo a identidade visual do Cranko Deck
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(24), dp(30), dp(24), dp(24));
        card.setBackground(roundedRect(Color.parseColor("#17181E"), Color.parseColor("#2A2C36"), dp(18), dp(1)));
        card.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView brand = new TextView(this);
        brand.setText("CRANKO ENTERPRISE");
        brand.setTypeface(fontMedium);
        brand.setTextColor(Color.parseColor("#22D3EE"));
        brand.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        brand.setLetterSpacing(0.14f);
        brand.setGravity(Gravity.CENTER);
        card.addView(brand);

        TextView appName = new TextView(this);
        appName.setText("Cranko Cam");
        appName.setTypeface(fontMedium);
        appName.setTextColor(Color.WHITE);
        appName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        appName.setLetterSpacing(-0.02f);
        appName.setGravity(Gravity.CENTER);
        appName.setPadding(0, dp(6), 0, dp(2));
        card.addView(appName);

        TextView tagline = new TextView(this);
        tagline.setText("Webcam USB para o Cranko Deck");
        tagline.setTypeface(fontLight);
        tagline.setTextColor(Color.parseColor("#9CA3AF"));
        tagline.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        tagline.setGravity(Gravity.CENTER);
        tagline.setPadding(0, 0, 0, dp(16));
        card.addView(tagline);

        camPill = makePill("Câmera inativa", fontMedium);
        card.addView(camPill);

        statusTitle = new TextView(this);
        statusTitle.setText("Pronto para conectar ao PC");
        statusTitle.setTypeface(fontMedium);
        statusTitle.setTextColor(Color.parseColor("#F4F4F5"));
        statusTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        statusTitle.setGravity(Gravity.CENTER);
        statusTitle.setPadding(0, dp(16), 0, dp(6));
        card.addView(statusTitle);

        statusSub = new TextView(this);
        statusSub.setText("Controle a câmera diretamente pelo Cranko Deck no Windows.");
        statusSub.setTypeface(fontRegular);
        statusSub.setTextColor(Color.parseColor("#9CA3AF"));
        statusSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        statusSub.setLineSpacing(dp(2), 1.0f);
        statusSub.setGravity(Gravity.CENTER);
        statusSub.setPadding(0, 0, 0, dp(22));
        card.addView(statusSub);

        // Botões de ação organizados
        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        actions.setGravity(Gravity.CENTER);

        Button flipBtn = makeButton("Trocar câmera", Color.parseColor("#272933"), Color.WHITE, fontMedium);
        flipBtn.setOnClickListener(v -> {
            Intent i = new Intent(this, CamService.class);
            i.putExtra("action", "flip");
            startCamService(i);
        });
        actions.addView(flipBtn);

        View bGap = new View(this);
        bGap.setLayoutParams(new LinearLayout.LayoutParams(dp(10), dp(1)));
        actions.addView(bGap);

        Button minBtn = makeButton("Minimizar", Color.parseColor("#272933"), Color.parseColor("#D4D4D8"), fontMedium);
        minBtn.setOnClickListener(v -> moveTaskToBack(true));
        actions.addView(minBtn);

        card.addView(actions);

        View vGap = new View(this);
        vGap.setLayoutParams(new LinearLayout.LayoutParams(dp(1), dp(10)));
        card.addView(vGap);

        Button stopBtn = makeButton("Encerrar transmissão", Color.parseColor("#DC2626"), Color.WHITE, fontMedium);
        stopBtn.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        stopBtn.setOnClickListener(v -> {
            Intent i = new Intent(this, CamService.class);
            i.putExtra("action", "stop");
            try { startService(i); } catch (Exception ignored) {}
            finish();
        });
        card.addView(stopBtn);

        root.addView(card);

        TextView foot = new TextView(this);
        foot.setText("Cranko Cam v1.2.0 · Cranko Enterprise");
        foot.setTypeface(fontRegular);
        foot.setTextColor(Color.parseColor("#6B7280"));
        foot.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        foot.setGravity(Gravity.CENTER);
        foot.setPadding(0, dp(16), 0, 0);
        root.addView(foot);

        setContentView(root);
    }

    private TextView makePill(String text, Typeface tf) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTypeface(tf);
        tv.setTextColor(Color.parseColor("#A1A1AA"));
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tv.setPadding(dp(14), dp(6), dp(14), dp(6));
        tv.setBackground(roundedRect(Color.parseColor("#22242D"), Color.parseColor("#323542"), dp(99), dp(1)));
        return tv;
    }

    private void setPillState(TextView tv, String label, boolean active) {
        tv.setText(label);
        tv.setTextColor(active ? Color.parseColor("#22D3EE") : Color.parseColor("#A1A1AA"));
        tv.setBackground(roundedRect(
                active ? Color.parseColor("#132A33") : Color.parseColor("#22242D"),
                active ? Color.parseColor("#22D3EE") : Color.parseColor("#323542"),
                dp(99), dp(1)));
    }

    private Button makeButton(String text, int bg, int fg, Typeface tf) {
        Button b = new Button(this);
        b.setText(text);
        b.setAllCaps(false);
        b.setTypeface(tf);
        b.setTextColor(fg);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        b.setPadding(dp(18), dp(11), dp(18), dp(11));
        b.setBackground(roundedRect(bg, Color.TRANSPARENT, dp(10), 0));
        b.setStateListAnimator(null);
        return b;
    }

    private GradientDrawable roundedRect(int fill, int stroke, int radius, int strokeW) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(radius);
        if (strokeW > 0) d.setStroke(strokeW, stroke);
        return d;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void handleIntent(Intent src) {
        if (src == null) return;
        String action = src.getStringExtra("action");
        if ("stop".equals(action)) {
            Intent stopI = new Intent(this, CamService.class);
            stopI.putExtra("action", "stop");
            try { startService(stopI); } catch (Exception ignored) {}
            finish();
            return;
        }
        boolean hasPcControl = src.hasExtra("port") || src.hasExtra("camOn") || "start".equals(action);
        if (!hasPcControl) {
            boolean camOk = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            setPillState(camPill, camOk ? "Permissão de câmera OK" : "Permissão pendente", camOk);
            statusTitle.setText("Pronto para uso com o PC");
            statusSub.setText("Inicie a câmera pelo Cranko Deck no Windows.");
            return;
        }

        pendingIntent = src;
        List<String> needed = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.CAMERA);
        }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }

        if (!needed.isEmpty()) {
            statusTitle.setText("Permissão necessária");
            statusSub.setText("Toque em Permitir para liberar a câmera ao Cranko Deck no computador.");
            requestPermissions(needed.toArray(new String[0]), REQ_PERMS);
            return;
        }
        launchService(src);
    }

    private void launchService(Intent src) {
        boolean background = src != null && src.getBooleanExtra("background", false);
        String facing = src != null ? src.getStringExtra("facing") : "environment";

        Intent svc = new Intent(this, CamService.class);
        if (src != null && src.getExtras() != null) svc.putExtras(src.getExtras());
        svc.putExtra("action", "start");
        startCamService(svc);

        setPillState(camPill, "Câmera " + ("user".equals(facing) ? "frontal" : "traseira") + " ativa", true);
        statusTitle.setText("Transmitindo para o PC");
        statusSub.setText("A transmissão continua em segundo plano via USB. Você pode minimizar esta tela.");

        if (background) {
            moveTaskToBack(true);
        }
    }

    private void startCamService(Intent i) {
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
        else startService(i);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_PERMS || pendingIntent == null) return;

        boolean camOk = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
        if (camOk) {
            launchService(pendingIntent);
        } else {
            int port = pendingIntent.getIntExtra("port", 8765);
            String token = pendingIntent.getStringExtra("token");
            setPillState(camPill, "Permissão negada", false);
            statusTitle.setText("Permissão de câmera negada");
            statusSub.setText("Ative a permissão de Câmera nas configurações do Android para o Cranko Cam.");
            CamService.reportMetaAsync(port, token, "{\"state\":\"permission-denied\",\"error\":\"Permissão de câmera negada no app Cranko Cam.\"}");
        }
    }
}
