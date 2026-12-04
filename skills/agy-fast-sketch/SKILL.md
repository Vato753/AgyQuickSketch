---
name: agy-fast-sketch
description: >-
  AgyQuickSketch — fast image sketch & annotation workflow for Antigravity:
  floating Material icon button over Antigravity, single-instance popup window
  with multi-image filmstrip reel, Ctrl+Shift+V intercept on clipboard images,
  Ctrl+S quick save & paste, and side-pane annotation of chat or workspace
  images. Use when the user asks to annotate an image, toggle AgyQuickSketch
  settings (preferOnTopPopup, autoPasteOnCtrlShiftV, floatingPillMode,
  warnOnUnsavedExit), or start/stop the Windows hotkey tray helper.
---

# AgyQuickSketch Skill

AgyQuickSketch lets the user sketch rectangles, ellipses, arrows, lines,
freehand strokes, highlights, numbered callouts, and text labels on screenshots
or workspace images and paste them straight into Antigravity chat.

## Preferences & Settings

Settings live in `${PLUGIN_DATA}/settings.json` (on Windows:
`~/.gemini/antigravity/plugin_data/agy-fast-sketch/settings.json`) and can be
read or changed via the `configure_sketch` tool on `agy-fast-sketch_sketch`, the
UI toggle inside AgyQuickSketch, or the Windows tray menu:

- **`preferOnTopPopup`** (`boolean`, default **`true`**):
  When `true`, calling `open_sketch` opens a floating popup window centered over
  Antigravity (brought to the front on launch, then unpinned so other windows
  can cover it normally). Set to `false` to keep everything inside the side pane.
- **`autoPasteOnCtrlShiftV`** (`boolean`, default **`true`**):
  When `true`, pressing `Ctrl+S` inside a popup saves all annotated images in
  the reel, copies them to the clipboard, closes the popup, restores focus to
  Antigravity, and pastes them straight into chat.
- **`floatingPillMode`** (`"pinned" | "toast" | "off"`, default **`"pinned"`**):
  Controls the floating Material icon button over Antigravity's composer row
  (`"pinned"` = always visible while Antigravity is active, `"toast"` = shows 6s
  after copying/pasting an image, `"off"` = hidden). Right-click or drag the
  icon to reposition or configure.
- **`warnOnUnsavedExit`** (`boolean`, default **`true`**):
  When `true`, closing a window or clearing the canvas with unsaved edits prompts
  first (with a `"Never show again"` checkbox).

## Keyboard & Multi-Image Workflow (Windows Tray Helper)

- **Floating Icon Button**: Click to open AgyQuickSketch with any recently
  copied/pasted screenshots loaded into the bottom filmstrip reel. Clicking
  again while a window is open focuses it (replacing cleanly if unmodified, or
  prompting if unsaved edits exist).
- **`Ctrl+Shift+V`**: If the clipboard holds an image, intercepts the paste and
  opens the AgyQuickSketch popup with that image loaded. Plain text passes
  through untouched.
- **`Ctrl+Alt+S`**: Opens the AgyQuickSketch popup anytime.
- **`Ctrl+S` inside AgyQuickSketch**:
  - In **popup mode**: saves all images in the reel with edits and inserts them
    into Antigravity chat.
  - In **side-pane mode**: saves PNG, attaches it as context to the next chat
    message, and copies it to the clipboard.

## Starting / Stopping the Hotkey Helper

- Call `manage_hotkey_daemon` on `agy-fast-sketch_sketch` with `action: "start"`,
  `"stop"`, or `"status"`.
- Or run `scripts/start-hotkey.vbs` inside the plugin directory (optional
  Windows startup installer: `scripts/install-startup.ps1`).

## Agent Behavior

1. When the user wants to annotate an image (workspace file, recent chat image,
   or clipboard screenshot), call `open_sketch` on `agy-fast-sketch_sketch`.
   Respect `preferOnTopPopup` (do not override `popup` unless the user asks for
   a specific surface).
2. When the user attaches or references an AgyQuickSketch PNG path (or
   `sketch://` resource), immediately inspect it with `read_file` before
   answering.
