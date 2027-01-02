/* The library's calls for Java. Arrays are copied in and out; pictures go straight into a direct buffer or a hardware buffer. */
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>
#include <android/hardware_buffer_jni.h>
#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include <sys/auxv.h>

#include "bloodmap.h"

#define CORE(type, name) JNIEXPORT type JNICALL Java_org_bloodmap_Core_##name

/* An emulator that translates says it has the processor of the computer, whose system calls have other numbers than
 * those of the one that the library is for. The linker has everybody ask here (see build.sh). */
unsigned long __real_getauxval(unsigned long what);
unsigned long __wrap_getauxval(unsigned long what) { return what == AT_PLATFORM ? (unsigned long)"aarch64" : __real_getauxval(what); }

CORE(jlong, open)(JNIEnv *env, jclass c, jbyteArray url, jbyteArray options) {
    jsize n = (*env)->GetArrayLength(env, url), m = (*env)->GetArrayLength(env, options);
    jbyte *u = (*env)->GetByteArrayElements(env, url, NULL), *o = (*env)->GetByteArrayElements(env, options, NULL);
    jlong h = (jlong)map_new((const uint8_t *)u, (size_t)n, (const uint8_t *)o, (size_t)m);
    (*env)->ReleaseByteArrayElements(env, url, u, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, options, o, JNI_ABORT);
    return h;
}

CORE(void, free)(JNIEnv *env, jclass c, jlong h) { map_free((uint64_t)h); }

CORE(void, size)(JNIEnv *env, jclass c, jlong h, jint w, jint ht, jdouble scale) { map_size((uint64_t)h, (uint32_t)w, (uint32_t)ht, scale); }

CORE(void, look)(JNIEnv *env, jclass c, jlong h, jdoubleArray cam) {
    jdouble v[6];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 6, v);
    map_look((uint64_t)h, v[0], v[1], v[2], v[3], v[4], v[5]);
}

CORE(void, give)(JNIEnv *env, jclass c, jlong h, jbyteArray url, jbyteArray bytes, jint status) {
    jsize n = (*env)->GetArrayLength(env, url), m = (*env)->GetArrayLength(env, bytes);
    jbyte *u = (*env)->GetByteArrayElements(env, url, NULL), *b = (*env)->GetByteArrayElements(env, bytes, NULL);
    map_give((uint64_t)h, (const uint8_t *)u, (size_t)n, (const uint8_t *)b, (size_t)m, (uint32_t)status);
    (*env)->ReleaseByteArrayElements(env, url, u, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, bytes, b, JNI_ABORT);
}

CORE(jboolean, take)(JNIEnv *env, jclass c, jlong h) { return map_take((uint64_t)h) == 1; }

static jbyteArray answer(JNIEnv *env, jlong h, uint32_t n) {
    jbyteArray out = (*env)->NewByteArray(env, (jsize)n);
    uint8_t *text = malloc(n ? n : 1);
    if (!out || !text) { free(text); return out; }
    map_answer((uint64_t)h, text, n);
    (*env)->SetByteArrayRegion(env, out, 0, (jsize)n, (const jbyte *)text);
    free(text);
    return out;
}

CORE(jbyteArray, asks)(JNIEnv *env, jclass c, jlong h, jdouble now) { return answer(env, h, map_asks((uint64_t)h, now)); }

CORE(jboolean, wants)(JNIEnv *env, jclass c, jlong h, jbyteArray url) {
    jsize n = (*env)->GetArrayLength(env, url);
    jbyte *u = (*env)->GetByteArrayElements(env, url, NULL);
    uint32_t yes = map_wants((uint64_t)h, (const uint8_t *)u, (size_t)n);
    (*env)->ReleaseByteArrayElements(env, url, u, JNI_ABORT);
    return yes == 1;
}

CORE(jbyteArray, state)(JNIEnv *env, jclass c, jlong h) { return answer(env, h, map_state((uint64_t)h)); }

CORE(jbyteArray, find)(JNIEnv *env, jclass c, jlong h, jbyteArray what) {
    jsize n = (*env)->GetArrayLength(env, what);
    jbyte *w = (*env)->GetByteArrayElements(env, what, NULL);
    uint32_t m = map_find((uint64_t)h, (const uint8_t *)w, (size_t)n);
    (*env)->ReleaseByteArrayElements(env, what, w, JNI_ABORT);
    return answer(env, h, m);
}

