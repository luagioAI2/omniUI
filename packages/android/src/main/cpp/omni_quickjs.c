/*
 * JNI bridge between Kotlin and QuickJS.
 *
 * Four entry points, all string-in/string-out:
 *
 *   nativeCreate(memoryLimit, stackSize) -> handle
 *   nativeFree(handle)
 *   nativeEval(handle, source, filename) -> string
 *   nativeCall(handle, name, arg)        -> string   ("!msg" on throw)
 *   nativeSetReceiver(handle, jobject)               (binds __omniNativeDispatch)
 *
 * There is no app-specific code here on purpose. The frame protocol lives in
 * JavaScript and the rendering lives in Kotlin; this file only knows how to move
 * strings across the boundary, which is the part that must never change.
 *
 * Threading: every call must come from the thread that created the runtime.
 * The Kotlin side guarantees this by doing all work on the main thread.
 */

#include <jni.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

#include "quickjs.h"

#define LOG_TAG "OmniQuickJs"
/*
 * `android/log.h` only exists in the NDK. Falling back to stderr keeps this file
 * compilable on a development machine, which is how the JNI layer gets its
 * syntax checked before anyone runs a device build.
 */
#if defined(__ANDROID__)
#include <android/log.h>
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)
#else
#include <stdio.h>
#define LOGI(...) do { fprintf(stderr, "I/%s: ", LOG_TAG); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); } while (0)
#define LOGE(...) do { fprintf(stderr, "E/%s: ", LOG_TAG); fprintf(stderr, __VA_ARGS__); fputc('\n', stderr); } while (0)
#endif

/*
 * Some toolchains hide symbols by default (`-fvisibility=hidden`), and MinGW
 * does not expand JNIEXPORT to visibility("default") the way the NDK does. This
 * project builds with hidden visibility to avoid colliding with other QuickJS
 * copies in the same app, so the entry points are marked explicitly here — the
 * alternative is a JVM "method not found" at runtime that looks like a JNI typo.
 */
#if defined(__GNUC__)
#define OMNI_EXPORT __attribute__((visibility("default")))
#else
#define OMNI_EXPORT
#endif

#define OMNI_MAX_FILENAMES 32

typedef struct {
  JSRuntime *rt;
  JSContext *ctx;
  JavaVM *vm;
  jobject receiver;         /* global ref to the Kotlin receiver object */
  jmethodID dispatch_mid;   /* Receiver.dispatch(String, String) -> String */
  /*
   * Filenames passed to JS_Eval must outlive the call: compiled code keeps the
   * pointer for stack traces. They are owned by the runtime and freed with it.
   * A ring is enough — an app evaluates a handful of scripts, and the oldest
   * entry being reused only costs a slightly stale trace label.
   */
  char *filenames[OMNI_MAX_FILENAMES];
  int filename_count;
} OmniRuntime;

/* Forward declaration: the dispatch shim is installed as a global JS function. */
static JSValue js_dispatch(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv);

/* Reads a JSValue into a malloc'd UTF-8 string the caller must free. */
static char *value_to_cstring(JSContext *ctx, JSValueConst value) {
  size_t len = 0;
  const char *text = JS_ToCStringLen(ctx, &len, value);
  if (text == NULL) {
    /*
     * strdup rather than malloc(8) + strcpy: "undefined" is nine characters plus
     * a NUL, so the hand-sized buffer was two bytes short. A host build with glibc
     * survived it because malloc rounds up; Android's FORTIFY does not, and the
     * app died with "prevented 10-byte write into 8-byte buffer" the first time it
     * ran on a device. Let the compiler count.
     */
    return strdup("undefined");
  }
  char *out = (char *) malloc(len + 1);
  if (out) {
    memcpy(out, text, len);
    out[len] = '\0';
  }
  JS_FreeCString(ctx, text);
  return out;
}

/* Consumes the exception and returns it as a "!message" string. */
static char *exception_to_cstring(JSContext *ctx) {
  JSValue exception = JS_GetException(ctx);
  char *message = value_to_cstring(ctx, exception);
  JS_FreeValue(ctx, exception);

  size_t len = strlen(message ? message : "error");
  char *out = (char *) malloc(len + 2);
  if (out) {
    out[0] = '!';
    memcpy(out + 1, message ? message : "error", len);
    out[len + 1] = '\0';
  }
  free(message);
  return out;
}

