package com.adamselectric.blade;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Polls the wearables feed and raises a notification the first time an agent
 * needs the wearer. The Blade has no push service, so this is a timer; it
 * stops itself when the device is unpaired or revoked.
 */
public final class AlertService extends Service {
    private static final long INTERVAL_MS = 20000;
    private static final String CHANNEL = "agents";
    private static final String SEEN = "seenAlerts";
    private HandlerThread thread;
    private Handler handler;
    private final Runnable poll = new Runnable() {
        @Override public void run() {
            if (!WearablesApi.paired(AlertService.this)) {
                stopSelf();
                return;
            }
            WearablesApi.Result r = WearablesApi.get(AlertService.this, "/feed");
            if (r.status == 401) {
                stopSelf();
                return;
            }
            if (r.ok()) raise(r.body.optJSONArray("alerts"));
            handler.postDelayed(this, INTERVAL_MS);
        }
    };

    @Override public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager.class).createNotificationChannel(
                    new NotificationChannel(CHANNEL, "Agents", NotificationManager.IMPORTANCE_HIGH));
        }
        thread = new HandlerThread("alerts");
        thread.start();
        handler = new Handler(thread.getLooper());
        handler.post(poll);
    }

    private void raise(JSONArray alerts) {
        SharedPreferences prefs = getSharedPreferences("alerts", MODE_PRIVATE);
        Set<String> seen = prefs.getStringSet(SEEN, new HashSet<String>());
        // Keep only ids still in the feed, so the set cannot grow without bound.
        Set<String> current = new HashSet<>();
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        for (int i = 0; alerts != null && i < alerts.length(); i++) {
            JSONObject a = alerts.optJSONObject(i);
            String id = a.optString("id");
            current.add(id);
            if (seen.contains(id)) continue;
            Intent open = new Intent(this, AgentsActivity.class)
                    .putExtra("session", a.optString("agent") + "/" + a.optString("sessionId"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                    ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
            manager.notify(id.hashCode(), builder
                    .setSmallIcon(android.R.drawable.stat_notify_chat)
                    .setContentTitle(a.optString("label"))
                    .setContentText(a.optString("title"))
                    .setDefaults(Notification.DEFAULT_ALL)
                    .setAutoCancel(true)
                    .setContentIntent(PendingIntent.getActivity(this, id.hashCode(), open, flags))
                    .build());
        }
        prefs.edit().putStringSet(SEEN, current).apply();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        return START_STICKY;
    }

    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        thread.quit();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) {
        return null;
    }
}
