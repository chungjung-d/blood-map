package org.bloodmap;

import android.graphics.Bitmap;
import android.hardware.HardwareBuffer;
import android.os.Build;
import android.util.Log;

import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;

/** Draws with the graphics card, on pictures that never leave it. Only the thread that opened one may use it. */
final class Card {
    private final long card;
    /** Those that nobody shows any more, all as large as the last picture. */
    private final ArrayDeque<HardwareBuffer> free = new ArrayDeque<>();
    private int width;
    private int height;

    private Card(long card) {
        this.card = card;
    }

    /**
     * One, if this phone has what it takes. One that the processor plays, as in some emulators, is slower than none,
     * and only for those who want `any`.
     */
    static Card open(boolean any) {
        long card = Build.VERSION.SDK_INT >= 29 ? Core.card(any) : 0;
        return card == 0 ? null : new Card(card);
    }

    /** A picture of the map. `done` has to hear when it is not shown any more. Null if that did not work. */
    HardwareBuffer draw(long map, double now, int margin, int w, int h) {
        if (w != width || h != height) {
            width = w;
            height = h;
            for (HardwareBuffer old; (old = free.poll()) != null; ) old.close();
        }
        HardwareBuffer b = free.poll();
        if (b == null) {
            try {
                b = HardwareBuffer.create(w, h, HardwareBuffer.RGBA_8888, 1, HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE | HardwareBuffer.USAGE_GPU_COLOR_OUTPUT);
            } catch (IllegalArgumentException | IllegalStateException e) {
                return null;
            }
        }
        byte[] wrong = Core.paint(card, map, now, margin, b);
        if (wrong == null) return b;
        Log.w("blood-map", new String(wrong, StandardCharsets.UTF_8));
        b.close();
        return null;
    }

    /** What is on `b`, until it is drawn on again. */
    static Bitmap show(HardwareBuffer b) {
        if (Build.VERSION.SDK_INT < 29) return null;
        Bitmap picture = Bitmap.wrapHardwareBuffer(b, null);
        if (picture != null) picture.setHasAlpha(false);
        return picture;
    }

    void done(HardwareBuffer b) {
        if (b.getWidth() == width && b.getHeight() == height) free.add(b);
        else b.close();
    }

    void close() {
        for (HardwareBuffer b; (b = free.poll()) != null; ) b.close();
        Core.shut(card);
    }
}
