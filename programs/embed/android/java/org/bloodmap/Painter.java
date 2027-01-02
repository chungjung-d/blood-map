package org.bloodmap;

import android.content.Context;
import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import android.media.MediaPlayer;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** The half that owns the map: it fetches what the map asks for and draws it, all on a thread of its own. */
final class Painter {
    /** A picture of the map, and what it shows. */
    static final class Shot {
        Bitmap picture;
        /** What the picture is on, if the graphics card drew it. */
        HardwareBuffer buffer;
        double[] cam;
        double margin;
        double scale;
        double round;
        /** Whether it is shown as it is, and when the view was there. */
        boolean plain;
        long when;
        String credit;
        int waiting;
        /** The numbers of the pins, and where they are in it: see `Core.spots`. */
        int[] pins;
        double[] spots;
    }

    interface Listener {
        void opened(double[] cam);
        void drew(Shot shot);
        void failed(String what);
        /** Where the pins are in the last picture, after they have changed. */
        void pinned(int[] pins, double[] spots);
    }

    /** Pixels drawn beyond every edge of the view while it moves, for the view to move the picture by. */
    private static final double MARGIN = 64;
    private static final int AT_ONCE = 16;
    /** How addresses of files begin that come with the app. */
    static final String ASSETS = "file:///android_asset/";
    /** Milliseconds after which a picture counts as slow, and is drawn with fewer pixels while the map turns. */
    private static final long SLOW = 45;
    /** If pictures of a map that is not flat take less than this, they are shown as they are instead of moving them to
     * where the view has come to: that would bend buildings. */
    private static final long QUICK = 30;
    /** While a map loads, this many times as long as a picture takes goes by before the next: what arrives counts
     * for more than pictures of half a map. */
    private static final long PATIENCE = 3;
    /** Milliseconds of work on what came in, and as long again on letters, before anything else gets a turn; and how many
     * while the graphics card draws a map that moves, of which some screens show 120 pictures a second. */
    private static final long TURN = 12;
    private static final long GLANCE = 2;
    /** What changes by itself is drawn anew after this many milliseconds, as long as most screens show a picture. */
    private static final long FRAME = 16;

    private final HandlerThread thread = new HandlerThread("blood-map");
    private final Handler work;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService net = Executors.newFixedThreadPool(AT_ONCE);
    private final ArrayDeque<String> waiting = new ArrayDeque<>();
    private final Pen pen = new Pen();
    /** Those that are not drawn yet. */
    private final ArrayDeque<String> letters = new ArrayDeque<>();
    private final Listener listener;
    private final Context context;
    private final long started = SystemClock.uptimeMillis();
    private final Runnable turn = this::turn;

    private long map;
    /** Whether its style is there, and how many maps there were before it. */
    private boolean open;
    /** Why it is not, as others were last told. */
    private String told = "";
    private int past;
    private JSONObject options;
    /** Whether the graphics card was asked for, and what has a last look at what is fetched. */
    private Boolean gpu;
    private Consumer<HttpURLConnection> prepare;
    private double width;
    private double height;
    private double scale;
    private double[] cam;
    /** When it was there. */
    private long when;
    private boolean moving;
    private boolean dirty = true;
    /** Something arrived since the last picture, and when that was done. */
    private boolean news;
    private long drawn;
    /** When the last picture was begun. */
    private long began;
    private Shot last;
    private long cost;
    /** The same for the last few pictures, and whether that is less than QUICK. */
    private final ArrayDeque<Long> costs = new ArrayDeque<>();
    private boolean quick;
    private int flying;
    /** Null without a graphics card. */
    private Card card;
    private ByteBuffer pixels;
    /** How the addresses of videos and canvases begin, which go on as JSON. */
    private static final String LIVE = "live:";
    /** What moves on the map, by source: what plays it, null if it is a canvas, which the app has. */
    private final ConcurrentHashMap<String, Reel> reels = new ConcurrentHashMap<>();
    /** The addresses that the first pictures of these are the answers to. */
    private final HashMap<String, String> asked = new HashMap<>();
    /** What stands on the map: numbers, and longitudes and latitudes. */
    private int[] pins = {};
    private double[] places = {};