CORE(jbyteArray, change)(JNIEnv *env, jclass c, jlong h, jbyteArray what) {
    jsize n = (*env)->GetArrayLength(env, what);
    jbyte *w = (*env)->GetByteArrayElements(env, what, NULL);
    uint32_t m = map_change((uint64_t)h, (const uint8_t *)w, (size_t)n);
    (*env)->ReleaseByteArrayElements(env, what, w, JNI_ABORT);
    return answer(env, h, m);
}

CORE(jbyteArray, image)(JNIEnv *env, jclass c, jlong h, jbyteArray name, jbyteArray picture, jbyteArray options) {
    jsize n = (*env)->GetArrayLength(env, name), m = (*env)->GetArrayLength(env, picture), k = (*env)->GetArrayLength(env, options);
    jbyte *u = (*env)->GetByteArrayElements(env, name, NULL), *p = (*env)->GetByteArrayElements(env, picture, NULL), *o = (*env)->GetByteArrayElements(env, options, NULL);
    uint32_t said = map_image((uint64_t)h, (const uint8_t *)u, (size_t)n, (const uint8_t *)p, (size_t)m, (const uint8_t *)o, (size_t)k);
    (*env)->ReleaseByteArrayElements(env, name, u, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, picture, p, JNI_ABORT);
    (*env)->ReleaseByteArrayElements(env, options, o, JNI_ABORT);
    return answer(env, h, said);
}

CORE(void, draw)(JNIEnv *env, jclass c, jlong h, jdouble now, jint margin, jobject pixels, jint size) {
    uint8_t *out = (*env)->GetDirectBufferAddress(env, pixels);
    if (out && (*env)->GetDirectBufferCapacity(env, pixels) >= size) map_draw((uint64_t)h, now, (uint32_t)margin, out, (size_t)size);
}

/* The pixels of a picture, if there are as many as it says. */
static const uint8_t *pixels_in(JNIEnv *env, jobject pixels, jint w, jint h) {
    return w > 0 && h > 0 && (*env)->GetDirectBufferCapacity(env, pixels) >= (jlong)w * h * 4 ? (*env)->GetDirectBufferAddress(env, pixels) : NULL;
}

CORE(void, picture)(JNIEnv *env, jclass c, jlong h, jbyteArray url, jobject pixels, jint w, jint ht) {
    const uint8_t *from = pixels_in(env, pixels, w, ht);
    if (!from) return;
    jsize n = (*env)->GetArrayLength(env, url);
    jbyte *u = (*env)->GetByteArrayElements(env, url, NULL);
    map_picture((uint64_t)h, (const uint8_t *)u, (size_t)n, from, (size_t)w * (size_t)ht * 4, (uint32_t)w, (uint32_t)ht);
    (*env)->ReleaseByteArrayElements(env, url, u, JNI_ABORT);
}

CORE(jboolean, show)(JNIEnv *env, jclass c, jlong h, jbyteArray source, jobject pixels, jint w, jint ht) {
    const uint8_t *from = pixels_in(env, pixels, w, ht);
    if (!from) return JNI_FALSE;
    jsize n = (*env)->GetArrayLength(env, source);
    jbyte *s = (*env)->GetByteArrayElements(env, source, NULL);
    uint32_t there = map_show((uint64_t)h, (const uint8_t *)s, (size_t)n, from, (size_t)w * (size_t)ht * 4, (uint32_t)w, (uint32_t)ht);
    (*env)->ReleaseByteArrayElements(env, source, s, JNI_ABORT);
    return there == 1;
}

/* A context of OpenGL ES that no window belongs to, and calls that not every phone has. */
typedef struct {
    EGLDisplay display;
    EGLContext context;
    EGLSurface nowhere;
    PFNEGLGETNATIVECLIENTBUFFERANDROIDPROC buffer;
    PFNEGLCREATEIMAGEKHRPROC image;
    PFNEGLDESTROYIMAGEKHRPROC drop;
    PFNGLEGLIMAGETARGETTEXTURE2DOESPROC lay;
} Card;

