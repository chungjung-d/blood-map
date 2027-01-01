/* The library's calls for Java. Arrays are copied in and out; pictures go straight into a direct buffer. */
#include <jni.h>
#include <stdlib.h>

#include "bloodmap.h"

#define CORE(type, name) JNIEXPORT type JNICALL Java_org_bloodmap_Core_##name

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

static jbyteArray said(JNIEnv *env, jlong h, uint32_t n) {
    jbyteArray out = (*env)->NewByteArray(env, (jsize)n);
    uint8_t *text = malloc(n ? n : 1);
    if (!out || !text) { free(text); return out; }
    map_answer((uint64_t)h, text, n);
    (*env)->SetByteArrayRegion(env, out, 0, (jsize)n, (const jbyte *)text);
    free(text);
    return out;
}

CORE(jbyteArray, asks)(JNIEnv *env, jclass c, jlong h, jdouble now) { return said(env, h, map_asks((uint64_t)h, now)); }

CORE(jboolean, wants)(JNIEnv *env, jclass c, jlong h, jbyteArray url) {
    jsize n = (*env)->GetArrayLength(env, url);
    jbyte *u = (*env)->GetByteArrayElements(env, url, NULL);
    uint32_t yes = map_wants((uint64_t)h, (const uint8_t *)u, (size_t)n);
    (*env)->ReleaseByteArrayElements(env, url, u, JNI_ABORT);
    return yes == 1;
}

CORE(jbyteArray, state)(JNIEnv *env, jclass c, jlong h) { return said(env, h, map_state((uint64_t)h)); }

CORE(jbyteArray, find)(JNIEnv *env, jclass c, jlong h, jdouble x, jdouble y) { return said(env, h, map_find((uint64_t)h, x, y)); }

CORE(jbyteArray, change)(JNIEnv *env, jclass c, jlong h, jbyteArray what) {
    jsize n = (*env)->GetArrayLength(env, what);
    jbyte *w = (*env)->GetByteArrayElements(env, what, NULL);
    uint32_t m = map_change((uint64_t)h, (const uint8_t *)w, (size_t)n);
    (*env)->ReleaseByteArrayElements(env, what, w, JNI_ABORT);
    return said(env, h, m);
}

CORE(void, draw)(JNIEnv *env, jclass c, jlong h, jdouble now, jint margin, jobject pixels, jint size) {
    uint8_t *out = (*env)->GetDirectBufferAddress(env, pixels);
    if (out && (*env)->GetDirectBufferCapacity(env, pixels) >= size) map_draw((uint64_t)h, now, (uint32_t)margin, out, (size_t)size);
}

CORE(jboolean, grip)(JNIEnv *env, jclass c, jdoubleArray cam, jdouble round, jdouble x, jdouble y, jdoubleArray place) {
    jdouble v[8], out[2];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    if (view_grip(v, 8, round, x, y, out, 2) != 1) return JNI_FALSE;
    (*env)->SetDoubleArrayRegion(env, place, 0, 2, out);
    return JNI_TRUE;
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

CORE(jboolean, over)(JNIEnv *env, jclass c, jdoubleArray cam, jdoubleArray seen, jdouble margin, jdouble round, jdoubleArray out) {
    jdouble v[8], s[8], m[9];
    (*env)->GetDoubleArrayRegion(env, cam, 0, 8, v);
    (*env)->GetDoubleArrayRegion(env, seen, 0, 8, s);
    if (view_over(v, 8, s, 8, margin, round, m, 9) != 1) return JNI_FALSE;
    (*env)->SetDoubleArrayRegion(env, out, 0, 9, m);
    return JNI_TRUE;
}