    Painter(Listener listener, Context context) {
        this.listener = listener;
        this.context = context;
        thread.start();
        work = new Handler(thread.getLooper());
    }

    private static byte[] bytes(String s) {
        return s.getBytes(StandardCharsets.UTF_8);
    }

    private static String text(byte[] b) {
        return new String(b, StandardCharsets.UTF_8);
    }

    void open(String style, JSONObject options, Consumer<HttpURLConnection> prepare, Boolean gpu, double width, double height, double scale) {
        work.post(() -> {
            this.options = options;
            this.prepare = prepare;
            this.gpu = gpu;
            hire();
            Log.i("blood-map", card == null ? "all cores draw" : "the graphics card draws");
            this.width = width;
            this.height = height;
            this.scale = scale;
            begin(style);
        });
    }

    private void hire() {
        if (!Boolean.FALSE.equals(gpu)) card = Card.open(gpu != null);
    }

    private void begin(String style) {
        try {
            options.put("scale", scale);
            if (cam != null) options.put("center", new JSONArray().put(cam[0]).put(cam[1])).put("zoom", cam[2]).put("bearing", cam[3]).put("pitch", cam[4]).put("roll", cam[5]);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        map = Core.open(bytes(style), bytes(options.toString()));
        resize(width, height, scale);
    }

    /** Has another style where the map is by now. */
    void restyle(String style) {
        work.post(() -> {
            Core.free(map);
            // What the card has is of the other map.
            if (card != null) {
                card.close();
                card = null;
                hire();
            }
            open = false;
            told = "";
            past++;
            waiting.clear();
            letters.clear();
            still();
            begin(style);
        });
    }

    void size(double width, double height, double scale) {
        work.post(() -> resize(width, height, scale));
    }

    private void resize(double width, double height, double scale) {
        this.width = width;
        this.height = height;
        this.scale = scale;
        Core.size(map, (int) width, (int) height, scale);
        dirty = true;
        soon();
    }

    void look(double[] cam, boolean moving) {
        long when = SystemClock.uptimeMillis();
        work.post(() -> {
            this.cam = cam;
            this.when = when;
            this.moving = moving;
            soon();
        });
    }

    /** Stops all videos. */
    private void still() {
        for (Reel reel : reels.values()) reel.stop();
        reels.clear();
        asked.clear();
    }

    /** What plays the video of `source`, null if nothing does. */
    MediaPlayer video(String source) {
        Reel reel = reels.get(source);
        return reel == null ? null : reel.player();
    }

    /** Whether the videos go on, which they do not while nobody sees the map. */
    void watch(boolean seen) {
        for (Reel reel : reels.values()) reel.watch(seen);
    }

    /** Plays what the map asks for at `url`, until it is not there any more. */
    private void live(String url) {
        try {
            JSONObject what = new JSONObject(url.substring(LIVE.length()));
            String source = what.getString("source");
            asked.put(source, url);
            Reel old = reels.remove(source);
            if (old != null) old.stop();
            JSONArray video = what.optJSONArray("video");
            if (video == null) return;
            List<Reel.Kind> kinds = new ArrayList<>();
            for (int i = 0; i < video.length(); i++) kinds.add(kind(video.getString(i)));
            reels.put(source, new Reel(context, kinds, new Reel.Listener() {
                @Override
                public void shows(Reel reel, ByteBuffer pixels, int width, int height) {
                    work.post(() -> {
                        if (reels.get(source) != reel) return;
                        if (asked.containsKey(source)) Log.i("blood-map", "the video of " + source + " plays");
                        if (!show(source, pixels, width, height)) {
                            reels.remove(source);
                            reel.stop();
                        }
                        reel.seen();
                    });
                }

                @Override
                public void fails(Reel reel) {
                    work.post(() -> {
                        if (reels.get(source) != reel) return;
                        Log.w("blood-map", "the phone cannot play the video of " + source);
                        reels.remove(source);
                        reel.stop();
                        if (asked.remove(source) != null) Core.give(map, bytes(url), new byte[0], 404);
                        soon();
                    });
                }
            }));
        } catch (JSONException e) {
            Core.give(map, bytes(url), new byte[0], 404);
        }
    }

    /** A video at `url` as `prepare` would have it. */
    private Reel.Kind kind(String url) {
        Map<String, String> headers = new HashMap<>();
        if (prepare == null || url.startsWith(ASSETS)) return new Reel.Kind(url, headers);
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            prepare.accept(c);
            for (Map.Entry<String, List<String>> h : c.getRequestProperties().entrySet()) headers.put(h.getKey(), String.join(", ", h.getValue()));
            return new Reel.Kind(c.getURL().toString(), headers);
        } catch (IOException | ClassCastException e) {
            return new Reel.Kind(url, headers);
        }
    }

