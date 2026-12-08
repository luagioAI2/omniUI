package dev.omniui.render

/**
 * The shared icon set, generated from `packages/web/src/icons.ts`.
 *
 * Paths are 24x24 stroke outlines. Both renderers parse the same strings, so an
 * icon added once appears on every platform with no build step and no sprite
 * sheet. Colour and stroke width come from the token table, never from here.
 *
 * Regenerate with: node scripts/emit-icons.mjs
 */
object IconSet {
  /** 41 icons. */
  val paths: Map<String, List<String>> = mapOf(
    "back" to listOf(
      "M15 5L8 12l7 7",
    ),
    "forward" to listOf(
      "M9 5l7 7-7 7",
    ),
    "chevron" to listOf(
      "M9 5l7 7-7 7",
    ),
    "chevronDown" to listOf(
      "M5 9l7 7 7-7",
    ),
    "close" to listOf(
      "M6 6l12 12",
      "M18 6L6 18",
    ),
    "check" to listOf(
      "M4 12.5l5 5L20 6.5",
    ),
    "checkCircle" to listOf(
      "M21 11.1V12a9 9 0 1 1-5.3-8.2",
      "M21 5l-9 9-3-3",
    ),
    "plus" to listOf(
      "M12 5v14",
      "M5 12h14",
    ),
    "minus" to listOf(
      "M5 12h14",
    ),
    "search" to listOf(
      "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z",
      "M21 21l-4.3-4.3",
    ),
    "settings" to listOf(
      "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z",
      "M12 3v2.5",
      "M12 18.5V21",
      "M3 12h2.5",
      "M18.5 12H21",
      "M5.6 5.6l1.8 1.8",
      "M16.6 16.6l1.8 1.8",
      "M18.4 5.6l-1.8 1.8",
      "M7.4 16.6l-1.8 1.8",
    ),
    "home" to listOf(
      "M4 11l8-7 8 7v8.5a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19.5z",
    ),
    "sparkles" to listOf(
      "M12 4l1.9 4.6L18.5 10l-4.6 1.9L12 16.5l-1.9-4.6L5.5 10l4.6-1.4z",
      "M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z",
    ),
    "image" to listOf(
      "M4 5.5h16v13H4z",
      "M8.5 11a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z",
      "M4 15.5l4.5-4 4 3.5 3-2.5 4.5 4",
    ),
    "user" to listOf(
      "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
      "M4.5 20.5c.9-3.6 3.9-5.5 7.5-5.5s6.6 1.9 7.5 5.5",
    ),
    "heart" to listOf(
      "M12 20s-7-4.4-7-9.2A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7 2.8C19 15.6 12 20 12 20z",
    ),
    "cart" to listOf(
      "M3 5h2.2l2.2 9.5h9.4L19 7.5H6.4",
      "M9.5 19a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z",
      "M17 19a1.3 1.3 0 1 0 0-2.6 1.3 1.3 0 0 0 0 2.6z",
    ),
    "star" to listOf(
      "M12 4.5l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4L4.2 10.2l5.4-.8z",
    ),
    "bell" to listOf(
      "M18 15.5V11a6 6 0 1 0-12 0v4.5L4.5 18h15z",
      "M10 20.5a2.2 2.2 0 0 0 4 0",
    ),
    "sun" to listOf(
      "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9z",
      "M12 2.5V5",
      "M12 19v2.5",
      "M2.5 12H5",
      "M19 12h2.5",
      "M5.2 5.2l1.8 1.8",
      "M17 17l1.8 1.8",
      "M18.8 5.2L17 7",
      "M7 17l-1.8 1.8",
    ),
    "moon" to listOf(
      "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
    ),
    "refresh" to listOf(
      "M20 12a8 8 0 1 1-2.6-5.9",
      "M20 4.5V10h-5.5",
    ),
    "arrowUp" to listOf(
      "M12 19.5V5",
      "M6 11l6-6 6 6",
    ),
    "share" to listOf(
      "M12 15V4",
      "M8 8l4-4 4 4",
      "M5 13v6.5h14V13",
    ),
    "copy" to listOf(
      "M9 9h10v11H9z",
      "M5 15V4h10",
    ),
    "trash" to listOf(
      "M4 7h16",
      "M9 7V4.5h6V7",
      "M6.5 7l1 13h9l1-13",
      "M10.5 11v5.5",
      "M13.5 11v5.5",
    ),
    "lock" to listOf(
      "M6 11h12v9H6z",
      "M8.5 11V8a3.5 3.5 0 0 1 7 0v3",
    ),
    "mail" to listOf(
      "M3.5 6h17v12h-17z",
      "M3.5 7l8.5 6 8.5-6",
    ),
    "phone" to listOf(
      "M7 3.5h3l1.5 4-2 1.5a10 10 0 0 0 5.5 5.5l1.5-2 4 1.5v3A2.5 2.5 0 0 1 18 19 15 15 0 0 1 5 6a2.5 2.5 0 0 1 2-2.5z",
    ),
    "eye" to listOf(
      "M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12z",
      "M12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
    ),
    "eyeOff" to listOf(
      "M4 4l16 16",
      "M9.5 5.2A9.7 9.7 0 0 1 12 5c6 0 9.5 7 9.5 7a17 17 0 0 1-3.2 4",
      "M6.3 7.3A17 17 0 0 0 2.5 12S6 19 12 19a9.4 9.4 0 0 0 3.4-.6",
    ),
    "grid" to listOf(
      "M4 4h7v7H4z",
      "M13 4h7v7h-7z",
      "M4 13h7v7H4z",
      "M13 13h7v7h-7z",
    ),
    "list" to listOf(
      "M4 7h16",
      "M4 12h16",
      "M4 17h16",
    ),
    "wand" to listOf(
      "M5 19L16 8",
      "M14 4l1 2.5L17.5 8 15 9l-1 2.5L13 9l-2.5-1L13 6.5z",
      "M19 13l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
    ),
    "folder" to listOf(
      "M3.5 6.5h6l2 2.5h9v9h-17z",
    ),
    "file" to listOf(
      "M6.5 3.5h7l4.5 4.5v12.5h-11.5z",
      "M13.5 3.5V8H18",
    ),
    "terminal" to listOf(
      "M4 5h16v14H4z",
      "M8 10l2.5 2.5L8 15",
      "M13 15h3.5",
    ),
    "cloud" to listOf(
      "M7.5 18.5a4 4 0 0 1-.4-8 5.5 5.5 0 0 1 10.6-1 3.8 3.8 0 0 1 .3 9z",
    ),
    "info" to listOf(
      "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
      "M12 11v5.5",
      "M12 7.6v.6",
    ),
    "warning" to listOf(
      "M12 4l9 16H3z",
      "M12 10v4.5",
      "M12 17.4v.6",
    ),
    "logout" to listOf(
      "M15 8V5.5H4.5v13H15V16",
      "M11 12h9",
      "M17 9l3 3-3 3",
    ),
  )
}
