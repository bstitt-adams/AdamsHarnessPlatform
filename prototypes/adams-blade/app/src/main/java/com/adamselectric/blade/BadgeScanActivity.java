package com.adamselectric.blade;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * P0 hardhat badge scan -> GET /api/public/worker/{id} -> certification cards.
 * Swipe/tap to scan; LEFT/RIGHT pages certifications; BACK clears to the menu.
 * The scanner activity owns the camera; this app requests no camera permission.
 */
public final class BadgeScanActivity extends Activity {
    private static final String RAW_CODE = "^[A-Za-z0-9_-]{1,200}$";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final List<String> cards = new ArrayList<>();
    private TextView display;
    private QrScannerView scanner;
    private android.graphics.Bitmap avatar;
    private int page;
    private boolean busy;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        display = new TextView(this);
        display.setTextColor(Color.GREEN);
        display.setBackgroundColor(Color.BLACK);
        display.setTextSize(TypedValue.COMPLEX_UNIT_PX, 27);
        display.setGravity(Gravity.CENTER);
        display.setPadding(14, 14, 14, 14);
        display.setLineSpacing(10, 1);
        display.setOnClickListener(v -> startScan());
        setContentView(display);
        showReady();
    }

    private void showReady() {
        cards.clear();
        avatar = null;
        display.setCompoundDrawables(null, null, null, null);
        display.setText("BADGE SCAN\n\nTap to scan a\nhardhat QR code\n\nUp = demo badge\nBack = menu");
    }

    private void startScan() {
        if (busy) return;
        if (scanner == null) {
            scanner = new QrScannerView(this, null);
        }
        cards.clear();
        scanner.start(text -> {
            scanner.stopCamera();
            setContentView(display);
            handleScanText(text);
        });
        setContentView(scanner);
    }

    private void handleScanText(String text) {
        String code = extractCodeId(text);
        if (code == null) {
            errorCard("BAD CODE", "Not an Adams badge", "Tap to rescan");
            return;
        }
        fetchWorker(code);
    }

    /**
     * Raw code id, or id from any {scheme}://{host}/worker/{id} badge URL.
     * The host is not restricted: printed badges embed whatever origin the
     * admin happened to print from, and only the path's id is ever used —
     * the lookup always goes to BuildConfig.BASE_URL, never the scanned URL.
     */
    private String extractCodeId(String text) {
        if (text == null) return null;
        String value = text.trim();
        if (value.matches(RAW_CODE)) return value;
        try {
            Uri uri = Uri.parse(value);
            String scheme = uri.getScheme();
            String path = uri.getPath() == null ? "" : uri.getPath();
            if (("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme))
                    && path.matches("^/worker/[A-Za-z0-9_-]{1,200}/?$")) {
                return path.replaceAll("^/worker/", "").replaceAll("/$", "");
            }
        } catch (Exception ignored) { }
        return null;
    }

    private void fetchWorker(String code) {
        busy = true;
        cards.clear();
        display.setText("LOOKING UP...\n\nBadge read");
        android.util.Log.i("BadgeScan", "lookup code=" + code + " base=" + BuildConfig.BASE_URL);
        worker.execute(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(
                        BuildConfig.BASE_URL + "/api/public/worker/"
                                + URLEncoder.encode(code, "UTF-8")).openConnection();
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(2500);
                c.setReadTimeout(3000);
                c.setRequestMethod("GET");
                c.setRequestProperty("User-Agent", "AdamsBlade/0.1 glasses");
                int status = c.getResponseCode();
                android.util.Log.i("BadgeScan", "lookup code=" + code + " http=" + status);
                if (status == 200) {
                    String body = readBody(c);
                    String avatarUrl = new JSONObject(body)
                            .getJSONObject("worker").optString("avatar", "");
                    avatar = downloadAvatar(avatarUrl);
                    showWorker(body);
                } else if (status == 400) {
                    errorCard("BAD CODE", "Invalid worker code", "Tap to rescan");
                } else if (status == 404) {
                    errorCard("NOT FOUND", "Badge not recognized", "Tap to rescan");
                } else if (status == 410) {
                    errorCard("BADGE REVOKED", "QR no longer active", "Tap to rescan");
                } else if (status == 429) {
                    errorCard("RATE LIMITED", "Too many scans", "Wait, then tap");
                } else {
                    errorCard("SERVICE ERROR", "HTTP " + status, "Tap to retry");
                }
                c.disconnect();
            } catch (Exception offline) {
                errorCard("OFFLINE", "No connection to\nAdams Platform", "Tap to retry");
            } finally {
                busy = false;
            }
        });
    }

    /** Absolute http(s) or BASE_URL-relative avatar URL -> Bitmap, or null. */
    private android.graphics.Bitmap downloadAvatar(String url) {
        try {
            if (url == null || url.isEmpty()) return null;
            if (!url.startsWith("http")) {
                Uri base = Uri.parse(BuildConfig.BASE_URL);
                url = base.getScheme() + "://" + base.getAuthority()
                        + (url.startsWith("/") ? url : "/" + url);
            }
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(2500);
            c.setReadTimeout(3000);
            c.setRequestProperty("User-Agent", "AdamsBlade/0.1 glasses");
            android.graphics.Bitmap bmp =
                    android.graphics.BitmapFactory.decodeStream(c.getInputStream());
            c.disconnect();
            return bmp;
        } catch (Exception e) {
            return null;
        }
    }

    private String readBody(HttpURLConnection c) throws Exception {
        StringBuilder out = new StringBuilder();
        try (BufferedReader in = new BufferedReader(
                new InputStreamReader(c.getInputStream(), "UTF-8"))) {
            String line;
            while ((line = in.readLine()) != null) out.append(line);
        }
        return out.toString();
    }

    private void showWorker(String body) {
        try {
            JSONObject json = new JSONObject(body);
            JSONObject w = json.getJSONObject("worker");
            List<String> next = new ArrayList<>();
            String name = w.optString("name", "Unknown");
            String title = w.optString("title", "");
            String status = w.optString("status", "");
            StringBuilder head = new StringBuilder("WORKER\n\n").append(name);
            if (!title.isEmpty()) head.append("\n").append(title);
            if (!status.isEmpty()) head.append("\nStatus: ").append(status.toUpperCase());
            next.add(head.toString());
            JSONArray certs = json.optJSONArray("certifications");
            if (certs == null || certs.length() == 0) {
                next.add("CERTIFICATIONS\n\nNone on file");
            } else {
                for (int i = 0; i < certs.length(); i++) {
                    JSONObject cert = certs.getJSONObject(i);
                    String exp = cert.optString("expirationDate", "");
                    next.add("CERT " + (i + 1) + "/" + certs.length() + "\n\n"
                            + cert.optString("title", "Untitled")
                            + "\n\nExpires: " + (exp.isEmpty() ? "Date unknown" : exp));
                }
            }
            next.add("NOTE\n\nA record on file is not\nauthorization to work");
            cards.addAll(next);
            page = 0;
            runOnUiThread(this::render);
        } catch (Exception bad) {
            errorCard("BAD DATA", "Unexpected response", "Tap to rescan");
        }
    }

    private void errorCard(String title, String detail, String hint) {
        cards.clear();
        runOnUiThread(() -> display.setText(title + "\n\n" + detail + "\n\n" + hint));
    }

    private void render() {
        if (cards.isEmpty()) return;
        String text = cards.get(page);
        if (cards.size() > 1) text += "\n\n< " + (page + 1) + "/" + cards.size() + " >";
        display.setText(text);
        if (page == 0 && avatar != null) {
            int side = (int) (display.getWidth() * 0.4);
            if (side <= 0) side = 190;
            android.graphics.drawable.BitmapDrawable pic =
                    new android.graphics.drawable.BitmapDrawable(getResources(), avatar);
            pic.setBounds(0, 0, side, side);
            display.setCompoundDrawables(null, pic, null, null);
            display.setCompoundDrawablePadding(18);
        } else {
            display.setCompoundDrawables(null, null, null, null);
        }
    }

    @Override public boolean onKeyUp(int key, KeyEvent event) {
        switch (key) {
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
                startScan();
                return true;
            case KeyEvent.KEYCODE_DPAD_UP:
                if (cards.isEmpty()) fetchWorker("demo-worker");
                return true;
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                if (!cards.isEmpty()) {
                    page = (page + (key == KeyEvent.KEYCODE_DPAD_LEFT
                            ? cards.size() - 1 : 1)) % cards.size();
                    render();
                }
                return true;
            case KeyEvent.KEYCODE_BACK:
                if (scanner != null) {
                    scanner.stopCamera();
                    scanner = null;
                    setContentView(display);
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
        if (scanner != null) scanner.stopCamera();
        cards.clear();
        display.setText("");
        super.onPause();
    }

    @Override protected void onDestroy() {
        worker.shutdownNow();
        super.onDestroy();
    }
}