    /** Has a picture be what `source` shows. Says no if there is no such source. */
    private boolean show(String source, ByteBuffer pixels, int width, int height) {
        String url = asked.remove(source);
        if (url != null) Core.picture(map, bytes(url), pixels, width, height);
        else if (!Core.show(map, bytes(source), pixels, width, height)) return false;
        dirty = true;
        soon();
        return true;
    }

    /** The same with one of the app's own. */
    void show(String source, Bitmap picture, Consumer<String> done) {
        Bitmap plain = picture.copy(Bitmap.Config.ARGB_8888, false);
        work.post(() -> {
            int width = plain.getWidth();
            int height = plain.getHeight();
            int[] colors = new int[width * height];
            plain.getPixels(colors, 0, width, 0, 0, width, height);
            ByteBuffer to = ByteBuffer.allocateDirect(width * height * 4);
            for (int c : colors) to.put((byte) (c >> 16)).put((byte) (c >> 8)).put((byte) c).put((byte) (c >>> 24));
            boolean there = show(source, to, width, height);
            main.post(() -> done.accept(there ? "" : "there is no source `" + source + "` that shows pictures"));
        });
    }

    void change(JSONObject what, Consumer<String> done) {
        Reel reel = reels.get(what.optString("source"));
        String does = what.optString("do");
        if (reel != null && (does.equals("play") || does.equals("pause"))) {
            reel.play(does.equals("play"));
            done.accept("");
            return;
        }
        work.post(() -> {
            String wrong = text(Core.change(map, bytes(what.toString())));
            dirty = true;
            soon();
            main.post(() -> done.accept(wrong));
        });
    }

    void image(String name, Bitmap picture, double ratio, Consumer<String> done) {
        work.post(() -> {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            picture.compress(Bitmap.CompressFormat.PNG, 100, out);
            String wrong = text(Core.image(map, bytes(name), out.toByteArray(), bytes("{\"pixelRatio\": " + ratio + "}")));
            dirty = true;
            soon();
            main.post(() -> done.accept(wrong));
        });
    }

    /** What `map_find` says: a list of features, or an object. */
    void find(JSONObject what, Consumer<Object> done) {
        work.post(() -> {
            Object found;
            try {
                found = new JSONTokener(text(Core.find(map, bytes(what.toString())))).nextValue();
            } catch (JSONException e) {
                found = JSONObject.NULL;
            }
            Object all = found;
            main.post(() -> done.accept(all));
        });
    }

    void pin(int[] pins, double[] places) {
        work.post(() -> {
            this.pins = pins;
            this.places = places;
            if (last == null) return;
            double[] spots = Core.spots(map, last.cam, places);
            main.post(() -> listener.pinned(pins, spots));
        });
    }

    /** `shot` is not on the screen any more. */
    void done(Shot shot) {
        if (shot.buffer == null) return;
        shot.picture.recycle();
        work.post(() -> {
            if (card != null) card.done(shot.buffer);
            else shot.buffer.close();
        });
    }

