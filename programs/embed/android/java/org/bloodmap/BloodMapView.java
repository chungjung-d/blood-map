package org.bloodmap;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.media.MediaPlayer;
import android.os.SystemClock;
import android.view.Choreographer;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.util.Arrays;
import java.util.TreeMap;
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
public final class BloodMapView extends FrameLayout implements Painter.Listener {
    /** A view that stands on the map, until it is removed. */
    public final class Pin {
        private final int number;
        private final View view;
        private final float right;
        private final float down;
        private double[] place;
        /** Where that is in the last picture, or null if it cannot be seen. */
        private double[] spot;

        private Pin(int number, View view, double[] place, float right, float down) {
            this.number = number;
            this.view = view;
            this.place = place;
            this.right = right;
            this.down = down;
        }

        public void moveTo(double longitude, double latitude) {
            place = new double[] {longitude, latitude};
            tellPins();
        }

        public void remove() {
            if (pins.remove(number) == null) return;
            removeView(view);
            tellPins();
        }
    }

    private String style;
    private final JSONObject start = new JSONObject();
    private final Painter painter = new Painter(this, getContext().getApplicationContext());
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
    private Runnable onOpen;
    private Runnable onMove;
    private Consumer<String> onTrouble;
    private Consumer<HttpURLConnection> prepare;
    /** What was asked for before the map was open, null if nothing was. */
    private Runnable early;
    /** The lowest and the highest zoom level and pitch, and maybe the west, south, east and north of an area. */
    private double[] limits = {-2, 22, 85};
    private DoublePredicate step;
    private long began;
    private final TreeMap<Integer, Pin> pins = new TreeMap<>();
    private int lastPin;
    /** How the last picture lies in the view, as nine numbers, both in density-independent pixels. */
    private double[] laid;