static void shut(Card *k) {
    eglMakeCurrent(k->display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    if (k->nowhere) eglDestroySurface(k->display, k->nowhere);
    if (k->context) eglDestroyContext(k->display, k->context);
    free(k);
}

/* Whether the card that is current is only played by the processor. */
static int played(void) {
    const char *name = (const char *)glGetString(GL_RENDERER);
    return name && (strstr(name, "SwiftShader") || strstr(name, "llvmpipe"));
}

/* Only the thread that called this may use what it returns. */
CORE(jlong, card)(JNIEnv *env, jclass c, jboolean any) {
    static const EGLint wishes[] = {EGL_RENDERABLE_TYPE, EGL_OPENGL_ES3_BIT, EGL_SURFACE_TYPE, EGL_PBUFFER_BIT,
                                    EGL_RED_SIZE, 8, EGL_GREEN_SIZE, 8, EGL_BLUE_SIZE, 8, EGL_ALPHA_SIZE, 8, EGL_NONE};
    static const EGLint version[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_NONE}, tiny[] = {EGL_WIDTH, 1, EGL_HEIGHT, 1, EGL_NONE};
    Card *k = calloc(1, sizeof *k);
    if (!k) return 0;
    EGLConfig config;
    EGLint count = 0;
    k->display = eglGetDisplay(EGL_DEFAULT_DISPLAY);
    if (eglInitialize(k->display, NULL, NULL) && eglChooseConfig(k->display, wishes, &config, 1, &count) && count == 1) {
        k->context = eglCreateContext(k->display, config, EGL_NO_CONTEXT, version);
        k->nowhere = eglCreatePbufferSurface(k->display, config, tiny);
    }
    k->buffer = (PFNEGLGETNATIVECLIENTBUFFERANDROIDPROC)eglGetProcAddress("eglGetNativeClientBufferANDROID");
    k->image = (PFNEGLCREATEIMAGEKHRPROC)eglGetProcAddress("eglCreateImageKHR");
    k->drop = (PFNEGLDESTROYIMAGEKHRPROC)eglGetProcAddress("eglDestroyImageKHR");
    k->lay = (PFNGLEGLIMAGETARGETTEXTURE2DOESPROC)eglGetProcAddress("glEGLImageTargetTexture2DOES");
    if (k->context && k->nowhere && k->buffer && k->image && k->drop && k->lay && eglMakeCurrent(k->display, k->nowhere, k->nowhere, k->context) && (any || !played())) return (jlong)k;
    shut(k);
    return 0;
}

CORE(void, forget)(JNIEnv *env, jclass c, jlong h) { map_forget((uint64_t)h); }

CORE(void, shut)(JNIEnv *env, jclass c, jlong card) { shut((Card *)card); }

static jbyteArray wrong(JNIEnv *env, const char *what) {
    jbyteArray out = (*env)->NewByteArray(env, (jsize)strlen(what));
    if (out) (*env)->SetByteArrayRegion(env, out, 0, (jsize)strlen(what), (const jbyte *)what);
    return out;
}

CORE(jbyteArray, paint)(JNIEnv *env, jclass c, jlong card, jlong h, jdouble now, jint margin, jobject buffer) {
    static const EGLint keep[] = {EGL_IMAGE_PRESERVED_KHR, EGL_TRUE, EGL_NONE};
    const Card *k = (const Card *)card;
    EGLImageKHR image = k->image(k->display, EGL_NO_CONTEXT, EGL_NATIVE_BUFFER_ANDROID, k->buffer(AHardwareBuffer_fromHardwareBuffer(env, buffer)), keep);
    if (image == EGL_NO_IMAGE_KHR) return wrong(env, "the buffer cannot be drawn on");
    GLuint texture, frame;
    glGenTextures(1, &texture);
    glActiveTexture(GL_TEXTURE0);
    glBindTexture(GL_TEXTURE_2D, texture);
    k->lay(GL_TEXTURE_2D, image);
    glGenFramebuffers(1, &frame);
    glBindFramebuffer(GL_FRAMEBUFFER, frame);
    glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture, 0);
    jbyteArray said = NULL;
    if (glCheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE) said = wrong(env, "the buffer is not complete");
    else {
        uint32_t n = map_paint((uint64_t)h, now, (uint32_t)margin, frame, (uint64_t)glInvalidateFramebuffer);
        if (n) said = answer(env, h, n);
    }
    /* Whoever shows the picture does not know when the card is done with it. */
    glFinish();
    GLenum error = glGetError();
    if (error && !said) said = wrong(env, error == GL_OUT_OF_MEMORY ? "out of memory" : "OpenGL refused something");
    glDeleteFramebuffers(1, &frame);
    glDeleteTextures(1, &texture);
    k->drop(k->display, image);
    return said;
}

