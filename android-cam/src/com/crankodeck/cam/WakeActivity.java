package com.crankodeck.cam;

import android.app.Activity;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.view.WindowManager;

/**
 * Activity transparente e instantânea usada apenas para despertar a tela do Android
 * quando o PC religa e o ADB não tem permissão INJECT_EVENTS (ex.: Xiaomi/POCO sem chip).
 * Não burla PIN, padrão ou biometria: apenas acende a tela pela API oficial do Android.
 */
public class WakeActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else {
            getWindow().addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            );
        }

        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "CrankoCam:WakeScreen"
                );
                wl.acquire(1500L);
            }
        } catch (Exception ignored) {
        }

        new Handler(Looper.getMainLooper()).postDelayed(() -> {
            try {
                finish();
                overridePendingTransition(0, 0);
            } catch (Exception ignored) {
            }
        }, 350L);
    }
}
