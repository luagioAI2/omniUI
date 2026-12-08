package dev.omniui.render

import org.json.JSONArray
import org.json.JSONObject

/**
 * Produces Android-side snapshots for the cross-platform consistency check.
 *
 * Reads `{ tokens, frames }` on stdin and writes one snapshot per frame as a JSON
 * array on stdout, so `scripts/check-consistency.mjs` can diff them against the Web
 * snapshots without needing a device.
 *
 * Kept in `main` rather than `test` on purpose: it is also the fastest way to
 * answer "what does Android think this screen is" while debugging a visual
 * difference.
 */
fun main() {
  val input = generateSequence(::readLine).joinToString("\n")
  if (input.isBlank()) {
    System.err.println("expected {\"tokens\": \"…\", \"frames\": [\"…\"]} on stdin")
    kotlin.system.exitProcess(2)
  }

  val payload = JSONObject(input)
  val tokens = TokenTable.fromJson(payload.optString("tokens"))
  val frames = payload.optJSONArray("frames") ?: JSONArray()

  val out = JSONArray()
  for (index in 0 until frames.length()) {
    val raw = frames.optString(index)
    val frame = try {
      FrameParser.parseCommit(raw)
    } catch (error: FrameParser.MalformedFrame) {
      JSONObject()
        .put("error", error.message)
        .put("kind", "<unparsed>")
        .put("key", "?")
        .also { out.put(it) }
      continue
    }
    out.put(Snapshot.of(frame.root, tokens, dark = false))
  }

  print(out.toString())
}
