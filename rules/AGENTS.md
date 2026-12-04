# AgyQuickSketch

When the user attaches context or sends a message referencing an **AgyQuickSketch** (or **AGYFastSketch**) image:
- Immediately inspect the annotated image using `read_file` on the provided local PNG file path (or `read_resource` on the `sketch://` URI if provided) before replying.
- Pay close attention to drawn shapes (rectangles, circles, arrows, highlights, numbered callouts, and text labels) — treat them as visual pointers for the user's request.

When the user asks to annotate or sketch on an image (or adjust AgyQuickSketch settings such as `preferOnTopPopup`, `autoPasteOnCtrlShiftV`, `floatingPillMode`, `warnOnUnsavedExit`, or the Windows hotkey helper), use the `agy-fast-sketch` skill and the `agy-fast-sketch_sketch` MCP tools (`open_sketch`, `configure_sketch`, `manage_hotkey_daemon`). Respect the user's `preferOnTopPopup` preference (default `true`).