CORE(jboolean, grip)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdouble x, jdouble y, jdoubleArray place) {
    jdouble v[8], out[2];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    if (view_grip(v, 8, round, x, y, out, 2) != 1) return JNI_FALSE;
    (*env)->SetDoubleArrayRegion(env, place, 0, 2, out);
    return JNI_TRUE;
}

CORE(jboolean, place)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdouble x, jdouble y, jdoubleArray place) {
    jdouble v[8], out[2];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    if (view_place(v, 8, round, x, y, out, 2) != 1) return JNI_FALSE;
    (*env)->SetDoubleArrayRegion(env, place, 0, 2, out);
    return JNI_TRUE;
}

CORE(jboolean, spot)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdouble lng, jdouble lat, jdoubleArray point) {
    jdouble v[8], out[2];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    if (view_spot(v, 8, round, lng, lat, out, 2) != 1) return JNI_FALSE;
    (*env)->SetDoubleArrayRegion(env, point, 0, 2, out);
    return JNI_TRUE;
}

CORE(jdoubleArray, spots)(JNIEnv *env, jclass c, jlong h, jdoubleArray cam, jdoubleArray places) {
    jdouble v[8];
    jsize n = (*env)->GetArrayLength(env, places), m = n / 2 * 3;
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    jdoubleArray found = (*env)->NewDoubleArray(env, m);
    if (!found) return NULL;
    jdouble *p = (*env)->GetDoubleArrayElements(env, places, NULL), *out = (*env)->GetDoubleArrayElements(env, found, NULL);
    if (p && out) map_spots((uint64_t)h, v, 8, p, (size_t)n, out, (size_t)m);
    if (out) (*env)->ReleaseDoubleArrayElements(env, found, out, 0);
    if (p) (*env)->ReleaseDoubleArrayElements(env, places, p, JNI_ABORT);
    return found;
}

CORE(void, drag)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdoubleArray place, jdouble x, jdouble y) {
    jdouble v[8], p[2];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    (*env)->GetDoubleArrayRegion(env, place, 0, 2, p);
    view_drag(v, 8, round, p[0], p[1], x, y);
    (*env)->SetDoubleArrayRegion(env, cam, 0, 8, v);
}

CORE(void, zoom)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdouble by, jdouble x, jdouble y) {
    jdouble v[8];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    view_zoom(v, 8, round, by, x, y);
    (*env)->SetDoubleArrayRegion(env, cam, 0, 8, v);
}

CORE(jdouble, fly)(JNIEnv *env, jclass c, jdoubleArray from, jdoubleArray to, jdouble part, jdoubleArray cam) {
    jdouble a[8], b[8], v[8];
    (*env)->GetDoubleArrayRegion(env, from, 0, 8, a);
    (*env)->GetDoubleArrayRegion(env, to, 0, 8, b);
    jdouble length = view_fly(a, 8, b, 8, part, v, 8);
    (*env)->SetDoubleArrayRegion(env, cam, 0, 8, v);
    return length;
}

CORE(void, fit)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdouble west, jdouble south, jdouble east, jdouble north, jdouble room) {
    jdouble v[8];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    view_fit(v, 8, round, west, south, east, north, room);
    (*env)->SetDoubleArrayRegion(env, cam, 0, 8, v);
}

CORE(void, limit)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdoubleArray limits) {
    jdouble v[8], l[7];
    jsize n = (*env)->GetArrayLength(env, limits);
    if (n > 7) n = 7;
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    (*env)->GetDoubleArrayRegion(env, limits, 0, n, l);
    view_limit(v, 8, round, l, (size_t)n);
    (*env)->SetDoubleArrayRegion(env, cam, 0, 8, v);
}

CORE(jboolean, over)(JNIEnv *env, jclass c, jdoubleArray cam, jdoubleArray seen, jdouble margin, jdouble round, jdoubleArray out) {
    jdouble v[8], s[8], m[9];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    (*env)->GetDoubleArrayRegion(env, seen, 0, 8, s);
    if (view_over(v, 8, s, 8, margin, round, m, 9) != 1) return JNI_FALSE;
    (*env)->SetDoubleArrayRegion(env, out, 0, 9, m);
    return JNI_TRUE;
}
