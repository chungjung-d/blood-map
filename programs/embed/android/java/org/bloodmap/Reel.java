package org.bloodmap;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.graphics.SurfaceTexture;
import android.media.MediaPlayer;
import android.net.Uri;
import android.opengl.EGL14;
import android.opengl.EGLConfig;
import android.opengl.EGLContext;
import android.opengl.EGLDisplay;
import android.opengl.EGLSurface;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;
import android.view.Surface;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayDeque;
import java.util.List;
import java.util.Map;

/**
 * A video that a style names, over and over, and without a sound until somebody turns that on. The phone plays it, which knows
 * more kinds of videos than any map could, on a thread of its own.
 */
final class Reel {
    /** Hears of its pictures on that thread. */
    interface Listener {
        /** Red, green, blue and alpha. There is no other before `seen`. */
        void shows(Reel reel, ByteBuffer pixels, int width, int height);

        /** The phone can play none of them. */
        void fails(Reel reel);
    }

    /** One of the kinds that there are of a video, and the headers that its server wants. */
    static final class Kind {
        final String url;
        final Map<String, String> headers;

        Kind(String url, Map<String, String> headers) {
            this.url = url;
            this.headers = headers;
        }
    }

    private static final String CORNERS = "attribute vec2 at; uniform mat4 lie; varying vec2 spot;"
        + "void main() { spot = (lie * vec4(at, 0.0, 1.0)).xy; gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0); }";
    /** The upper edge comes first when the pixels are read. */
    private static final String PIXELS = "#extension GL_OES_EGL_image_external : require\n"
        + "precision mediump float; varying vec2 spot; uniform samplerExternalOES film; void main() { gl_FragColor = texture2D(film, vec2(spot.x, spot.y)); }";
    private static final int[] CONFIG = {EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT, EGL14.EGL_SURFACE_TYPE, EGL14.EGL_PBUFFER_BIT,
        EGL14.EGL_RED_SIZE, 8, EGL14.EGL_GREEN_SIZE, 8, EGL14.EGL_BLUE_SIZE, 8, EGL14.EGL_ALPHA_SIZE, 8, EGL14.EGL_NONE};

    private final Context context;
    private final Listener listener;
    private final ArrayDeque<Kind> others;
    private final HandlerThread thread = new HandlerThread("blood-map-video");
    private final Handler work;
    private final float[] lie = new float[16];
    private EGLDisplay display = EGL14.EGL_NO_DISPLAY;
    private EGLContext room = EGL14.EGL_NO_CONTEXT;
    private EGLSurface nowhere = EGL14.EGL_NO_SURFACE;
    private SurfaceTexture film;
    private Surface surface;
    private int program;
    private int picture;
    private ByteBuffer pixels;
    private int width;
    private int height;
    /** As large as the picture is that `pixels` has room for. */
    private int wide;
    private int high;
    /** Whether a picture is with the listener, and whether there is a newer one. */
    private boolean out;
    private boolean newer;
    /** Whether it can be told to play, and whether it should. */
    private boolean ready;
    private boolean plays = true;
    private boolean watched = true;
    private volatile boolean over;
    /** It tells of itself on the thread that it was made on. */
    private volatile MediaPlayer player;

    Reel(Context context, List<Kind> kinds, Listener listener) {
        this.context = context;
        this.listener = listener;
        others = new ArrayDeque<>(kinds);
        thread.start();
        work = new Handler(thread.getLooper());
        work.post(() -> {
            player = new MediaPlayer();
            if (!light()) {
                Log.w("blood-map", "videos need OpenGL ES, which there is none of");
                others.clear();
            }
            player.setOnVideoSizeChangedListener((p, w, h) -> {
                width = w;
                height = h;
                show();
            });
            player.setOnPreparedListener(p -> {
                ready = true;
                p.setLooping(true);
                p.setVolume(0, 0);
                go();
                // So that there is something to see of one that stands still.
                if (!p.isPlaying()) p.seekTo(0);
            });
            player.setOnErrorListener((p, what, extra) -> {
                next();
                return true;
            });
            next();
        });
    }

    /** Plays the first one that can be. */
    private void next() {
        if (over) return;
        ready = false;
        player.reset();
        Kind kind = others.poll();
        if (kind == null) {
            listener.fails(this);
            return;
        }
        try {
            player.setSurface(surface);
            if (kind.url.startsWith(Painter.ASSETS)) {
                try (AssetFileDescriptor f = context.getAssets().openFd(kind.url.substring(Painter.ASSETS.length()))) {
                    player.setDataSource(f.getFileDescriptor(), f.getStartOffset(), f.getLength());
                }
            } else {
                player.setDataSource(context, Uri.parse(kind.url), kind.headers);
            }
            player.prepareAsync();
        } catch (IOException | IllegalArgumentException | IllegalStateException | SecurityException e) {
            work.post(this::next);
        }
    }

