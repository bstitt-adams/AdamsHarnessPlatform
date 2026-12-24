package com.adamselectric.blade;

import android.os.Bundle;
import android.view.KeyEvent;
import org.json.JSONObject;

/** Dictate a bug or idea; it is saved as a planned Platform Development task. */
public final class NoteActivity extends CardActivity {
    private String pending;
    private boolean busy;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        showReady();
    }

    private void showReady() {
        pending = null;
        card("QUICK NOTE\n\nTap and speak\n\nBack = menu");
    }

    private void review(String text) {
        pending = text;
        page("NOTE\n\n" + text + "\n\nTAP save  \u2022  BACK discard");
    }

    private void save() {
        busy = true;
        card("SAVING...");
        final String text = pending;
        call(() -> WearablesApi.post(this, "/notes", new JSONObject().put("text", text)), r -> {
            busy = false;
            if (r.ok()) pending = null;
            card(r.ok() ? "SAVED\n\nPlatform Development\ntask created\n\nTap for another" : r.error() + "\n\nTap to retry");
        });
    }

    @Override public boolean onKeyUp(int key, KeyEvent event) {
        if (dictationKey(key)) return true;
        switch (key) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
                if (busy) return true;
                if (pending != null) save();
                else dictate("QUICK NOTE", this::review, this::showReady);
                return true;
            case KeyEvent.KEYCODE_BACK:
                if (pending != null) showReady();
                else finish();
                return true;
            default:
                return super.onKeyUp(key, event);
        }
    }
}