    void close() {
        net.shutdownNow();
        work.post(() -> {
            work.removeCallbacksAndMessages(null);
            still();
            Core.free(map);
            if (card != null) card.close();
            card = null;
            thread.quit();
        });
    }

    /** Takes a turn once everything that is waiting was heard. */
    private void soon() {
        work.removeCallbacks(turn);
        work.post(turn);
    }

    private void fetch() {
        while (flying < AT_ONCE && !waiting.isEmpty()) {
            String url = waiting.removeFirst();
            // The view may have moved on.
            if (!Core.wants(map, bytes(url))) continue;
            if (url.startsWith(LIVE)) {
                live(url);
                continue;
            }
            flying++;
            int mine = past;
            net.execute(() -> {
                int status = 0;
                byte[] body = new byte[0];
                try {
                    if (url.startsWith(ASSETS)) {
                        body = all(context.getAssets().open(url.substring(ASSETS.length())));
                        status = 200;
                    } else {
                        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                        c.setConnectTimeout(15_000);
                        c.setReadTimeout(30_000);
                        if (prepare != null) prepare.accept(c);
                        status = c.getResponseCode();
                        if (status / 100 == 2) body = all(c.getInputStream());
                    }
                } catch (IOException | ClassCastException e) {
                    status = 0;
                }
                int said = status;
                byte[] got = body;
                work.post(() -> {
                    flying--;
                    if (mine == past) Core.give(map, bytes(url), got, said);
                    fetch();
                    soon();
                });
            });
        }
    }