    void play(boolean plays) {
        work.post(() -> {
            this.plays = plays;
            go();
        });
    }

    /** Whether anybody can see it. It stands still meanwhile. */
    void watch(boolean watched) {
        work.post(() -> {
            this.watched = watched;
            go();
        });
    }

    private void go() {
        if (over || !ready) return;
        if (plays && watched) player.start();
        else if (player.isPlaying()) player.pause();
    }

    /** What `shows` handed over was used. */
    void seen() {
        work.post(() -> {
            out = false;
            if (newer) show();
        });
    }

    /** What plays it, null at first. */
    MediaPlayer player() {
        return player;
    }

    void stop() {
        if (over) return;
        over = true;
        work.post(() -> {
            player.release();
            player = null;
            if (surface != null) surface.release();
            if (film != null) film.release();
            if (room != EGL14.EGL_NO_CONTEXT) {
                EGL14.eglMakeCurrent(display, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT);
                EGL14.eglDestroySurface(display, nowhere);
                EGL14.eglDestroyContext(display, room);
            }
            EGL14.eglReleaseThread();
            thread.quit();
        });
    }

    /** Makes what the phone draws the video on, and what reads that. */
    private boolean light() {
        display = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
        int[] version = new int[2];
        EGLConfig[] config = new EGLConfig[1];
        int[] count = new int[1];
        if (!EGL14.eglInitialize(display, version, 0, version, 1) || !EGL14.eglChooseConfig(display, CONFIG, 0, config, 0, 1, count, 0) || count[0] < 1) return false;
        room = EGL14.eglCreateContext(display, config[0], EGL14.EGL_NO_CONTEXT, new int[] {EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE}, 0);
        nowhere = EGL14.eglCreatePbufferSurface(display, config[0], new int[] {EGL14.EGL_WIDTH, 1, EGL14.EGL_HEIGHT, 1, EGL14.EGL_NONE}, 0);
        if (room == EGL14.EGL_NO_CONTEXT || !EGL14.eglMakeCurrent(display, nowhere, nowhere, room)) return false;
        program = GLES20.glCreateProgram();
        GLES20.glAttachShader(program, shader(GLES20.GL_VERTEX_SHADER, CORNERS));
        GLES20.glAttachShader(program, shader(GLES20.GL_FRAGMENT_SHADER, PIXELS));
        GLES20.glBindAttribLocation(program, 0, "at");
        GLES20.glLinkProgram(program);
        int[] linked = new int[1];
        GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, linked, 0);
        if (linked[0] == 0) return false;
        int[] names = new int[3];
        GLES20.glGenTextures(2, names, 0);
        GLES20.glGenFramebuffers(1, names, 2);
        picture = names[1];
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, picture);
        GLES20.glBindFramebuffer(GLES20.GL_FRAMEBUFFER, names[2]);
        FloatBuffer corners = ByteBuffer.allocateDirect(32).order(ByteOrder.nativeOrder()).asFloatBuffer();
        corners.put(new float[] {0, 0, 1, 0, 0, 1, 1, 1}).rewind();
        GLES20.glVertexAttribPointer(0, 2, GLES20.GL_FLOAT, false, 0, corners);
        GLES20.glEnableVertexAttribArray(0);
        film = new SurfaceTexture(names[0]);
        film.setOnFrameAvailableListener(f -> {
            newer = true;
            show();
        }, work);
        surface = new Surface(film);
        return true;
    }

    private static int shader(int kind, String text) {
        int shader = GLES20.glCreateShader(kind);
        GLES20.glShaderSource(shader, text);
        GLES20.glCompileShader(shader);
        return shader;
    }

    /** Hands over the newest picture, if the last one was used. */
    private void show() {
        if (over || out || !newer || width == 0 || height == 0) return;
        newer = false;
        film.updateTexImage();
        film.getTransformMatrix(lie);
        if (width != wide || height != high) {
            wide = width;
            high = height;
            pixels = ByteBuffer.allocateDirect(wide * high * 4);
            GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGBA, wide, high, 0, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, null);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glFramebufferTexture2D(GLES20.GL_FRAMEBUFFER, GLES20.GL_COLOR_ATTACHMENT0, GLES20.GL_TEXTURE_2D, picture, 0);
            GLES20.glViewport(0, 0, wide, high);
        }
        GLES20.glUseProgram(program);
        GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(program, "lie"), 1, false, lie, 0);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        pixels.rewind();
        GLES20.glReadPixels(0, 0, wide, high, GLES20.GL_RGBA, GLES20.GL_UNSIGNED_BYTE, pixels);
        if (GLES20.glGetError() != GLES20.GL_NO_ERROR) return;
        out = true;
        listener.shows(this, pixels, wide, high);
    }
}