    public BloodMapView(Context context, String style) {
        super(context);
        this.style = style;
        density = getResources().getDisplayMetrics().density;
        setBackgroundColor(Color.rgb(235, 235, 230));
        setWillNotDraw(false);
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
                if (onTap != null) featuresAt(e.getX(), e.getY(), onTap);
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

    /** How close and how far one can go, -2 to 22 if this does not say otherwise. */
    public void setZoomRange(double least, double most) {
        limits[0] = least;
        limits[1] = most;
        limit();
    }

    /** How far one can tilt the map, in degrees, 85 if this does not say otherwise. */
    public void setMaxPitch(double most) {
        limits[2] = most;
        limit();
    }

    /**
     * Nothing outside of this can be looked at, unless the map is a globe: then its middle stays in there. It goes across
     * the 180th meridian if `east` is less than `west`.
     */
    public void setMaxBounds(double west, double south, double east, double north) {
        limits = new double[] {limits[0], limits[1], limits[2], west, south, east, north};
        limit();
    }

    /** One can go anywhere again. */
    public void clearMaxBounds() {
        limits = Arrays.copyOf(limits, 3);
    }

    /** Goes back to where one may be. */
    private void limit() {
        if (cam == null) return;
        double[] c = cam.clone();
        Core.limit(c, round(), limits);
        if (!Arrays.equals(c, cam)) aim(c);
    }

    /** Takes `c` closer by so many levels, as far as the limits allow, with what is at a point staying there. */
    private void closer(double[] c, double by, double x, double y) {
        double[] next = c.clone();
        next[2] = Math.min(Math.max(c[2] + by, -2), 22);
        Core.limit(next, round(), limits);
        Core.zoom(c, round(), next[2] - c[2], x, y);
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

    /**
     * Has a last look at every connection before it goes out, for instance to add a key with `setRequestProperty`. Before
     * the view is on screen. It is called on threads of the map's.
     */
    public void setPrepare(Consumer<HttpURLConnection> looks) {
        prepare = looks;
    }

    /** The style is there, the first or another one. Changes of it are for here. */
    public void setOnOpen(Runnable hears) {
        onOpen = hears;
    }

    /** The view has changed. */
    public void setOnMove(Runnable hears) {
        onMove = hears;
    }

    /** The style cannot be used, and why. */
    public void setOnTrouble(Consumer<String> hears) {
        onTrouble = hears;
    }

    /** Hears the features where somebody tapped, topmost first. */
    public void setOnTap(Consumer<JSONArray> hears) {
        onTap = hears;
    }

    /**
     * Shows another style where the map is by now. Until there is a picture of it the last one stays. Files that come with
     * the app begin with file:///android_asset/.
     */
    public void setStyle(String style) {
        this.style = style;
        if (opened) painter.restyle(style);
    }

    /**
     * Changes the style, once it is there, for instance {"do": "set_property", "layer": "water", "key": "fill-color",
     * "value": "#48c"}. `done` hears what is wrong, or "".
     */
    public void change(JSONObject what, Consumer<String> done) {
        painter.change(what, done);
    }

    /**
     * What plays the video of `source`, null until the map has asked for it. It has no sound until that is turned on:
     * `map.video("clip").setVolume(1, 1)`. To have it stand still or go on is for `change`.
     */
    public MediaPlayer video(String source) {
        return painter.video(source);
    }

    /**
     * Has `picture` be what the canvas source `source` shows from now on, once the style is there. `done` hears what is wrong,
     * or an empty string.
     */
    public void show(String source, Bitmap picture, Consumer<String> done) {
        painter.show(source, picture, done);
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        super.onWindowVisibilityChanged(visibility);
        painter.watch(visibility == VISIBLE);
    }

    /**
     * Has `picture` be the icon `name` for the symbols and patterns of the style, as large as in the app. The style has to
     * be there. `done` hears what is wrong, or "".
     */
    public void addImage(String name, Bitmap picture, Consumer<String> done) {
        double ratio = picture.getDensity() == Bitmap.DENSITY_NONE ? 1 : picture.getDensity() / 160.0;
        painter.image(name, picture, ratio, done);
    }

    /**
     * Finds what is drawn at a point of the view, in its pixels, topmost first, as GeoJSON features that also say their
     * `layer`, `source` and `sourceLayer`. With `layers`, only what those draw.
     */
    public void featuresAt(double x, double y, Consumer<JSONArray> done, String... layers) {
        try {
            find(new JSONObject().put("x", x / density).put("y", y / density), layers, done);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    /**
     * The same for all that is in a part of the view. A feature that is in several tiles comes several times, each time as
     * what of it is in one.
     */
    public void featuresIn(double left, double top, double right, double bottom, Consumer<JSONArray> done, String... layers) {
        try {
            JSONArray area = new JSONArray().put(left / density).put(top / density).put(right / density).put(bottom / density);
            find(new JSONObject().put("area", area), layers, done);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    private void find(JSONObject what, String[] layers, Consumer<JSONArray> done) throws JSONException {
        if (layers.length > 0) what.put("layers", new JSONArray(layers));
        painter.find(what, all -> done.accept(all instanceof JSONArray ? (JSONArray) all : new JSONArray()));
    }

    /**
     * Looks into a group of points in `source`, by the `cluster_id` among its properties. `done` hears the `zoom` from which
     * on it is shown as several, and the `points` in it, at most `limit` after the first `offset`, or null if there is no
     * such group any more.
     */
    public void cluster(String source, int id, int limit, int offset, Consumer<JSONObject> done) {
        try {
            JSONObject what = new JSONObject().put("source", source).put("cluster", id).put("limit", limit).put("offset", offset);
            painter.find(what, all -> done.accept(all instanceof JSONObject ? (JSONObject) all : null));
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    /** The same as below for the middle of the lower edge of `view`. */
    public Pin pin(View view, double longitude, double latitude) {
        return pin(view, longitude, latitude, 0.5f, 1);
    }

    /**
     * Has `view` stand on the map, with the point of it there that is as far `right` and `down` in it, in shares of its
     * width and height. It is hidden while the place cannot be seen, behind the globe or a hill.
     */
    public Pin pin(View view, double longitude, double latitude, float right, float down) {
        Pin pin = new Pin(++lastPin, view, new double[] {longitude, latitude}, right, down);
        view.setVisibility(INVISIBLE);
        // How large it is shows later.
        view.addOnLayoutChangeListener((v, l, t, r, b, l0, t0, r0, b0) -> stand(pin));
        addView(view, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        pins.put(pin.number, pin);
        tellPins();
        return pin;
    }

    private void tellPins() {
        int[] numbers = new int[pins.size()];
        double[] places = new double[numbers.length * 2];
        int i = 0;
        for (Pin pin : pins.values()) {
            numbers[i] = pin.number;
            System.arraycopy(pin.place, 0, places, i++ * 2, 2);
        }
        painter.pin(numbers, places);
    }

    @Override
    public void pinned(int[] numbers, double[] spots) {
        for (int i = 0; i < numbers.length; i++) {
            Pin pin = pins.get(numbers[i]);
            if (pin != null) pin.spot = spots[i * 3 + 2] == 1 ? new double[] {spots[i * 3], spots[i * 3 + 1]} : null;
        }
        for (Pin pin : pins.values()) stand(pin);
    }

    /** Puts a pin where it belongs by now. At rest that is on whole pixels, to be sharp. */
    private void stand(Pin pin) {
        double[] m = laid;
        double x = m == null || pin.spot == null ? 0 : pin.spot[0] + seen.margin;
        double y = m == null || pin.spot == null ? 0 : pin.spot[1] + seen.margin;
        double w = m == null || pin.spot == null ? 0 : m[6] * x + m[7] * y + m[8];
        pin.view.setVisibility(w > 0 ? VISIBLE : INVISIBLE);
        if (w <= 0) return;
        double left = (m[0] * x + m[1] * y + m[2]) / w * density - pin.right * pin.view.getWidth();
        double top = (m[3] * x + m[4] * y + m[5]) / w * density - pin.down * pin.view.getHeight();
        pin.view.setTranslationX((float) (behind == 0 ? Math.round(left) : left));
        pin.view.setTranslationY((float) (behind == 0 ? Math.round(top) : top));
    }

    /** Where a place on the ground is in the view, in its pixels, or null if that is behind the globe or the camera. Hills are
     * not taken into account: what should stand on them is for `pin`. */
    public double[] project(double longitude, double latitude) {
        double[] p = new double[2];
        return cam != null && Core.spot(cam, round(), longitude, latitude, p) ? new double[] {p[0] * density, p[1] * density} : null;
    }

    /** The longitude and latitude at a point of the view, or null where that is sky. Hills are not taken into account here either. */
    public double[] unproject(double x, double y) {
        double[] p = new double[2];
        return cam != null && Core.place(cam, round(), x / density, y / density, p) ? p : null;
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
            try {
                start.put("letters", true).put("eastern", drawsIdeographs).put("plays", true);
            } catch (JSONException e) {
                throw new IllegalArgumentException(e);
            }
            painter.open(style, start, prepare, usesGpu, width, height, density);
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
        // Another style changes nothing about where the map is.
        if (cam == null) cam = first;
        limit();
        Runnable asked = early;
        early = null;
        if (asked != null) asked.run();
        if (onOpen != null) onOpen.run();
    }

    @Override
    public void drew(Painter.Shot shot) {
        Painter.Shot old = seen;
        seen = shot;
        // The system may be at the picture before the last one still.
        if (old != null && old.buffer != null) postOnAnimation(() -> postOnAnimation(() -> postOnAnimation(() -> painter.done(old))));
        behind = Arrays.equals(shot.cam, cam) ? 0 : shot.when;
        credit = shot.credit;
        place();
        pinned(shot.pins, shot.spots);
        invalidate();
    }

    /** Lays the last picture where it belongs in the view as it is now. */
    private void place() {
        if (seen == null || cam == null) return;
        double[] m = {1, 0, -seen.margin, 0, 1, -seen.margin, 0, 0, 1};
        // What stands on the ground would bend if the picture was moved with that. If the next is on its way, better wait.
        boolean waits = seen.plain && seen.cam[6] == cam[6] && seen.cam[7] == cam[7] && (behind == 0 || SystemClock.uptimeMillis() - behind < LATE);
        if (!waits) Core.over(cam, seen.cam, seen.margin, seen.round, m);
        laid = m;
        for (Pin pin : pins.values()) stand(pin);
    }

    @Override
    public void failed(String what) {
        credit = what;
        invalidate();
        if (onTrouble != null) onTrouble.accept(what);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        if (laid != null) {
            double[] m = laid;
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

    /** Shows `next`, or what comes closest to it that the limits allow. The map counts as moving until nothing has come for a moment. */
    private void aim(double[] next) {
        Core.limit(next, round(), limits);
        cam = next;
        if (behind == 0) behind = SystemClock.uptimeMillis();
        painter.look(next, true);
        place();
        removeCallbacks(rest);
        postDelayed(rest, 90);
        invalidate();
        if (onMove != null) onMove.run();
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
            closer(c, s - done[0], x, y);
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

    /** Longitude, latitude, zoom, bearing and pitch of the view, null until the map is open. */
    public double[] camera() {
        return cam == null ? null : Arrays.copyOf(cam, 5);
    }

    /** Goes there at once. A map that is not open yet will open there. */
    public void jumpTo(double longitude, double latitude, double zoom, double bearing, double pitch) {
        double[] to = {longitude, latitude, zoom, bearing, pitch};
        if (cam == null) {
            early = () -> jumpTo(longitude, latitude, zoom, bearing, pitch);
            return;
        }
        step = null;
        double[] c = cam.clone();
        System.arraycopy(to, 0, c, 0, 5);
        aim(c);
    }

    /** Glides there in so many seconds, or goes at once if the map is not open yet or the phone should move less. */
    public void easeTo(double longitude, double latitude, double zoom, double bearing, double pitch, double seconds) {
        if (cam == null || !ValueAnimator.areAnimatorsEnabled()) {
            jumpTo(longitude, latitude, zoom, bearing, pitch);
            return;
        }
        double[] from = cam.clone();
        double[] to = {longitude, latitude, zoom, from[3] + (bearing - from[3] + 540) % 360 - 180, pitch};
        run(t -> {
            double k = Math.min(t / Math.max(seconds, 0.001), 1);
            double s = k * k * (3 - 2 * k);
            double[] c = cam.clone();
            for (int i = 0; i < 5; i++) c[i] = from[i] + (to[i] - from[i]) * s;
            c[3] = (c[3] + 360) % 360;
            aim(c);
            return k < 1;
        });
    }

    /** The same for places that are far: it goes up first and then down again, and takes as long as is pleasant. */
    public void flyTo(double longitude, double latitude, double zoom, double bearing, double pitch) {
        flyTo(longitude, latitude, zoom, bearing, pitch, -1);
    }

    /** The same in so many seconds. */
    public void flyTo(double longitude, double latitude, double zoom, double bearing, double pitch, double seconds) {
        if (cam == null || seconds == 0 || !ValueAnimator.areAnimatorsEnabled()) {
            jumpTo(longitude, latitude, zoom, bearing, pitch);
            return;
        }
        double[] from = cam.clone();
        double[] to = {longitude, latitude, zoom, bearing, pitch, from[5], from[6], from[7]};
        Core.limit(to, round(), limits);
        double all = seconds > 0 ? seconds : Core.fly(from, to, 0, new double[8]) / 1.2;
        run(t -> {
            double k = Math.min(t / Math.max(all, 0.001), 1);
            double[] c = new double[8];
            Core.fly(from, to, k * k * (3 - 2 * k), c);
            // The view may have another size by now.
            System.arraycopy(cam, 6, c, 6, 2);
            aim(c);
            return k < 1;
        });
    }

    /** Flies to where all of an area is in view, turned and tilted as it is, with `padding` density-independent pixels left at every edge. */
    public void fitBounds(double west, double south, double east, double north, double padding) {
        fitBounds(west, south, east, north, padding, 22, -1);
    }

    /** The same in so many seconds, or as long as is pleasant if that is less than 0, and no closer than `maxZoom`. */
    public void fitBounds(double west, double south, double east, double north, double padding, double maxZoom, double seconds) {
        if (cam == null) {
            Runnable before = early;
            early = () -> {
                if (before != null) before.run();
                fitBounds(west, south, east, north, padding, maxZoom, 0);
            };
            return;
        }
        double[] c = cam.clone();
        Core.fit(c, round(), west, south, east, north, padding);
        flyTo(c[0], c[1], Math.min(c[2], maxZoom), c[3], c[4], seconds);
    }

    /** Turns and tilts the view. */
    public void turnTo(double bearing, double pitch) {
        if (cam != null) easeTo(cam[0], cam[1], cam[2], bearing, pitch, 0.4);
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
                    // Only as close as one may go, for what is held to stay under the fingers.
                    double[] near = c.clone();
                    Core.limit(near, round(), limits);
                    c[2] = near[2];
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
