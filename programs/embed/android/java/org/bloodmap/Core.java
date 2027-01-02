package org.bloodmap;

import android.hardware.HardwareBuffer;

import java.nio.ByteBuffer;

/** The library. What each call does is said in `programs/embed/src/exports.blood`. */
final class Core {
    static {
        System.loadLibrary("bloodmap_jni");
    }

    private Core() {}

    static native long open(byte[] url, byte[] options);
    static native void free(long map);
    static native void size(long map, int width, int height, double scale);
    static native void look(long map, double[] cam);
    static native void give(long map, byte[] url, byte[] bytes, int status);
    static native boolean take(long map);
    static native byte[] asks(long map, double now);
    static native boolean wants(long map, byte[] url);
    static native byte[] state(long map);
    static native byte[] find(long map, byte[] what);
    static native byte[] change(long map, byte[] what);
    static native byte[] image(long map, byte[] name, byte[] picture, byte[] options);
    /** Pictures of red, green, blue and alpha: what there is at an address, and what a source shows from now on. */
    static native void picture(long map, byte[] url, ByteBuffer pixels, int width, int height);
    static native boolean show(long map, byte[] source, ByteBuffer pixels, int width, int height);
    static native void draw(long map, double now, int margin, ByteBuffer pixels, int size);

    /** A context of OpenGL ES for the thread that calls, 0 if there is none. */
    static native long card(boolean any);
    static native void shut(long card);
    /** Lets go of what a card was given of a map. */
    static native void forget(long map);
    /** The same as `draw` with that, on a buffer that is as large as the picture. Says what went wrong, null if nothing did. */
    static native byte[] paint(long card, long map, double now, int margin, HardwareBuffer buffer);

    /** How far right and down places are, and whether they can be seen, three numbers for each longitude and latitude. */
    static native double[] spots(long map, double[] cam, double[] places);

    static native boolean place(double[] cam, double round, double x, double y, double[] place);
    static native boolean spot(double[] cam, double round, double longitude, double latitude, double[] point);
    static native boolean grip(double[] cam, double round, double x, double y, double[] place);
    static native void drag(double[] cam, double round, double[] place, double x, double y);
    static native void zoom(double[] cam, double round, double by, double x, double y);
    /** The view after `part`, from 0 to 1, of the way from one to another. Says how long all of it is. */
    static native double fly(double[] from, double[] to, double part, double[] cam);
    static native void fit(double[] cam, double round, double west, double south, double east, double north, double room);
    /** `limits` are the lowest and the highest zoom level and pitch, and maybe the west, south, east and north of an area. */
    static native void limit(double[] cam, double round, double[] limits);
    static native boolean over(double[] cam, double[] seen, double margin, double round, double[] matrix);
}
