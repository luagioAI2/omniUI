package dev.omniui.android

import android.os.Handler
import android.os.Looper
import dev.omniui.quickjs.JsError
import dev.omniui.quickjs.QuickJs
import dev.omniui.render.Frame
import dev.omniui.render.FrameParser
import dev.omniui.render.TokenTable
import org.json.JSONObject

/**
 * Owns the JS runtime and translates between it and the view layer.
 *
 * Everything runs on the main thread. QuickJS calls are synchronous and a frame
 * takes single-digit milliseconds, so moving evaluation off the UI thread would
 * add thread-safety problems in exchange for latency we cannot measure. If a page
 * ever does something genuinely slow, the answer is to keep it out of `render`,
 * not to hand the runtime to another thread.
 */
class OmniHost(
  private val runtime: QuickJs,
  private val listener: Listener,
) {
  interface Listener {
    /** A new frame is ready. Called on the main thread. */
    fun onFrame(frame: Frame, tokens: TokenTable)

    /** The token table arrived (once, at boot). */
    fun onTokens(tokens: TokenTable)

    /** A one-shot side effect the platform should perform. */
    fun onEffect(effect: JSONObject)

    /** Diagnostics from either side. */
    fun onLog(level: String, message: String)
  }

  private val main = Handler(Looper.getMainLooper())

  private var tokens = TokenTable.EMPTY

  /** False until the first frame lands, so the shell can show a splash. */
  var ready: Boolean = false
    private set

  /** Boot the runtime: wire channels, evaluate the bundle, let JS commit frame one. */
  fun start(bundleJs: String, filename: String = "app.js") {
    runtime.on("tokens") { payload ->
      val parsed = TokenTable.fromJson(payload)
      tokens = parsed
      main.post { listener.onTokens(parsed) }
    }
    runtime.on("commit") { payload ->
      val frame = try {
        FrameParser.parseCommit(payload)
      } catch (error: FrameParser.MalformedFrame) {
        listener.onLog("error", "malformed frame: ${error.message}")
        return@on
      }
      main.post {
        ready = true
        listener.onFrame(frame, tokens)
      }
    }
    runtime.on("effect") { payload ->
      val effect = try {
        JSONObject(payload)
      } catch (error: Exception) {
        listener.onLog("error", "malformed effect: ${error.message}")
        return@on
      }
      main.post { listener.onEffect(effect) }
    }
    runtime.on("log") { payload ->
      val split = payload.indexOf('|')
      val level = if (split > 0) payload.substring(0, split) else "info"
      val message = if (split > 0) payload.substring(split + 1) else payload
      listener.onLog(level, message)
    }

    runtime.bind()
    try {
      runtime.eval(bundleJs, filename)
    } catch (error: JsError) {
      listener.onLog("error", error.message ?: "bundle failed")
      throw error
    }

    // A silent startup is the classic failure: JS booted, committed nothing.
    if (!ready) listener.onLog("warn", "bundle evaluated but committed no frame")
  }

  /** Push a tap (or any action id) into the page. */
  fun dispatchAction(id: String) {
    send("""{"kind":"action","id":${quote(id)}}""")
  }

  /** A text field changed. */
  fun dispatchChange(id: String, value: String) {
    send("""{"kind":"change","id":${quote(id)},"value":${quote(value)}}""")
  }

  /** A toggle flipped. */
  fun dispatchToggle(id: String, on: Boolean) {
    send("""{"kind":"toggle","id":${quote(id)},"on":$on}""")
  }

  /** The platform back gesture. Returns false when the page stack is at its root. */
  fun dispatchBack() {
    send("""{"kind":"back"}""")
  }

  /** Report the visible window of a virtualised list. */
  fun dispatchRange(id: String, first: Int, last: Int, count: Int) {
    send("""{"kind":"range","id":${quote(id)},"range":{"first":$first,"last":$last},"count":$count}""")
  }

  fun setViewport(width: Int, height: Int) {
    call("setViewport", "[$width,$height]")
  }

  fun setScheme(dark: Boolean) {
    call("setScheme", quote(if (dark) "dark" else "light"))
  }

  private fun send(eventJson: String) {
    call("dispatch", eventJson)
  }

  /** `__omniHost[name](arg)` — the object `examples/mall/src/android.ts` installs. */
  private fun call(name: String, arg: String) {
    val result = try {
      runtime.call("__omniHost.$name", arg)
    } catch (error: JsError) {
      listener.onLog("error", "host call $name failed: ${error.message}")
      return
    }
    if (result == null) {
      listener.onLog("warn", "host call $name returned nothing (is __omniHost installed?)")
    }
  }

  private fun quote(value: String): String {
    val out = StringBuilder(value.length + 2)
    out.append('"')
    for (ch in value) {
      when (ch) {
        '"' -> out.append("\\\"")
        '\\' -> out.append("\\\\")
        '\n' -> out.append("\\n")
        '\r' -> out.append("\\r")
        '\t' -> out.append("\\t")
        else -> if (ch < ' ') out.append("\\u%04x".format(ch.code)) else out.append(ch)
      }
    }
    out.append('"')
    return out.toString()
  }
}
