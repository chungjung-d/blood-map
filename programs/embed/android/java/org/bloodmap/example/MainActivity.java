package org.bloodmap.example;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.os.Bundle;
import android.util.Log;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;

import org.bloodmap.BloodMapView;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Objects;

/** A small app with nothing but a map. */
public final class MainActivity extends Activity {
    private BloodMapView map;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        map = new BloodMapView(this, "https://tiles.openfreemap.org/styles/liberty");
        String[] at = Objects.requireNonNullElse(getIntent().getStringExtra("at"), "126.978,37.5665").split(",");
        map.startAt(Double.parseDouble(at[0]), Double.parseDouble(at[1]), 14, 0, getIntent().getBooleanExtra("tilted", false) ? 60 : 0);
        if (getIntent().hasExtra("gpu")) map.setUsesGpu(getIntent().getBooleanExtra("gpu", true));
        Button sign = new Button(this);
        sign.setText("경복궁");
        sign.setOnClickListener(v -> map.turnTo(0, 60));
        map.pin(sign, 126.9770, 37.5796);
        map.setOnOpen(this::mark);
        // A style that comes with the app, shown after the other.
        if (getIntent().getBooleanExtra("own", false)) map.postDelayed(this::change, 10_000);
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

    private void change() {
        map.setOnOpen(() -> {
            Bitmap kite = Bitmap.createBitmap(100, 100, Bitmap.Config.ARGB_8888);
            Path edge = new Path();
            edge.moveTo(50, 0);
            edge.lineTo(100, 50);
            edge.lineTo(50, 100);
            edge.lineTo(0, 50);
            Paint orange = new Paint(Paint.ANTI_ALIAS_FLAG);
            orange.setColor(Color.rgb(255, 150, 0));
            new Canvas(kite).drawPath(edge, orange);
            map.show("kite", kite, this::hear);
        });
        map.setStyle("file:///android_asset/style.json");
        map.fitBounds(126.958, 37.5512, 127.0098, 37.5957, 30, 22, 1);
    }

    /** Puts an icon of the app's own at the south gate. */
    private void mark() {
        float d = getResources().getDisplayMetrics().density;
        Bitmap flag = Bitmap.createBitmap(getResources().getDisplayMetrics(), (int) (24 * d), (int) (30 * d), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(flag);
        canvas.scale(d, d);
        Paint red = new Paint(Paint.ANTI_ALIAS_FLAG);
        red.setColor(Color.RED);
        canvas.drawRect(0, 0, 3, 30, red);
        Path cloth = new Path();
        cloth.moveTo(3, 1);
        cloth.lineTo(24, 9);
        cloth.lineTo(3, 17);
        canvas.drawPath(cloth, red);
        map.addImage("flag", flag, this::hear);
        try {
            map.change(new JSONObject("{'do': 'add_source', 'source': 'gate', 'value': {'type': 'geojson', 'data': {'type': 'Point', 'coordinates': [126.9753, 37.56]}}}"), this::hear);
            map.change(new JSONObject("{'do': 'add_layer', 'value': {'id': 'gate', 'type': 'symbol', 'source': 'gate', 'layout': {'icon-image': 'flag', 'icon-anchor': 'bottom-left'}}}"), this::hear);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    private void hear(String wrong) {
        if (!wrong.isEmpty()) Log.e("blood-map", "the change failed: " + wrong);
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
