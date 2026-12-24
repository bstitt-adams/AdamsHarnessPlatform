package com.adamselectric.devinblade;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private final Handler timer = new Handler();
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Runnable poll = () -> refresh(false);
    private TextView display;
    private boolean foreground, busy;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        display = new TextView(this);
        display.setTextColor(Color.GREEN);
        display.setBackgroundColor(Color.BLACK);
        display.setTextSize(TypedValue.COMPLEX_UNIT_PX, 27);
        display.setGravity(Gravity.CENTER);
        display.setPadding(12, 12, 12, 12);
        display.setLineSpacing(12, 1);
        display.setOnClickListener(view -> refresh(true));
        setContentView(display);
    }

    @Override public boolean onKeyUp(int key, KeyEvent event) {
        if (key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER) {
            refresh(true);
            return true;
        }
        return super.onKeyUp(key, event);
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        refresh(false);
    }

    @Override protected void onPause() {
        foreground = false;
        timer.removeCallbacks(poll);
        display.setText("");
        super.onPause();
    }

    @Override protected void onDestroy() {
        worker.shutdownNow();
        super.onDestroy();
    }

    private void refresh(boolean tap) {
        if (busy || !foreground) return;
        busy = true;
        timer.removeCallbacks(poll);
        worker.execute(() -> {
            String text;
            try {
                text = readCard(tap);
            } catch (Exception offline) {
                text = "OFFLINE\nCheck USB bridge\nTap to retry";
            }
            final String card = text;
            runOnUiThread(() -> {
                busy = false;
                if (!foreground) return;
                display.setText(card);
                timer.postDelayed(poll, 5000);
            });
        });
    }

    // USB bench only: adb reverse tcp:4186 tcp:4186. No cloud credentials here.
    private String readCard(boolean tap) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:4186/card").openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(2500);
        c.setReadTimeout(3000);
        c.setRequestMethod(tap ? "POST" : "GET");
        c.setRequestProperty("X-Adams-HUD", "1");
        try (BufferedReader input = new BufferedReader(new InputStreamReader(c.getInputStream(), "UTF-8"))) {
            StringBuilder result = new StringBuilder();
            String line;
            while ((line = input.readLine()) != null) result.append(line).append('\n');
            return result.toString();
        } finally {
            c.disconnect();
        }
    }
}
