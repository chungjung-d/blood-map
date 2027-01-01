package org.bloodmap.example;

import android.app.Activity;
import android.os.Bundle;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

import org.bloodmap.BloodMapView;

/** A small app with nothing but a map. */
public final class MainActivity extends Activity {
    private BloodMapView map;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        map = new BloodMapView(this, "https://tiles.openfreemap.org/styles/liberty");
        map.startAt(126.978, 37.5665, 14, 0, getIntent().getBooleanExtra("tilted", false) ? 60 : 0);
        LinearLayout keys = new LinearLayout(this);
        keys.setOrientation(LinearLayout.VERTICAL);
        key(keys, "+", () -> map.zoomBy(1));
        key(keys, "-", () -> map.zoomBy(-1));
        key(keys, "N", () -> map.turnTo(0, 0));
        key(keys, "3D", () -> map.turnTo(0, map.pitch() > 1 ? 0 : 60));
        FrameLayout all = new FrameLayout(this);
        all.addView(map);
        all.addView(keys, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.END | Gravity.CENTER_VERTICAL));
        setContentView(all);
    }

    private void key(LinearLayout keys, String name, Runnable does) {
        Button b = new Button(this);
        b.setText(name);
        b.setOnClickListener(v -> does.run());
        keys.addView(b);
    }

    @Override
    protected void onDestroy() {
        map.close();
        super.onDestroy();
    }
}
