package com.adamselectric.blade;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.widget.LinearLayout;
import android.widget.TextView;

/** DPAD-driven menu: Badge Scan, Agents, Quick Note, Pair. */
public final class MainActivity extends Activity {
    private static final Class<?>[] MODES = {
            BadgeScanActivity.class, AgentsActivity.class, NoteActivity.class, PairActivity.class};
    private static final String[] LABELS = {"BADGE SCAN", "AGENTS", "QUICK NOTE", "PAIR"};
    private final TextView[] items = new TextView[MODES.length];
    private int selected;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        LinearLayout menu = new LinearLayout(this);
        menu.setOrientation(LinearLayout.VERTICAL);
        menu.setGravity(Gravity.CENTER);
        menu.setBackgroundColor(Color.BLACK);
        menu.setPadding(20, 20, 20, 20);

        TextView title = new TextView(this);
        title.setText("ADAMS FIELD");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_PX, 34);
        title.setGravity(Gravity.CENTER);
        menu.addView(title, new LinearLayout.LayoutParams(-1, 0, 1));

        for (int i = 0; i < LABELS.length; i++) {
            TextView item = new TextView(this);
            item.setText("  " + LABELS[i]);
            item.setTextSize(TypedValue.COMPLEX_UNIT_PX, 30);
            item.setGravity(Gravity.CENTER);
            item.setPadding(12, 8, 12, 8);
            items[i] = item;
            final int index = i;
            item.setOnClickListener(v -> launch(index));
            menu.addView(item, new LinearLayout.LayoutParams(-1, 0, 1));
        }

        TextView hint = new TextView(this);
        hint.setText("UP/DOWN choose \u2022 TAP open");
        hint.setTextColor(Color.GRAY);
        hint.setTextSize(TypedValue.COMPLEX_UNIT_PX, 22);
        hint.setGravity(Gravity.CENTER);
        menu.addView(hint, new LinearLayout.LayoutParams(-1, 0, 1));

        setContentView(menu);
        highlight();
        if (WearablesApi.paired(this)) startService(new Intent(this, AlertService.class));
    }

    private void highlight() {
        for (int i = 0; i < items.length; i++) {
            items[i].setTextColor(i == selected ? Color.BLACK : Color.GREEN);
            items[i].setBackgroundColor(i == selected ? Color.GREEN : Color.BLACK);
        }
    }

    private void launch(int index) {
        startActivity(new Intent(this, MODES[index]));
    }

    @Override public boolean onKeyUp(int key, KeyEvent event) {
        switch (key) {
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_LEFT:
                selected = (selected + MODES.length - 1) % MODES.length;
                highlight();
                return true;
            case KeyEvent.KEYCODE_DPAD_DOWN:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                selected = (selected + 1) % MODES.length;
                highlight();
                return true;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
                launch(selected);
                return true;
            default:
                return super.onKeyUp(key, event);
        }
    }
}
