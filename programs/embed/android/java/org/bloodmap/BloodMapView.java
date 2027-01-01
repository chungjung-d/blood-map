package org.bloodmap;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.View;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.function.Consumer;
import java.util.function.DoublePredicate;

/**
 * A map in an app for Android.
 *
 * <pre>
 * BloodMapView map = new BloodMapView(context, "https://tiles.openfreemap.org/styles/liberty");
 * map.startAt(126.978, 37.5665, 14, 0, 0);
 * </pre>
 *
 * The map is drawn on a thread of its own. Until a new picture is there, the view moves, turns and tilts the last one.
 * The app needs the permission android.permission.INTERNET.
 */
public final class BloodMapView extends View implements Painter.Listener {
    private final String style;
    private final JSONObject start = new JSONObject();
    private final Painter painter = new Painter(this);
    private final Paint smooth = new Paint(Paint.FILTER_BITMAP_FLAG);
    private final Paint words = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Matrix lie = new Matrix();
    private final GestureDetector taps;
    private final Runnable rest = () -> painter.look(this.cam, false);
    private final double density;
    /** Longitude, latitude, zoom, bearing, pitch, roll, width and height; the size in density-independent pixels. */
    private double[] cam;
    private Painter.Shot seen;
    /** Since when the picture is behind the view, 0 if it is not, and how many milliseconds it may be before it is moved there, if it is not flat. */
    private long behind;
    private static final long LATE = 100;
    private boolean opened;
    private boolean drawsIdeographs = true;
    /** Null is for the view to say. */
    private Boolean usesGpu;
    private String credit = "";
    private Consumer<JSONArray> onTap;
    private DoublePredicate step;
    private long began;