/*
 * Called from JS as __omniNativeDispatch(name, payload).
 *
 * Enters the JVM on whatever thread QuickJS is running (the main thread, by
 * contract), calls Receiver.dispatch and returns its string to JS so an effect
 * can observe a synchronous answer if it needs one.
 */
static JSValue js_dispatch(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  OmniRuntime *omni = (OmniRuntime *) JS_GetContextOpaque(ctx);
  if (omni == NULL || omni->receiver == NULL) {
    return JS_ThrowInternalError(ctx, "no native receiver installed");
  }

  char *name = argc > 0 ? value_to_cstring(ctx, argv[0]) : NULL;
  char *payload = argc > 1 ? value_to_cstring(ctx, argv[1]) : NULL;

  JNIEnv *env = NULL;
  jint status = (*omni->vm)->GetEnv(omni->vm, (void **) &env, JNI_VERSION_1_6);
  if (status == JNI_EDETACHED) {
    // The cast is required: JNI takes `void **`, and a typed pointer to a typed
    // pointer is a conversion error in C (it is accepted in C++).
    if ((*omni->vm)->AttachCurrentThread(omni->vm, (void **) &env, NULL) != JNI_OK) {
      free(name);
      free(payload);
      return JS_ThrowInternalError(ctx, "cannot attach thread to JVM");
    }
  } else if (status != JNI_OK) {
    free(name);
    free(payload);
    return JS_ThrowInternalError(ctx, "cannot reach JVM");
  }

  jstring jname = NULL;
  jstring jpayload = NULL;
  jstring result = NULL;

  /*
   * Check for a pending exception after every JNI call that can raise one.
   * Without this the JVM is left holding a live exception while we keep calling
   * in, which is undefined behaviour and — observed here — eventually a hard
   * crash instead of a Kotlin stack trace.
   */
  jname = (*env)->NewStringUTF(env, name ? name : "");
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionClear(env);
    jname = NULL;
  }
  jpayload = (*env)->NewStringUTF(env, payload ? payload : "");
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionClear(env);
    jpayload = NULL;
  }

  if (jname != NULL && jpayload != NULL) {
    result = (jstring) (*env)->CallObjectMethod(
        env, omni->receiver, omni->dispatch_mid, jname, jpayload);
    if ((*env)->ExceptionCheck(env)) {
      (*env)->ExceptionDescribe(env);
      (*env)->ExceptionClear(env);
      result = NULL;
    }
  }

  JSValue out = JS_UNDEFINED;
  if (result != NULL) {
    const char *utf = (*env)->GetStringUTFChars(env, result, NULL);
    if (utf != NULL) {
      if (utf[0] == '!') {
        out = JS_ThrowInternalError(ctx, "%s", utf + 1);
      } else {
        /*
         * An empty string is a real answer, not undefined. The first version only
         * built a JS string for non-empty values, so Java's "" arrived in JS as
         * undefined — the receiver's "no return value" and "returned ''" became
         * indistinguishable, and the shell logged a successful call as a failure.
         */
        out = JS_NewString(ctx, utf);
      }
      (*env)->ReleaseStringUTFChars(env, result, utf);
    }
    (*env)->DeleteLocalRef(env, result);
  }

  if (jname) (*env)->DeleteLocalRef(env, jname);
  if (jpayload) (*env)->DeleteLocalRef(env, jpayload);
  if ((*env)->ExceptionCheck(env)) {
    (*env)->ExceptionDescribe(env);
    (*env)->ExceptionClear(env);
    out = JS_ThrowInternalError(ctx, "java receiver threw");
  }

  free(name);
  free(payload);
  return out;
}

