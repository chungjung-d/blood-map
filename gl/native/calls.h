// Every function of OpenGL that is used, as `Gl` in gl/src/gl.blood has it: what it gives back, its name and what it takes.
#include <stddef.h>
#include <stdint.h>

#define CALLS(X) \
    X(void, glGetIntegerv, (uint32_t a, int32_t *b), (a, b)) \
    X(uint32_t, glGetError, (void), ()) \
    X(void, glEnable, (uint32_t a), (a)) \
    X(void, glDisable, (uint32_t a), (a)) \
    X(void, glFlush, (void), ()) \
    X(void, glFinish, (void), ()) \
    X(uint32_t, glCreateProgram, (void), ()) \
    X(uint32_t, glCreateShader, (uint32_t a), (a)) \
    X(void, glShaderSource, (uint32_t a, int32_t b, const uint64_t *c, const int32_t *d), (a, b, c, d)) \
    X(void, glCompileShader, (uint32_t a), (a)) \
    X(void, glGetShaderInfoLog, (uint32_t a, int32_t b, int32_t *c, uint8_t *d), (a, b, c, d)) \
    X(void, glDeleteShader, (uint32_t a), (a)) \
    X(void, glAttachShader, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glLinkProgram, (uint32_t a), (a)) \
    X(void, glGetProgramiv, (uint32_t a, uint32_t b, int32_t *c), (a, b, c)) \
    X(void, glGetProgramInfoLog, (uint32_t a, int32_t b, int32_t *c, uint8_t *d), (a, b, c, d)) \
    X(void, glUseProgram, (uint32_t a), (a)) \
    X(void, glDeleteProgram, (uint32_t a), (a)) \
    X(int32_t, glGetUniformLocation, (uint32_t a, const char *b), (a, b)) \
    X(void, glUniform1i, (int32_t a, int32_t b), (a, b)) \
    X(void, glUniform4fv, (int32_t a, int32_t b, const float *c), (a, b, c)) \
    X(void, glGenVertexArrays, (int32_t a, uint32_t *b), (a, b)) \
    X(void, glBindVertexArray, (uint32_t a), (a)) \
    X(void, glDeleteVertexArrays, (int32_t a, const uint32_t *b), (a, b)) \
    X(void, glGenBuffers, (int32_t a, uint32_t *b), (a, b)) \
    X(void, glBindBuffer, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glBufferData, (uint32_t a, int64_t b, const void *c, uint32_t d), (a, b, c, d)) \
    X(void, glDeleteBuffers, (int32_t a, const uint32_t *b), (a, b)) \
    X(void, glEnableVertexAttribArray, (uint32_t a), (a)) \
    X(void, glVertexAttribPointer, (uint32_t a, int32_t b, uint32_t c, uint8_t d, int32_t e, uint64_t f), (a, b, c, d, e, f)) \
    X(void, glVertexAttribIPointer, (uint32_t a, int32_t b, uint32_t c, int32_t d, uint64_t e), (a, b, c, d, e)) \
    X(void, glVertexAttribDivisor, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glDrawElements, (uint32_t a, int32_t b, uint32_t c, uint64_t d), (a, b, c, d)) \
    X(void, glDrawArrays, (uint32_t a, int32_t b, int32_t c), (a, b, c)) \
    X(void, glDrawArraysInstanced, (uint32_t a, int32_t b, int32_t c, int32_t d), (a, b, c, d)) \
    X(void, glActiveTexture, (uint32_t a), (a)) \
    X(void, glGenTextures, (int32_t a, uint32_t *b), (a, b)) \
    X(void, glBindTexture, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glDeleteTextures, (int32_t a, const uint32_t *b), (a, b)) \
    X(void, glTexParameteri, (uint32_t a, uint32_t b, int32_t c), (a, b, c)) \
    X(void, glTexImage2D, (uint32_t a, int32_t b, int32_t c, int32_t d, int32_t e, int32_t f, uint32_t g, uint32_t h, const void *i), (a, b, c, d, e, f, g, h, i)) \
    X(void, glTexSubImage2D, (uint32_t a, int32_t b, int32_t c, int32_t d, int32_t e, int32_t f, uint32_t g, uint32_t h, const uint32_t *i), (a, b, c, d, e, f, g, h, i)) \
    X(void, glGenerateMipmap, (uint32_t a), (a)) \
    X(void, glPixelStorei, (uint32_t a, int32_t b), (a, b)) \
    X(void, glGenFramebuffers, (int32_t a, uint32_t *b), (a, b)) \
    X(void, glBindFramebuffer, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glDeleteFramebuffers, (int32_t a, const uint32_t *b), (a, b)) \
    X(void, glFramebufferTexture2D, (uint32_t a, uint32_t b, uint32_t c, uint32_t d, int32_t e), (a, b, c, d, e)) \
    X(void, glFramebufferRenderbuffer, (uint32_t a, uint32_t b, uint32_t c, uint32_t d), (a, b, c, d)) \
    X(uint32_t, glCheckFramebufferStatus, (uint32_t a), (a)) \
    X(void, glBlitFramebuffer, (int32_t a, int32_t b, int32_t c, int32_t d, int32_t e, int32_t f, int32_t g, int32_t h, uint32_t i, uint32_t j), (a, b, c, d, e, f, g, h, i, j)) \
    X(void, glGenRenderbuffers, (int32_t a, uint32_t *b), (a, b)) \
    X(void, glBindRenderbuffer, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glRenderbufferStorageMultisample, (uint32_t a, int32_t b, uint32_t c, int32_t d, int32_t e), (a, b, c, d, e)) \
    X(void, glDeleteRenderbuffers, (int32_t a, const uint32_t *b), (a, b)) \
    X(void, glReadPixels, (int32_t a, int32_t b, int32_t c, int32_t d, uint32_t e, uint32_t f, void *g), (a, b, c, d, e, f, g)) \
    X(void, glViewport, (int32_t a, int32_t b, int32_t c, int32_t d), (a, b, c, d)) \
    X(void, glScissor, (int32_t a, int32_t b, int32_t c, int32_t d), (a, b, c, d)) \
    X(void, glClearColor, (float a, float b, float c, float d), (a, b, c, d)) \
    X(void, glClear, (uint32_t a), (a)) \
    X(void, glBlendFunc, (uint32_t a, uint32_t b), (a, b)) \
    X(void, glCullFace, (uint32_t a), (a)) \
    X(void, glDepthFunc, (uint32_t a), (a)) \
    X(void, glDepthMask, (uint8_t a), (a)) \
    X(void, glColorMask, (uint8_t a, uint8_t b, uint8_t c, uint8_t d), (a, b, c, d)) \
    X(void, glStencilFunc, (uint32_t a, int32_t b, uint32_t c), (a, b, c)) \
    X(void, glStencilOp, (uint32_t a, uint32_t b, uint32_t c), (a, b, c)) \
    X(void, glStencilOpSeparate, (uint32_t a, uint32_t b, uint32_t c, uint32_t d), (a, b, c, d))