    public BloodMapView(Context context, String style) {
        super(context);
        this.style = style;
        density = getResources().getDisplayMetrics().density;
        setBackgroundColor(Color.rgb(235, 235, 230));
        setContentDescription("Map");
        words.setTextSize((float) (10 * density));
        words.setColor(Color.DKGRAY);
        taps = new GestureDetector(context, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onDown(MotionEvent e) {
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent e) {
                zoomBy(1, e.getX() / density, e.getY() / density);
                return true;
            }

            @Override
            public boolean onSingleTapConfirmed(MotionEvent e) {
                if (onTap != null) painter.find(e.getX() / density, e.getY() / density, onTap);
                return true;
            }

            @Override
            public boolean onFling(MotionEvent a, MotionEvent b, float vx, float vy) {
                if (b.getPointerCount() == 1 && held != null) fly(b.getX() / density, b.getY() / density, vx / density, vy / density);
                return true;
            }
        });
    }

    /** Where the map begins, instead of where the style says. Before the view is on screen. */
    public void startAt(double longitude, double latitude, double zoom, double bearing, double pitch) {
        try {
            start.put("center", new JSONArray().put(longitude).put(latitude)).put("zoom", zoom).put("bearing", bearing).put("pitch", pitch);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    /**
     * Whether the phone's fonts draw what China, Japan and Korea write, which is a lot to load. They do unless this says
     * otherwise before the view is on screen. Scripts whose letters a font has to put together are always drawn with them.
     */
    public void setDrawsIdeographs(boolean draws) {
        drawsIdeographs = draws;
    }

    /**
     * Whether the graphics card draws, which takes Android 10, or all cores do. Before the view is on screen. Without
     * this the card does, unless it is an emulator's that the processor plays.
     */
    public void setUsesGpu(boolean uses) {
        usesGpu = uses;
    }

    /** Hears the features where somebody tapped, topmost first. */
    public void setOnTap(Consumer<JSONArray> hears) {
        onTap = hears;
    }

    /** Changes the style, for instance {"do": "set_property", "layer": "water", "key": "fill-color", "value": "#48c"}. `done` hears what is wrong, or "". */
    public void change(JSONObject what, Consumer<String> done) {
        painter.change(what, done);
    }

    /** Frees the map. The view cannot be used any more. */
    public void close() {
        step = null;
        painter.close();
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        if (w == 0 || h == 0) return;
        // Whole numbers, as the map counts; what goes beyond the edge does not show.
        double width = Math.ceil(w / density);
        double height = Math.ceil(h / density);
        if (!opened) {
            opened = true;
            painter.open(style, start, drawsIdeographs, usesGpu, width, height, density);
            return;
        }
        painter.size(width, height, density);
        if (cam != null) {
            double[] c = cam.clone();
            c[6] = width;
            c[7] = height;
            aim(c);
        }
    }

    @Override
    public void opened(double[] first) {
        cam = first;
    }

    @Override
    public void drew(Painter.Shot shot) {
        Painter.Shot old = seen;
        seen = shot;
        // The system may be at the picture before the last one still.
        if (old != null && old.buffer != null) postOnAnimation(() -> postOnAnimation(() -> postOnAnimation(() -> painter.done(old))));
        behind = Arrays.equals(shot.cam, cam) ? 0 : shot.when;
        credit = shot.credit;
        invalidate();
    }

    @Override
    public void failed(String what) {
        credit = what;
        invalidate();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        if (seen != null && cam != null) {
            double[] m = {1, 0, -seen.margin, 0, 1, -seen.margin, 0, 0, 1};
            // What stands on the ground would bend if the picture was moved with that. If the next is on its way, better wait.
            boolean waits = seen.plain && seen.cam[6] == cam[6] && seen.cam[7] == cam[7] && (behind == 0 || SystemClock.uptimeMillis() - behind < LATE);
            if (!waits) Core.over(cam, seen.cam, seen.margin, seen.round, m);
            // From the picture's pixels to those of the screen.
            float[] v = new float[9];
            for (int i = 0; i < 9; i++) v[i] = (float) (m[i] / m[8] * (i % 3 < 2 ? 1 / seen.scale : 1) * (i < 6 ? density : 1));
            lie.setValues(v);
            // For a picture of the whole app nobody may have asked the card.
            Bitmap shown = seen.buffer != null && !canvas.isHardwareAccelerated() ? seen.picture.copy(Bitmap.Config.ARGB_8888, false) : seen.picture;
            canvas.drawBitmap(shown, lie, smooth);
        }
        float wide = words.measureText(credit);
        float pad = (float) (3 * density);
        words.setColor(0xccffffff);
        canvas.drawRect(getWidth() - wide - pad * 2, getHeight() - words.getTextSize() - pad * 2, getWidth(), getHeight(), words);
        words.setColor(Color.DKGRAY);
        canvas.drawText(credit, getWidth() - wide - pad, getHeight() - pad - words.descent() / 2, words);
    }

    /** Shows `next`. The map counts as moving until nothing has come for a moment. */
    private void aim(double[] next) {
        cam = next;
        if (behind == 0) behind = SystemClock.uptimeMillis();
        painter.look(next, true);
        removeCallbacks(rest);
        postDelayed(rest, 90);
        invalidate();
    }

    private double round() {
        return seen == null ? 0 : seen.round;
    }

    /** Calls `next` with the seconds since now for every picture on screen, until it says no or something else starts. */
    private void run(DoublePredicate next) {
        step = next;
        began = System.nanoTime();
        Choreographer.getInstance().postFrameCallback(new Choreographer.FrameCallback() {
            @Override
            public void doFrame(long t) {
                if (step == next && next.test((System.nanoTime() - began) / 1e9)) Choreographer.getInstance().postFrameCallback(this);
            }
        });
    }

    /** Glides `by` levels closer, with what is at a point staying there. */
    public void zoomBy(double by, double x, double y) {
        double[] done = {0};
        run(t -> {
            if (cam == null) return false;
            double k = Math.min(t / 0.2, 1);
            double s = by * k * (2 - k);
            double[] c = cam.clone();
            Core.zoom(c, round(), s - done[0], x, y);
            aim(c);
            done[0] = s;
            return k < 1;
        });
    }

    public void zoomBy(double by) {
        zoomBy(by, getWidth() / density / 2, getHeight() / density / 2);
    }

    public double pitch() {
        return cam == null ? 0 : cam[4];
    }

    /** Turns and tilts the view. */
    public void turnTo(double bearing, double pitch) {
        if (cam == null) return;
        double[] from = cam.clone();
        double by = (bearing - from[3] + 540) % 360 - 180;
        run(t -> {
            double k = Math.min(t / 0.4, 1);
            double s = k * k * (3 - 2 * k);
            double[] c = cam.clone();
            c[3] = (from[3] + by * s + 360) % 360;
            c[4] = from[4] + (pitch - from[4]) * s;
            aim(c);
            return k < 1;
        });
    }

    /** Let go in full swing, the map flies on for a while. */
    private void fly(double x, double y, double vx, double vy) {
        double[] place = held;
        double fade = 0.02;
        run(t -> {
            double s = (1 - Math.pow(fade, t)) / -Math.log(fade);
            double[] c = cam.clone();
            Core.drag(c, round(), place, x + vx * s, y + vy * s);
            aim(c);
            return Math.hypot(vx, vy) * Math.pow(fade, t) > 10;
        });
    }

    /** What one finger holds, or the middle of two, with how far apart those are and at what angle. */
    private double[] held;
    private double far;
    private double angle;
    private double level;
    private boolean tilts;
    private int fingers;

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (cam == null) return true;
        int n = Math.min(e.getActionMasked() == MotionEvent.ACTION_POINTER_UP ? e.getPointerCount() - 1 : e.getPointerCount(), 2);
        int first = e.getActionMasked() == MotionEvent.ACTION_POINTER_UP && e.getActionIndex() == 0 ? 1 : 0;
        int second = e.getActionMasked() == MotionEvent.ACTION_POINTER_UP && e.getActionIndex() <= first + 1 && e.getActionIndex() > 0 ? first + 2 : first + 1;
        double x = e.getX(Math.min(first, e.getPointerCount() - 1)) / density;
        double y = e.getY(Math.min(first, e.getPointerCount() - 1)) / density;
        double apart = 0;
        double at = 0;
        double lower = 0;
        if (n == 2 && second < e.getPointerCount()) {
            double u = e.getX(second) / density;
            double v = e.getY(second) / density;
            apart = Math.hypot(u - x, v - y);
            at = Math.toDegrees(Math.atan2(v - y, u - x));
            lower = Math.abs(v - y);
            x = (x + u) / 2;
            y = (y + v) / 2;
        }
        switch (e.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
            case MotionEvent.ACTION_POINTER_DOWN:
            case MotionEvent.ACTION_POINTER_UP:
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) step = null;
                fingers = n;
                held = new double[2];
                if (!Core.grip(cam, round(), x, y, held)) held = null;
                far = apart;
                angle = at;
                level = y;
                // Two fingers side by side may go up and down together to tilt.
                tilts = n == 2 && lower < 60;
                break;
            case MotionEvent.ACTION_MOVE: {
                double[] c = cam.clone();
                if (n == 2 && fingers == 2 && far > 0) {
                    boolean spreads = Math.abs(Math.log(apart / far)) > 0.08 || Math.abs((at - angle + 540) % 360 - 180) > 6;
                    if (tilts && !spreads && Math.abs(y - level) > 2) {
                        c[4] = Math.min(Math.max(c[4] - (y - level) * 0.4, 0), 85);
                        level = y;
                        aim(c);
                        break;
                    }
                    if (tilts && !spreads) break;
                    tilts = false;
                    c[2] = Math.min(Math.max(c[2] + Math.log(apart / far) / Math.log(2), -2), 22);
                    c[3] = (c[3] - ((at - angle + 540) % 360 - 180) + 360) % 360;
                    far = apart;
                    angle = at;
                }
                if (held != null) Core.drag(c, round(), held, x, y);
                aim(c);
                break;
            }
            default:
                break;
        }
        taps.onTouchEvent(e);
        return true;
    }
}