OMNI_EXPORT JNIEXPORT jlong JNICALL
Java_dev_omniui_quickjs_QuickJs_nativeCreate(JNIEnv *env, jclass clazz, jlong memory_limit,
                                             jlong stack_size) {
  OmniRuntime *omni = (OmniRuntime *) calloc(1, sizeof(OmniRuntime));
  if (omni == NULL) return 0;

  (*env)->GetJavaVM(env, &omni->vm);
  omni->rt = JS_NewRuntime();
  if (omni->rt == NULL) {
    free(omni);
    return 0;
  }
  if (memory_limit > 0) {
    JS_SetMemoryLimit(omni->rt, (size_t) memory_limit);
  }
  if (stack_size > 0) {
    JS_SetMaxStackSize(omni->rt, (size_t) stack_size);
  }

  omni->ctx = JS_NewContext(omni->rt);
  if (omni->ctx == NULL) {
    JS_FreeRuntime(omni->rt);
    free(omni);
    return 0;
  }
  JS_SetContextOpaque(omni->ctx, omni);

  /*
   * The bridge prelude in Kotlin calls __omniNativeDispatch; installing it here
   * means the prelude stays pure JS and the JNI surface stays at four methods.
   */
  JSValue global = JS_GetGlobalObject(omni->ctx);
  JS_SetPropertyStr(omni->ctx, global, "__omniNativeDispatch",
                    JS_NewCFunction(omni->ctx, js_dispatch, "__omniNativeDispatch", 2));
  JS_FreeValue(omni->ctx, global);

  /* %ld with `long`: MinGW's printf rejects %lld, and jlong is `long long` there
   * only nominally. Casting narrows it for the log line, which is all this is. */
  LOGI("runtime created (limit=%ld, stack=%ld)", (long) memory_limit, (long) stack_size);
  return (jlong) (intptr_t) omni;
}

OMNI_EXPORT JNIEXPORT void JNICALL
Java_dev_omniui_quickjs_QuickJs_nativeFree(JNIEnv *env, jclass clazz, jlong handle) {
  OmniRuntime *omni = (OmniRuntime *) (intptr_t) handle;
  if (omni == NULL) return;
  if (omni->receiver != NULL) {
    (*env)->DeleteGlobalRef(env, omni->receiver);
    omni->receiver = NULL;
  }
  if (omni->ctx != NULL) JS_FreeContext(omni->ctx);
  if (omni->rt != NULL) JS_FreeRuntime(omni->rt);
  // Only after the runtime is gone: compiled code still points into these.
  for (int i = 0; i < OMNI_MAX_FILENAMES; i++) {
    free(omni->filenames[i]);
    omni->filenames[i] = NULL;
  }
  free(omni);
}

OMNI_EXPORT JNIEXPORT jstring JNICALL
Java_dev_omniui_quickjs_QuickJs_nativeEval(JNIEnv *env, jclass clazz, jlong handle,
                                           jstring source, jstring filename) {
  OmniRuntime *omni = (OmniRuntime *) (intptr_t) handle;
  if (omni == NULL) return (*env)->NewStringUTF(env, "!runtime is closed");

  const char *code = (*env)->GetStringUTFChars(env, source, NULL);
  if (code == NULL) {
    if ((*env)->ExceptionCheck(env)) (*env)->ExceptionClear(env);
    return (*env)->NewStringUTF(env, "!source unavailable");
  }

  /*
   * JS_NewContext keeps the filename pointer for as long as compiled code
   * references it (it shows up in stack traces and error locations). Handing it
   * a pointer into the JNI string buffer and then releasing that buffer leaves
   * QuickJS reading freed memory — which showed up here as an intermittent
   * access violation inside JS_RunGC, not as a clean error. Copy it into the
   * runtime's own allocation and free it in nativeFree.
   */
  char *name = NULL;
  if (filename != NULL) {
    const char *jname = (*env)->GetStringUTFChars(env, filename, NULL);
    if (jname != NULL) {
      name = strdup(jname);
      (*env)->ReleaseStringUTFChars(env, filename, jname);
    }
  }
  if (name == NULL) name = strdup("omni.js");

  JSValue result = JS_Eval(omni->ctx, code, strlen(code), name, JS_EVAL_TYPE_GLOBAL);

  char *out;
  if (JS_IsException(result)) {
    out = exception_to_cstring(omni->ctx);
    LOGE("eval failed in %s", name ? name : "?");
  } else {
    out = value_to_cstring(omni->ctx, result);
    /*
     * The compiled script references `name`, so ownership moves to the runtime.
     * The ring evicts the oldest entry once it wraps.
     */
    if (name != NULL) {
      int slot = omni->filename_count % OMNI_MAX_FILENAMES;
      free(omni->filenames[slot]);
      omni->filenames[slot] = name;
      omni->filename_count++;
      name = NULL;
    }
  }
  JS_FreeValue(omni->ctx, result);
  free(name);

  (*env)->ReleaseStringUTFChars(env, source, code);

  /* JS_SetMaxStackSize means deep recursion returns instead of crashing, so the
   * runtime stays usable and the exception reaches Kotlin. */
  JS_RunGC(omni->rt);

  jstring ret = (*env)->NewStringUTF(env, out ? out : "");
  free(out);
  return ret;
}

