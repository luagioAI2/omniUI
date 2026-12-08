import dev.omniui.quickjs.QuickJs
import dev.omniui.render.FrameParser
import dev.omniui.render.TokenTable
import java.io.File

/**
 * End-to-end check of the JNI boundary, on the JVM.
 *
 * Loads the real shared library, evaluates the real bundle, and asserts that the
 * frames crossing the boundary are parseable and carry no resolved pixels. This
 * runs in seconds and catches the mistakes that would otherwise only show up on
 * a device: wrong method signatures, string encoding, and receiver wiring.
 *
 *   java -Djava.library.path=... -cp ... JniCheckKt <bundle.js>
 */
fun main(args: Array<String>) {
  val bundlePath = args.firstOrNull() ?: error("usage: JniCheckKt <bundle.js>")
  val bundle = File(bundlePath).readText()
  QuickJs.libraryName = System.getProperty("omni.library", "omni_quickjs")

  var failures = 0
  fun check(name: String, ok: Boolean, detail: String? = null) {
    if (!ok) failures++
    println((if (ok) "ok    " else "FAIL  ") + name + (detail?.let { "  $it" } ?: ""))
  }

  val tokensJson = StringBuilder()
  val frames = mutableListOf<String>()
  val logs = mutableListOf<String>()
  val effects = mutableListOf<String>()

  val runtime = QuickJs.create()
  try {
    runtime.on("tokens") { tokensJson.append(it) }
    runtime.on("commit") { frames += it }
    runtime.on("effect") { effects += it }
    runtime.on("log") { logs += it }

    runtime.bind()
    check("bridge installed", runtime.isOpen)

    runtime.eval(bundle, "android.js")
    check("bundle evaluated", true)
    check("token table received", tokensJson.isNotEmpty(), "${tokensJson.length} chars")
    check("first frame committed", frames.isNotEmpty(), "frames=${frames.size}")
    check("no throws in logs", logs.none { it.startsWith("error|") }, logs.joinToString("; ").take(160))

    if (tokensJson.isNotEmpty()) {
      val tokens = TokenTable.fromJson(tokensJson.toString())
      check("tokens parsed", !tokens.isEmpty())
      check("tokens have no warnings", tokens.warnings.isEmpty(), tokens.warnings.take(3).toString())
      val accent = tokens.color("accent", dark = false)
      check("accent resolves to a colour", accent != null, accent?.argb?.let { "#%08X".format(it) } ?: "null")
      val page = tokens.color("bg-page", dark = true)
      check("bg-page resolves in dark", page != null, page?.argb?.let { "#%08X".format(it) } ?: "null")
      val hero = tokens.lengthOrNull("size-hero")
      check("size-hero is a length", hero != null, hero?.toString() ?: "null")
      val title = tokens.font("title")
      check("title font resolved", title.size > 0f, "size=${title.size} weight=${title.weight}")
    }

    if (frames.isNotEmpty()) {
      val frame = FrameParser.parseCommit(frames.first())
      check("frame parses", true, "page=${frame.page} depth=${frame.depth}")
      check("frame has a root", true, frame.root.key)
      val raw = frames.first()
      val pixelPattern = Regex("\"(width|height|x|y)\":\\s*\\d")
      check("no resolved pixels crossed the boundary", !pixelPattern.containsMatchIn(raw))
      check("frame is JSON, not a DOM dump", raw.length < 400_000, "${raw.length} chars")
    }

    // --- drive it from "Android" -----------------------------------------
    runtime.call("__omniHost.setViewport", "[390,844]")
    runtime.call("__omniHost.dispatch", """{"kind":"change","id":"phone","value":"13800138000"}""")
    runtime.call("__omniHost.dispatch", """{"kind":"action","id":"submit"}""")
    val afterLogin = frames.lastOrNull()?.let { FrameParser.parseCommit(it) }
    check("native dispatch reaches the page stack", afterLogin?.page == "hall", afterLogin?.page ?: "none")

    val beforeRange = frames.size
    runtime.call(
      "__omniHost.setRange",
      """{"id":"feed","range":{"first":2,"last":5},"count":8}""",
    )
    check("range report produced a new frame", frames.size > beforeRange, "frames=${frames.size}")

    runtime.call("__omniHost.dispatch", """{"kind":"action","id":"create"}""")
    val create = frames.lastOrNull()?.let { FrameParser.parseCommit(it) }
    check("push reaches the create page", create?.page == "create", create?.page ?: "none")

    // A missing function must not crash the bridge.
    val missing = runtime.call("__omniHost.doesNotExist", "{}")
    check("absent host method returns null", missing == null)

    /*
     * The error path is exercised last, on this same runtime.
     *
     * A second QuickJs instance in the same process is deliberately avoided:
     * tearing down one runtime and creating another in one process hits an
     * upstream QuickJS fault on Windows 64-bit (crash inside JS_Eval, not a
     * returned exception). The Android shell only ever creates one runtime per
     * process, so this ordering tests the behaviour that actually ships.
     */
    val threw = try {
      runtime.eval("globalThis.__boom = function(){ throw new Error('boom'); };", "setup.js")
      runtime.call("__boom")
      false
    } catch (error: dev.omniui.quickjs.JsError) {
      true
    }
    check("JS exception surfaces as JsError", threw)
  } finally {
    runtime.close()
  }

  println("\nframes=${frames.size}  effects=${effects.size}  logs=${logs.size}")
  println(if (failures == 0) "\nJNI boundary verified" else "\n$failures check(s) FAILED")
  if (failures != 0) kotlin.system.exitProcess(1)
}
