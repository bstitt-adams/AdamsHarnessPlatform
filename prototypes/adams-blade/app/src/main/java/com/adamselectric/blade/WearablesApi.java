package com.adamselectric.blade;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/**
 * Client for the Adams Platform wearables API (/api/wearables/v1).
 * Blocking: call from a worker thread. The device token lives in private
 * app preferences and is only ever sent to BuildConfig.BASE_URL.
 */
final class WearablesApi {
    static final int COLS = 32;
    static final int ROWS = 8;
    private static final String BASE = BuildConfig.BASE_URL + "/api/wearables/v1";
    private static final String PREFS = "wearables";
    private static final String TOKEN = "token";

    /** HTTP status (0 when the request never completed) and the JSON body, if any. */
    static final class Result {
        final int status;
        final JSONObject body;

        Result(int status, JSONObject body) {
            this.status = status;
            this.body = body == null ? new JSONObject() : body;
        }

        boolean ok() { return status == 200; }

        /** Two short lines suitable for a card. */
        String error() {
            if (status == 0) return "OFFLINE\n\nNo connection to\nAdams Platform";
            if (status == 401) return "NOT PAIRED\n\nOpen PAIR from\nthe menu";
            if (status == 403) return "DISABLED\n\nWearables are\nturned off";
            if (status == 429) return "SLOW DOWN\n\n" + body.optString("error", "Too many requests");
            return "ERROR " + status + "\n\n" + body.optString("error", "Request failed");
        }
    }

    private WearablesApi() { }

    private static SharedPreferences prefs(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static boolean paired(Context c) { return prefs(c).contains(TOKEN); }

    static void saveToken(Context c, String token) { prefs(c).edit().putString(TOKEN, token).apply(); }

    static void forget(Context c) { prefs(c).edit().remove(TOKEN).apply(); }

    /** True when this build talks to the USB bench fixture, not the platform. */
    static boolean fixture() { return BuildConfig.BASE_URL.startsWith("http://127.0.0.1"); }

    static Result get(Context c, String path) { return call(c, "GET", path, null, null); }

    static Result post(Context c, String path, JSONObject json) {
        try {
            byte[] body = (json == null ? "{}" : json.toString()).getBytes("UTF-8");
            return call(c, "POST", path, body, "application/json");
        } catch (Exception e) {
            return new Result(0, null);
        }
    }

    static Result postWav(Context c, String path, byte[] wav) {
        return call(c, "POST", path, wav, "audio/wav");
    }

    private static Result call(Context c, String method, String path, byte[] body, String type) {
        HttpURLConnection h = null;
        try {
            h = (HttpURLConnection) new URL(BASE + path).openConnection();
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(4000);
            // Transcription and session start wait on an upstream service.
            h.setReadTimeout(body == null ? 15000 : 45000);
            h.setRequestMethod(method);
            h.setRequestProperty("User-Agent", "AdamsBlade/0.2 glasses");
            String token = prefs(c).getString(TOKEN, null);
            if (token != null) h.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                h.setDoOutput(true);
                h.setFixedLengthStreamingMode(body.length);
                h.setRequestProperty("Content-Type", type);
                try (OutputStream out = h.getOutputStream()) { out.write(body); }
            }
            int status = h.getResponseCode();
            InputStream in = status < 400 ? h.getInputStream() : h.getErrorStream();
            JSONObject json = null;
            if (in != null) {
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                byte[] chunk = new byte[4096];
                for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
                in.close();
                try { json = new JSONObject(buf.toString("UTF-8")); } catch (Exception notJson) { }
            }
            return new Result(status, json);
        } catch (Exception offline) {
            return new Result(0, null);
        } finally {
            if (h != null) h.disconnect();
        }
    }
}