OMNI_EXPORT JNIEXPORT jstring JNICALL
Java_dev_omniui_quickjs_QuickJs_nativeCall(JNIEnv *env, jclass clazz, jlong handle,
                                           jstring name, jstring arg) {
  OmniRuntime *omni = (OmniRuntime *) (intptr_t) handle;
  if (omni == NULL) return (*env)->NewStringUTF(env, "!runtime is closed");

  const char *fn_name = (*env)->GetStringUTFChars(env, name, NULL);
  const char *arg_text = arg ? (*env)->GetStringUTFChars(env, arg, NULL) : NULL;

  /*
   * Kotlin passes a dotted path (__omniHost.dispatch) because the host object is
   * one level down. Walk it here rather than growing the JNI surface by a method
   * for every level. `holder` owns the root reference; `target` is resolved
   * separately so there is never any ambiguity about which handle to free.
   */
  JSValue holder = JS_GetGlobalObject(omni->ctx);
  JSValue target = JS_DupValue(omni->ctx, holder);

  char *copy = strdup(fn_name ? fn_name : "");
  char *segment = copy;
  if (copy != NULL) {
    char *dot;
    while ((dot = strchr(segment, '.')) != NULL) {
      *dot = '\0';
      JSValue next = JS_GetPropertyStr(omni->ctx, target, segment);
      JS_FreeValue(omni->ctx, target);
      target = next;
      segment = dot + 1;
    }
    JSValue resolved = JS_GetPropertyStr(omni->ctx, target, segment);
    JS_FreeValue(omni->ctx, target);
    target = resolved;
    free(copy);
  }

  char *out;
  if (!JS_IsFunction(omni->ctx, target)) {
    /*
     * Report what the lookup actually found. "missing" of a function that a JS
     * probe can see is a bridge bug, so say which it was instead of returning a
     * bare "undefined" and leaving the caller to guess.
     */
    LOGE("not a function: %s (tag=%d)", fn_name ? fn_name : "?", JS_VALUE_GET_TAG(target));
    out = strdup("undefined");
  } else {
    JSValue args[1];
    int argc = 0;
    if (arg_text != NULL && arg_text[0] != '\0') {
      args[0] = JS_NewString(omni->ctx, arg_text);
      argc = 1;
    }
    JSValue result = JS_Call(omni->ctx, target, holder, argc, args);
    if (argc == 1) JS_FreeValue(omni->ctx, args[0]);
    if (JS_IsException(result)) {
      out = exception_to_cstring(omni->ctx);
    } else {
      out = value_to_cstring(omni->ctx, result);
    }
    JS_FreeValue(omni->ctx, result);
  }

  JS_FreeValue(omni->ctx, target);
  JS_FreeValue(omni->ctx, holder);

  if (fn_name) (*env)->ReleaseStringUTFChars(env, name, fn_name);
  if (arg_text) (*env)->ReleaseStringUTFChars(env, arg, arg_text);

  jstring ret = (*env)->NewStringUTF(env, out ? out : "undefined");
  free(out);
  return ret;
}

OMNI_EXPORT JNIEXPORT void JNICALL
Java_dev_omniui_quickjs_QuickJs_nativeSetReceiver(JNIEnv *env, jclass clazz, jlong handle,
                                                  jobject receiver) {
  OmniRuntime *omni = (OmniRuntime *) (intptr_t) handle;
  if (omni == NULL || receiver == NULL) return;

  if (omni->receiver != NULL) {
    (*env)->DeleteGlobalRef(env, omni->receiver);
    omni->receiver = NULL;
  }
  omni->receiver = (*env)->NewGlobalRef(env, receiver);

  jclass cls = (*env)->GetObjectClass(env, receiver);
  omni->dispatch_mid = (*env)->GetMethodID(env, cls, "dispatch",
                                           "(Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;");
  if (omni->dispatch_mid == NULL) {
    LOGE("receiver has no dispatch(String,String) method");
    (*env)->ExceptionClear(env);
  }
  (*env)->DeleteLocalRef(env, cls);
}
