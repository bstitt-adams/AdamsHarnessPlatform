package com.adamselectric.blade;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.widget.TextView;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Base for the text screens that talk to the wearables API: one green
 * TextView, a worker thread, and tap-to-stop dictation.
 */
abstract class CardActivity extends Activity {
    interface TextCallback { void text(String text); }
    interface Request { WearablesApi.Result run() throws Exception; }
    interface Done { void done(WearablesApi.Result result); }

    protected final ExecutorService io = Executors.newSingleThreadExecutor();
    protected final Handler ui = new Handler();
    protected TextView display;
    protected boolean foreground;
    private VoiceRecorder recorder;
    private String heading;
    private TextCallback onText;
    private Runnable onCancel;
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (recorder == null) return;
            if (!recorder.running()) {
                finishDictation();
                return;
            }
            int s = recorder.seconds();
            card(heading + "\n\nLISTENING  0:" + (s < 10 ? "0" : "") + s
                    + "\n\nTap when done\nBack = cancel");
            ui.postDelayed(this, 500);
        }
    };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        display = new TextView(this);
        display.setTextColor(Color.GREEN);
        display.setBackgroundColor(Color.BLACK);
        display.setPadding(14, 14, 14, 14);
        display.setOnClickListener(v -> onKeyUp(KeyEvent.KEYCODE_DPAD_CENTER, null));
        setContentView(display);
    }

    /** Centered status card. */
    protected void card(String text) {
        display.setGravity(Gravity.CENTER);
        display.setTextSize(TypedValue.COMPLEX_UNIT_PX, 27);
        display.setLineSpacing(10, 1);
        display.setText(text);
    }

    /** Left-aligned page of server-wrapped lines (WearablesApi.COLS wide). */
    protected void page(String text) {
        display.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
        display.setTextSize(TypedValue.COMPLEX_UNIT_PX, 24);
        display.setLineSpacing(6, 1);
        display.setText(text);
    }

    /** Runs a blocking API call off the UI thread; drops the result if the screen is gone. */
    protected void call(Request request, Done done) {
        io.execute(() -> {
            WearablesApi.Result result;
            try {
                result = request.run();
            } catch (Exception e) {
                result = new WearablesApi.Result(0, null);
            }
            final WearablesApi.Result r = result;
            ui.post(() -> { if (foreground) done.done(r); });
        });
    }

    /** Records until tapped, transcribes, and hands back the text. */
    protected void dictate(String heading, TextCallback onText, Runnable onCancel) {
        this.heading = heading;
        this.onText = onText;
        this.onCancel = onCancel;
        boolean allowed = checkCallingOrSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                == android.content.pm.PackageManager.PERMISSION_GRANTED;
        recorder = new VoiceRecorder();
        if (!allowed || !recorder.start()) {
            recorder = null;
            card("MIC UNAVAILABLE\n\nAnother app may be\nusing it");
            ui.postDelayed(onCancel, 2500);
            return;
        }
        tick.run();
    }

    protected boolean dictating() { return recorder != null; }

    private void finishDictation() {
        ui.removeCallbacks(tick);
        byte[] wav = recorder.stop();
        recorder = null;
        if (wav == null) {
            card("NOTHING HEARD");
            ui.postDelayed(onCancel, 1500);
            return;
        }
        card("TRANSCRIBING...");
        call(() -> WearablesApi.postWav(this, "/transcribe", wav), r -> {
            String text = r.body.optString("text", "").trim();
            if (r.ok() && text.length() >= 3) {
                onText.text(text);
            } else {
                card(r.ok() ? "NOTHING HEARD" : r.error());
                ui.postDelayed(onCancel, 2500);
            }
        });
    }

    private void cancelDictation() {
        ui.removeCallbacks(tick);
        if (recorder != null) recorder.stop();
        recorder = null;
    }

    /** Subclasses call this first; true means the key belonged to the recorder. */
    protected boolean dictationKey(int key) {
        if (recorder == null) return false;
        if (key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER) {
            finishDictation();
        } else if (key == KeyEvent.KEYCODE_BACK) {
            cancelDictation();
            onCancel.run();
        }
        return true;
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
    }

    @Override protected void onPause() {
        foreground = false;
        cancelDictation();
        ui.removeCallbacksAndMessages(null);
        super.onPause();
    }

    @Override protected void onDestroy() {
        io.shutdownNow();
        super.onDestroy();
    }
}
