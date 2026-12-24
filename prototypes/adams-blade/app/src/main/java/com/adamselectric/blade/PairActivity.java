package com.adamselectric.blade;

import android.content.Intent;
import android.os.Bundle;
import android.view.KeyEvent;
import org.json.JSONObject;

/**
 * Pairs the glasses with the Adams Platform: scan the one-time QR shown in
 * Portal > Admin > Wearables and exchange it for a device token.
 */
public final class PairActivity extends CardActivity {
    private QrScannerView scanner;
    private boolean busy;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        showReady();
    }

    private void showReady() {
        card((WearablesApi.paired(this) ? "PAIRED" : "NOT PAIRED")
                + "\n\nTap to scan the code\nfrom Admin > Wearables\n\n"
                + (WearablesApi.fixture() ? "Up = demo pairing\n" : "")
                + (WearablesApi.paired(this) ? "Down = unpair\n" : "")
                + "Back = menu");
    }

    private void closeScanner() {
        if (scanner == null) return;
        scanner.stopCamera();
        scanner = null;
        setContentView(display);
    }

    private void scan() {
        scanner = new QrScannerView(this, null);
        scanner.start(text -> {
            closeScanner();
            pair(text);
        });
        setContentView(scanner);
    }

    private void pair(String code) {
        if (busy) return;
        busy = true;
        card("PAIRING...");
        call(() -> {
            JSONObject body = new JSONObject();
            body.put("code", code.length() > 40 ? code.substring(0, 40) : code);
            body.put("kind", "blade");
            body.put("name", "Vuzix Blade");
            return WearablesApi.post(this, "/pair", body);
        }, r -> {
            busy = false;
            String token = r.body.optString("token", "");
            if (r.ok() && !token.isEmpty()) {
                WearablesApi.saveToken(this, token);
                startService(new Intent(this, AlertService.class));
                card("PAIRED\n\nOpen AGENTS from\nthe menu\n\nBack = menu");
            } else {
                card((r.status == 401 ? "CODE REJECTED\n\nExpired or already\nused" : r.error())
                        + "\n\nTap to rescan");
            }
        });
    }

    @Override public boolean onKeyUp(int key, KeyEvent event) {
        switch (key) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
                if (scanner == null && !busy) scan();
                return true;
            case KeyEvent.KEYCODE_DPAD_UP:
                if (scanner == null && WearablesApi.fixture()) pair("DEM0000000");
                return true;
            case KeyEvent.KEYCODE_DPAD_DOWN:
                if (scanner == null && !busy && WearablesApi.paired(this)) {
                    WearablesApi.forget(this);
                    stopService(new Intent(this, AlertService.class));
                    showReady();
                }
                return true;
            case KeyEvent.KEYCODE_BACK:
                if (scanner != null) {
                    closeScanner();
                    showReady();
                } else {
                    finish();
                }
                return true;
            default:
                return super.onKeyUp(key, event);
        }
    }

    @Override protected void onPause() {
        closeScanner();
        super.onPause();
    }
}