    private static byte[] all(InputStream from) throws IOException {
        try (InputStream in = from) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] part = new byte[16_384];
            for (int n; (n = in.read(part)) > 0; ) out.write(part, 0, n);
            return out.toByteArray();
        }
    }

    private double now() {
        return SystemClock.uptimeMillis() - started;
    }

    private void turn() {
        if (map == 0) return;
        if (cam != null) Core.look(map, cam);
        // Work what came into the map, but let others be heard now and then.
        long start = SystemClock.uptimeMillis();
        long most = moving && card != null ? GLANCE : TURN;
        boolean more = false;
        while (Core.take(map)) {
            news = true;
            if (SystemClock.uptimeMillis() - start > most) {
                more = true;
                break;
            }
        }
        String asks = text(Core.asks(map, now()));
        if (!asks.isEmpty()) {
            // What the newest view needs comes first.
            String[] urls = asks.split("\n");
            for (int i = urls.length - 1; i >= 0; i--) if (!Pen.draws(urls[i])) waiting.addFirst(urls[i]);
            for (String url : urls) if (Pen.draws(url)) letters.add(url);
        }
        fetch();
        while (!letters.isEmpty() && SystemClock.uptimeMillis() - start < most * 2) {
            String letter = letters.remove();
            Core.give(map, bytes(letter), pen.draw(letter), 200);
            more = true;
        }
        more |= !letters.isEmpty();
        JSONObject state;
        try {
            state = new JSONObject(text(Core.state(map)));
        } catch (JSONException e) {
            return;
        }
        if (!open) {
            if (!state.optBoolean("open")) {
                String what = state.optString("trouble");
                if (!what.isEmpty() && !what.equals(told)) main.post(() -> listener.failed(what));
                told = what;
                if (flying == 0 && state.optInt("waiting") > 0) work.postDelayed(turn, 1000);
                return;
            }
            open = true;
            double[] first = cam != null ? cam : new double[] {state.optDouble("lng"), state.optDouble("lat"), state.optDouble("zoom"), state.optDouble("bearing"), state.optDouble("pitch"), state.optDouble("roll"), width, height};
            cam = first;
            dirty = true;
            main.post(() -> listener.opened(first.clone()));
        }
        double[] view = cam.clone();
        view[6] = width;
        view[7] = height;
        boolean still = !moving && !more;
        boolean animated = state.optBoolean("moving");
        boolean same = last != null && Arrays.equals(last.cam, view);
        boolean full = same && (card != null || last.margin == 0) && last.scale == scale;
        int lacking = state.optInt("waiting");
        long rest = more || lacking > 0 ? drawn + cost * PATIENCE - SystemClock.uptimeMillis() : 0;
        // What changes by itself does so no more often than one can see. Who moves the map is not kept waiting.
        boolean due = dirty || animated || (news && rest <= 0);
        boolean draws = !same || (still && !full) || (due && SystemClock.uptimeMillis() >= began + FRAME);
        // What it lacks may be here already, and only have taken too long.
        if (draws && draw(view, still, state) > 0) more = true;
        if (more) soon();
        else if (animated || (due && !draws)) work.postDelayed(turn, Math.max(began + FRAME - SystemClock.uptimeMillis(), 0));
        else if (news) work.postDelayed(turn, rest);
        // When the network fails, the map knows when to ask again.
        else if (lacking > 0 && flying == 0) work.postDelayed(turn, 1000);
        // Once the map rests there should be a better picture than those of the way there.
        double better = state.optDouble("due", 0);
        if (better > 0) work.postDelayed(turn, (long) better + 1);
    }

    /** Notes what a picture took. */
    private void spend(long time) {
        cost = time;
        costs.add(time);
        if (costs.size() > 5) costs.remove();
        // One that took long by way of exception changes nothing.
        Long[] all = costs.toArray(new Long[0]);
        Arrays.sort(all);
        quick = all[all.length / 2] < (quick ? QUICK * 3 / 2 : QUICK);
    }

    /** Draws the map, and says how much the picture lacks. */
    private int draw(double[] view, boolean still, JSONObject state) {
        // For a card, pictures of another size are more work than the pixels that nobody sees.
        double margin = still && card == null ? 0 : MARGIN;
        boolean pans = last == null || (last.cam[2] == view[2] && last.cam[3] == view[3] && last.cam[4] == view[4]);
        double fine = still || pans || cost < SLOW ? scale : Math.max(1, scale / 2);
        if (fine != scale) Core.size(map, (int) width, (int) height, fine);
        int w = (int) Math.round((width + margin * 2) * fine);
        int h = (int) Math.round((height + margin * 2) * fine);
        long start = began = SystemClock.uptimeMillis();
        Shot shot = new Shot();
        if (card != null) {
            shot.buffer = card.draw(map, now(), (int) margin, w, h);
            if (shot.buffer != null) shot.picture = Card.show(shot.buffer);
            if (shot.picture == null) {
                Log.w("blood-map", "the graphics card failed; all cores draw");
                if (shot.buffer != null) shot.buffer.close();
                shot.buffer = null;
                card.close();
                card = null;
                Core.forget(map);
            }
        }
        if (card == null) {
            int size = w * h * 4;
            if (pixels == null || pixels.capacity() < size) pixels = ByteBuffer.allocateDirect(size);
            Core.draw(map, now(), (int) margin, pixels, size);
            shot.picture = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            pixels.rewind();
            pixels.limit(size);
            shot.picture.copyPixelsFromBuffer(pixels);
            pixels.clear();
        }
        if (fine == scale) spend(SystemClock.uptimeMillis() - start);
        else Core.size(map, (int) width, (int) height, scale);
        dirty = news = false;
        drawn = SystemClock.uptimeMillis();
        shot.cam = view;
        shot.margin = margin;
        shot.scale = fine;
        shot.round = state.optDouble("round");
        shot.plain = quick && state.optBoolean("deep");
        shot.when = when;
        shot.credit = state.optString("credit");
        try {
            shot.waiting = new JSONObject(text(Core.state(map))).optInt("waiting");
        } catch (JSONException e) {
            shot.waiting = 0;
        }
        shot.pins = pins;
        shot.spots = pins.length > 0 ? Core.spots(map, view, places) : places;
        last = shot;
        main.post(() -> listener.drew(shot));
        return shot.waiting;
    }
}
