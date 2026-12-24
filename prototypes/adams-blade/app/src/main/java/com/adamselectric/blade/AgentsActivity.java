package com.adamselectric.blade;

import android.os.Bundle;
import android.view.KeyEvent;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Remote console for Devin and Hermes. LIST shows sessions that need the
 * wearer first; SESSION pages a transcript; replies and new tasks are
 * dictated and always shown for review before anything is sent.
 * Swipe = move or page, tap = select, two-finger tap = back.
 */
public final class AgentsActivity extends CardActivity {
    private enum Screen { LIST, SESSION, ACTIONS, REVIEW, CONFIRM }

    private static final String QUERY = "?cols=" + WearablesApi.COLS + "&rows=" + WearablesApi.ROWS;
    private static final String[] NEW = {"devin", "hermes"};
    private Screen screen = Screen.LIST;
    private JSONArray sessions = new JSONArray();
    private int alerts, selected, actionSelected;
    private String agent, id, pendingReply, draftId;
    private JSONObject view;
    private final List<String> actions = new ArrayList<>();
    private boolean busy;
    private final Runnable refresh = () -> { if (screen == Screen.SESSION && onNewestPage()) loadSession(0); };

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        String open = getIntent().getStringExtra("session");
        if (open != null && open.contains("/")) {
            agent = open.substring(0, open.indexOf('/'));
            id = open.substring(open.indexOf('/') + 1);
            screen = Screen.SESSION;
        }
    }

    @Override protected void onResume() {
        super.onResume();
        if (screen == Screen.SESSION) loadSession(0);
        else loadList();
    }

    private static String fit(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max - 2) + "..";
    }

    // ----- list -------------------------------------------------------------

    private void loadList() {
        screen = Screen.LIST;
        if (sessions.length() == 0) card("AGENTS\n\nLoading...");
        call(() -> WearablesApi.get(this, "/feed"), r -> {
            if (screen != Screen.LIST) return;
            if (!r.ok()) {
                card(r.error() + "\n\nTap to retry");
                sessions = new JSONArray();
                selected = -1;
                return;
            }
            sessions = r.body.optJSONArray("sessions") == null ? new JSONArray() : r.body.optJSONArray("sessions");
            JSONArray a = r.body.optJSONArray("alerts");
            alerts = a == null ? 0 : a.length();
            selected = Math.max(0, Math.min(selected, NEW.length + sessions.length() - 1));
            renderList();
        });
    }

    private void renderList() {
        int count = NEW.length + sessions.length();
        StringBuilder out = new StringBuilder("AGENTS");
        if (alerts > 0) out.append("   ").append(alerts).append(alerts == 1 ? " needs you" : " need you");
        out.append("\n\n");
        int first = Math.max(0, Math.min(selected - 3, count - WearablesApi.ROWS));
        for (int i = first; i < Math.min(count, first + WearablesApi.ROWS); i++) {
            String line;
            if (i < NEW.length) {
                line = "+ NEW " + NEW[i].toUpperCase(Locale.ROOT) + " TASK";
            } else {
                JSONObject s = sessions.optJSONObject(i - NEW.length);
                line = (s.isNull("attention") ? "  " : "! ")
                        + (s.optString("agent").equals("devin") ? "D " : "H ") + s.optString("title");
            }
            out.append(i == selected ? "> " : "  ").append(fit(line, WearablesApi.COLS - 2)).append('\n');
        }
        page(out.toString().trim());
    }

    // ----- session ----------------------------------------------------------

    private boolean onNewestPage() {
        return view == null || view.optInt("page") == view.optInt("pages");
    }

    /** page 0 means the newest page. */
    private void loadSession(int page) {
        screen = Screen.SESSION;
        ui.removeCallbacks(refresh);
        if (view == null) card("LOADING...");
        final String path = "/sessions/" + agent + "/" + id + QUERY + (page > 0 ? "&page=" + page : "");
        call(() -> WearablesApi.get(this, path), r -> {
            if (screen != Screen.SESSION) return;
            if (!r.ok()) {
                view = null;
                card(r.error() + "\n\nTap to retry\nBack = list");
                return;
            }
            view = r.body;
            StringBuilder out = new StringBuilder();
            out.append(fit((agent.equals("devin") ? "D " : "H ") + view.optString("title"), WearablesApi.COLS)).append('\n');
            out.append(fit(view.optString("status").replace('_', ' ').toUpperCase(Locale.ROOT), 22))
                    .append("  ").append(view.optInt("page")).append('/').append(view.optInt("pages")).append("\n\n");
            JSONArray lines = view.optJSONArray("lines");
            for (int i = 0; lines != null && i < lines.length(); i++) out.append(lines.optString(i)).append('\n');
            page(out.toString().trim());
            ui.postDelayed(refresh, 10000);
        });
    }

    private void showActions() {
        actions.clear();
        JSONArray a = view.optJSONArray("actions");
        for (int i = 0; a != null && i < a.length(); i++) actions.add(a.optString(i));
        actions.add("refresh");
        actionSelected = 0;
        screen = Screen.ACTIONS;
        renderActions();
    }

    private void renderActions() {
        StringBuilder out = new StringBuilder(fit(view.optString("title"), WearablesApi.COLS)).append("\n\n");
        for (int i = 0; i < actions.size(); i++) {
            String a = actions.get(i);
            String label = a.equals("reply") ? "REPLY BY VOICE" : a.equals("sleep") ? "SLEEP SESSION" : a.toUpperCase(Locale.ROOT);
            out.append(i == actionSelected ? "> " : "  ").append(label).append('\n');
        }
        page(out.toString().trim());
    }

    private void runAction(String action) {
        if (action.equals("refresh")) {
            loadSession(0);
        } else if (action.equals("reply")) {
            dictate("REPLY", text -> {
                pendingReply = text;
                screen = Screen.REVIEW;
                page("REPLY\n\n" + text + "\n\nTAP send  \u2022  BACK discard");
            }, () -> loadSession(0));
        } else {
            send("/sessions/" + agent + "/" + id + "/action", "action", action,
                    action.equals("sleep") ? this::loadList : () -> loadSession(0));
        }
    }

    /** POSTs one string field, then continues; errors stay on screen until tapped. */
    private void send(String path, String field, String value, Runnable then) {
        busy = true;
        card("SENDING...");
        call(() -> WearablesApi.post(this, path, new JSONObject().put(field, value)), r -> {
            busy = false;
            if (r.ok()) {
                then.run();
            } else {
                screen = Screen.SESSION;
                view = null;
                card(r.error() + "\n\nTap to reload\nBack = list");
            }
        });
    }

    // ----- new task ---------------------------------------------------------

    private void newTask(String target) {
        dictate("NEW " + target.toUpperCase(Locale.ROOT) + " TASK", text -> {
            busy = true;
            card("STAGING...");
            call(() -> WearablesApi.post(this, "/drafts" + QUERY,
                    new JSONObject().put("agent", target).put("text", text)), r -> {
                busy = false;
                if (!r.ok()) {
                    card(r.error() + "\n\nBack = list");
                    return;
                }
                draftId = r.body.optString("id");
                agent = target;
                screen = Screen.CONFIRM;
                StringBuilder out = new StringBuilder("START " + target.toUpperCase(Locale.ROOT) + " TASK?\n\n");
                JSONArray lines = r.body.optJSONArray("lines");
                for (int i = 0; lines != null && i < Math.min(lines.length(), WearablesApi.ROWS); i++) {
                    out.append(lines.optString(i)).append('\n');
                }
                page(out.append("\nTAP start  \u2022  BACK cancel").toString());
            });
        }, this::loadList);
    }

    private void confirm() {
        busy = true;
        card("STARTING...");
        call(() -> WearablesApi.post(this, "/drafts/" + draftId + "/confirm" + QUERY, null), r -> {
            busy = false;
            String session = r.body.optString("sessionId", "");
            if (r.ok() && !session.isEmpty()) {
                id = session;
                view = null;
                loadSession(0);
            } else {
                // Never retried automatically: the session may have started.
                screen = Screen.LIST;
                selected = -1;
                card(r.error() + "\n\nNot retried.\nTap for the list");
            }
        });
    }

    // ----- input ------------------------------------------------------------

    @Override public boolean onKeyUp(int key, KeyEvent event) {
        if (dictationKey(key)) return true;
        if (busy) return true;
        boolean tap = key == KeyEvent.KEYCODE_DPAD_CENTER || key == KeyEvent.KEYCODE_ENTER;
        int step = key == KeyEvent.KEYCODE_DPAD_DOWN || key == KeyEvent.KEYCODE_DPAD_RIGHT ? 1
                : key == KeyEvent.KEYCODE_DPAD_UP || key == KeyEvent.KEYCODE_DPAD_LEFT ? -1 : 0;
        if (!tap && step == 0 && key != KeyEvent.KEYCODE_BACK) return super.onKeyUp(key, event);
        boolean back = key == KeyEvent.KEYCODE_BACK;

        switch (screen) {
            case LIST:
                int count = NEW.length + sessions.length();
                if (back) {
                    finish();
                } else if (selected < 0) {
                    if (tap) loadList();
                } else if (step != 0) {
                    selected = (selected + step + count) % count;
                    renderList();
                } else if (selected < NEW.length) {
                    newTask(NEW[selected]);
                } else {
                    JSONObject s = sessions.optJSONObject(selected - NEW.length);
                    agent = s.optString("agent");
                    id = s.optString("id");
                    view = null;
                    loadSession(0);
                }
                return true;
            case SESSION:
                if (back) {
                    ui.removeCallbacks(refresh);
                    loadList();
                } else if (view == null) {
                    if (tap) loadSession(0);
                } else if (tap) {
                    ui.removeCallbacks(refresh);
                    showActions();
                } else {
                    int target = view.optInt("page") + step;
                    if (target >= 1 && target <= view.optInt("pages")) loadSession(target);
                }
                return true;
            case ACTIONS:
                if (back) {
                    loadSession(0);
                } else if (step != 0) {
                    actionSelected = (actionSelected + step + actions.size()) % actions.size();
                    renderActions();
                } else {
                    runAction(actions.get(actionSelected));
                }
                return true;
            case REVIEW:
                if (tap) send("/sessions/" + agent + "/" + id + "/reply", "text", pendingReply, () -> loadSession(0));
                else if (back) loadSession(0);
                return true;
            case CONFIRM:
                if (tap) confirm();
                else if (back) loadList();
                return true;
            default:
                return true;
        }
    }
}
