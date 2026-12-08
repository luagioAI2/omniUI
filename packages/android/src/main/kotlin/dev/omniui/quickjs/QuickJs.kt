package dev.omniui.quickjs

/**
 * One live QuickJS runtime with a standard context already entered.
 *
 * Every call crosses JNI as a string. That is a deliberate constraint: the
 * payload on this boundary is a JSON frame, both sides already agree on that
 * format, and marshalling object graphs through JNI is where bridges of this kind
 * usually rot.
 *
 * The native library loads lazily, so the pure-Kotlin half (token parsing, frame
 * parsing, layout math) stays testable on a JVM with no `.so` present.
 */
class QuickJs private constructor(private var handle: Long) : AutoCloseable {

  companion object {
    /** Name of the packaged JNI library. Override before first use if renamed. */
    @Volatile
    var libraryName: String = "omni_quickjs"

    @Volatile
    private var loaded = false

    private fun ensureLoaded() {
      if (loaded) return
      synchronized(this) {
        if (loaded) return
        System.loadLibrary(libraryName)
        loaded = true
      }
    }

    fun create(memoryLimitBytes: Long = 32L * 1024 * 1024, stackSizeBytes: Long = 1L * 1024 * 1024): QuickJs {
      ensureLoaded()
      val handle = nativeCreate(memoryLimitBytes, stackSizeBytes)
      check(handle != 0L) { "QuickJS runtime could not be created" }
      return QuickJs(handle)
    }

    // --- the generic entry points; nothing app-specific crosses here ---

    @JvmStatic private external fun nativeCreate(memoryLimit: Long, stackSize: Long): Long
    @JvmStatic private external fun nativeFree(handle: Long)

    /** Evaluates at global scope so top-level declarations stay reachable. */
    @JvmStatic external fun nativeEval(handle: Long, source: String, filename: String): String

    /**
     * Calls `globalThis[name](arg)`.
     *
     * Returns a string that begins with `!` when the call threw, and `undefined`
     * when the function is missing. Both are distinguishable from a real result
     * without a second round trip.
     */
    @JvmStatic external fun nativeCall(handle: Long, name: String, arg: String): String

    /** Registers a Java-side receiver object so JS can call back into it. */
    @JvmStatic external fun nativeSetReceiver(handle: Long, receiver: Any)
  }

  private var closed = false

  /** Receives callbacks from JS. Kept as a field so the JNI global ref stays alive. */
  internal val receiver = Receiver(this)

  /** Handlers JS can reach through `__omniNative.<name>(payload)`. */
  private val handlers = LinkedHashMap<String, (String) -> Unit>()

  val isOpen: Boolean get() = !closed && handle != 0L

  fun eval(source: String, filename: String = "omni.js"): String {
    check(isOpen) { "QuickJS runtime is closed" }
    return nativeEval(handle, source, filename)
  }

  /**
   * Calls a global function with one string argument.
   *
   * `null` means the function is absent or returned undefined — the two cases a
   * caller almost always handles identically. A thrown JS exception surfaces as
   * [JsError] instead, because that is a bug and should not be swallowed.
   */
  fun call(name: String, arg: String = ""): String? {
    check(isOpen) { "QuickJS runtime is closed" }
    val result = nativeCall(handle, name, arg)
    return when {
      result == "undefined" -> null
      result.startsWith("!") -> throw JsError(name, result.substring(1))
      else -> result
    }
  }

  /**
   * Routes `__omniNative.<name>(payload)` calls from JS to [handler].
   *
   * One receiver serves every channel; JS names the channel it wants, so adding
   * one never means touching the JNI surface.
   */
  fun on(name: String, handler: (String) -> Unit) {
    handlers[name] = handler
  }

  /** Binds the native receiver and installs `__omniNative`. Call before the bundle. */
  fun bind(): QuickJs {
    check(isOpen) { "QuickJS runtime is closed" }
    nativeSetReceiver(handle, receiver)
    eval(BRIDGE_PRELUDE, "omni-bridge.js")
    return this
  }

  /** Invoked from native code; returns a string so JS gets a value back. */
  @Suppress("unused")
  internal fun dispatch(name: String, payload: String): String {
    val handler = handlers[name] ?: return ""
    return try {
      handler(payload)
      ""
    } catch (error: Throwable) {
      "!${error.message ?: error.javaClass.simpleName}"
    }
  }

  internal class Receiver(private val owned: QuickJs) {
    @Suppress("unused")
    fun dispatch(name: String, payload: String): String = owned.dispatch(name, payload)
  }

  override fun close() {
    if (closed) return
    closed = true
    if (handle != 0L) {
      nativeFree(handle)
      handle = 0L
    }
  }
}

/**
 * Builds `__omniNative` from whatever handlers the host registered, so JS sees a
 * fixed shape regardless of which channels exist.
 *
 * `__omniNativeCall` is bound to the receiver by the native layer. If the host
 * forgot to register a channel the call throws, which is what we want: a silently
 * dropped commit is far harder to debug than a boot-time error.
 */
private val BRIDGE_PRELUDE = """
  (function(){
    // __omniNativeDispatch is installed by the native layer when the receiver is
    // bound. Absent means the host wired things up wrong, so fail loudly at the
    // first commit rather than dropping frames on the floor.
    var dispatch = function(name, payload){
      if (typeof __omniNativeDispatch !== 'function') {
        throw new Error('no native receiver installed for: ' + name);
      }
      return __omniNativeDispatch(name, payload);
    };
    globalThis.__omniNative = {
      commit:   function(json){ return dispatch('commit', json); },
      effect:   function(json){ return dispatch('effect', json); },
      tokens:   function(json){ return dispatch('tokens', json); },
      log:      function(level, message){ return dispatch('log', String(level) + '|' + String(message)); }
    };
  })();
""".trimIndent()

/** A JavaScript exception that crossed the bridge. */
class JsError(val function: String, message: String) : RuntimeException("js: $function: $message")
