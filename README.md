# AgyQuickSketch

Fast, lightweight screenshot & image annotation plugin for **Google Antigravity (AGY)**.

Draw boxes, circles, arrows, freehand marks, highlights, numbered callout pins, or text labels on one or multiple screenshots — then hit **`Ctrl+S`** to paste every edited image straight into Antigravity's chat input at full 1:1 resolution.

---

## Part 1 — Installation & Usage

### Requirements

- **Google Antigravity**
- **Node.js 18+** *(Node 22+ recommended for custom OS `×` close-prompt interception)*
- **Chrome, Edge, or Brave** *(for the floating popup window)*
- **Windows 10 / 11** *(optional, for the floating composer icon button & `Ctrl+Shift+V` / `Ctrl+Alt+S` tray helper; the MCP side pane works cross-platform)*

> Ships pre-bundled (`dist/server.mjs`, `dist/popup.mjs`, `dist/app.html`) — **no `npm install` or build step required** to use.

---

### Installation

Clone directly into your global Antigravity plugins directory as `agy-fast-sketch`:

**Windows (PowerShell):**
```powershell
git clone https://github.com/Vato753/AgyQuickSketch.git "$env:USERPROFILE\.gemini\config\plugins\agy-fast-sketch"
```

**macOS / Linux:**
```bash
git clone https://github.com/Vato753/AgyQuickSketch.git ~/.gemini/config/plugins/agy-fast-sketch
```

Antigravity discovers and loads the plugin automatically (restart or reload plugins if Antigravity was already open).

#### Enable the Windows Floating Button & Hotkey Helper (Recommended)

- **Start now:** Double-click `scripts\start-hotkey.vbs` inside the plugin folder — or ask your Antigravity agent to start it (via the `manage_hotkey_daemon` tool).
- **Auto-start with Windows:** Run in PowerShell:
  ```powershell
  powershell -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\agy-fast-sketch\scripts\install-startup.ps1"
  ```
  *(Pass `-Uninstall` to remove the Windows Startup shortcut.)*

---

### How to Use

#### 1. Fast Screenshot Workflow (Windows)

1. Take one or more screenshots (`Win+Shift+S`) or copy any image to your clipboard.
2. Open AgyQuickSketch in any of three ways:
   - Click the dark **AgyQuickSketch** icon button floating on Antigravity's composer row *(hover shows `"AgyQuickSketch"`; drag to reposition; right-click for quick menu)*.
   - Press **`Ctrl+Shift+V`** in Antigravity chat while your clipboard holds an image *(plain text passes straight through untouched)*.
   - Press **`Ctrl+Alt+S`** anytime to open the floating editor.
3. Annotate your image(s). If you copied or pasted multiple images, switch between them in the **Filmstrip Reel** along the bottom (`Alt+Left` / `Alt+Right` or click thumbnails) — edits are preserved per slide.
4. Finish:
   - **`Ctrl+S`** (or **Save & Insert**) — exports every image in the reel at 1:1 original resolution, closes the popup, restores focus to Antigravity, and pastes them straight into chat.
   - **Exit & Insert Originals** — discards your annotations and inserts the unedited starting images instead.
   - **`×` / Close / `Esc`** — exits without pasting. If you have unsaved marks or a note, a confirmation dialog appears with a **"Never show again"** option.

#### 2. Side-Pane Mode (All Platforms)

- Open **`+` → AgyQuickSketch** inside Antigravity (or ask your agent to open a workspace/chat image with `open_sketch`).
- Load images via **`Ctrl+V`** (clipboard), **Chat** (recent images uploaded in Antigravity chats), **Files**, drag & drop, or **Blank Canvas**.
- Use **Attach (`Ctrl+S`)** to attach the annotated PNG to your next chat message, **Send** to send immediately, **Copy PNG (`Ctrl+C`)**, **Download**, or **Pop Out** to open the floating window.

#### 3. Annotation Tools & Shortcuts

| Shortcut | Tool / Action | Notes |
| --- | --- | --- |
| `A` *(or `V`)* | **Select / Move / Resize** | Drag shapes to move; drag corner/edge/endpoint handles to resize (`Shift` keeps aspect ratio or snaps 45°); double-click text to edit inline; Arrow keys nudge (`Shift` = 10px); `Ctrl+D` duplicate; `Del` / `Backspace` delete |
| `P` | **Freehand Pen** | Smooth freehand strokes |
| `H` | **Highlighter** | Translucent marker stroke |
| `R` | **Rectangle** | Hold `Shift` for a square; toggle **Fill** in the sub-bar |
| `O` | **Ellipse / Circle** | Hold `Shift` for a circle; toggle **Fill** in the sub-bar |
| `W` | **Arrow** | Hold `Shift` for 45° angle snapping |
| `L` | **Line** | Hold `Shift` for 45° angle snapping |
| `N` | **Numbered Callout** | Auto-incrementing `1`, `2`, `3`… pins |
| `T` | **Text Label** | Click canvas to place; `Enter` commits, `Esc` cancels |
| `Ctrl+Z` / `Ctrl+Y` | **Undo / Redo** | Per-slide history stack (`Ctrl+Shift+Z` also redoes) |
| `Wheel` / `0` / `Space+Drag` | **Zoom / Fit / Pan** | `+` / `-` also zoom around center |
| `Alt+Left` / `Alt+Right` | **Switch Reel Slides** | Navigate multi-image filmstrip |
| `Ctrl+S` | **Save & Insert / Attach** | Primary export action |

#### 4. Settings & Tray Menu

Right-click the **AgyQuickSketch** system tray icon (or use the `configure_sketch` MCP tool) to toggle:

- **Floating Sketch Button:** `Always Pinned in AGY` *(default)*, `Auto-Show on Image (6s)`, `Off`, or `Reset Button Position`
- **Prefer Floating Popup Window** (`preferOnTopPopup`, default `true`)
- **Auto-Paste on Ctrl+S** (`autoPasteOnCtrlShiftV`, default `true`)
- **Warn Before Unsaved Exit** (`warnOnUnsavedExit`, default `true`) — re-enable here if you previously checked *"Never show again"*

---

## Part 2 — Technical Details & Architecture

### Repository Layout

```text
agy-fast-sketch/
├── plugin.json                   # Antigravity plugin manifest (displayName, logo, suggested prompts)
├── mcp_config.json               # MCP server launch definition (node dist/server.mjs)
├── package.json                  # Build dependencies (esbuild, MCP SDK, zod)
├── build.mjs                     # Bundles server, popup, and single-file frontend HTML into dist/
├── assets/
│   └── icon.svg                  # Material-style dark icon (image frame + pencil)
├── dist/                         # Pre-built runtime artifacts (zero runtime node_modules needed)
│   ├── server.mjs                # Self-contained MCP server bundle
│   ├── popup.mjs                 # Self-contained floating popup HTTP/SSE + CDP host
│   └── app.html                  # Single-file HTML+CSS+JS annotation canvas app
├── src/
│   ├── shared.ts                 # Settings I/O, clipboard/file helpers, batch queue, sketch storage
│   ├── server.ts                 # MCP server (tools, resources, UI entrypoints, daemon manager)
│   ├── popup.ts                  # Floating Chromium --app host, single-instance lock, SSE, CDP close guard
│   └── app/
│       ├── template.html         # Editor UI markup (toolbar, sub-bar, canvas stage, reel, modal)
│       ├── styles.css            # Dark Material UI styling
│       └── main.ts               # Vector canvas engine, handle manipulation, filmstrip reel, MCP/popup client
├── scripts/
│   ├── hotkey-daemon.ps1         # Windows STA tray daemon (WH_KEYBOARD_LL hook, floating icon, tooltip)
│   ├── start-hotkey.vbs          # Windowless launcher for hotkey-daemon.ps1
│   └── install-startup.ps1       # Adds/removes Windows Startup shortcut
├── skills/agy-fast-sketch/
│   └── SKILL.md                  # Agent skill instructions
└── rules/
    └── AGENTS.md                 # Agent rule to inspect attached AgyQuickSketch PNGs
```

### Runtime Architecture

AgyQuickSketch is composed of three cooperating local processes:

1. **MCP Server (`dist/server.mjs`)**
   - Communicates with Antigravity over stdio using `@modelcontextprotocol/sdk` and `@modelcontextprotocol/ext-apps`.
   - Serves the single-file interactive editor via `ui://agy-fast-sketch/app.html` (`aux_pane` and `global` UI entrypoints) and saved annotations via `sketch://{id}` image resources.
   - Exposes model/app tools: `open_sketch`, `configure_sketch`, `manage_hotkey_daemon`, plus app-internal tools (`save_sketch`, `copy_sketch_to_clipboard`, `read_clipboard_image`, `load_image_file`, `list_recent_sketches`, `list_chat_images`, `launch_popup`).

2. **Floating Popup Host (`dist/popup.mjs`)**
   - Binds an ephemeral `127.0.0.1` HTTP + Server-Sent Events (`/api/events`) server and spawns Edge/Chrome/Brave in `--app` mode with an isolated `--user-data-dir`.
   - **Focus-once Z-order:** Centers the popup over Antigravity, brings it to foreground (`HWND_TOPMOST` + `ForceForeground`), then releases `HWND_NOTOPMOST` so other system windows can cover it normally.
   - **Single-instance handoff:** Tracks the active session in `active-popup.json`. Re-clicking the floating icon hands new slides to the running instance via `POST /api/incoming-launch` + SSE instead of opening duplicate windows (replacing silently if clean, or prompting if unsaved edits exist).
   - **Custom unsaved-exit interception:** Launches Chromium with `--remote-debugging-port=0` and attaches to the page target via WebSocket CDP (`Page.enable`). When the user clicks the OS window `×`, presses `Alt+F4`, or presses `Ctrl+W` with unsaved edits, `beforeunload` triggers `Page.javascriptDialogOpening`; `popup.ts` immediately replies `Page.handleJavaScriptDialog({ accept: false })` (suppressing the generic browser dialog) and broadcasts `{ type: "confirm-exit" }` over SSE so the editor displays its themed modal with *"Never show again"*. Falls back cleanly to native `beforeunload` if CDP is unavailable.
   - **Multi-image paste back:** On `Ctrl+S` (`/api/done`) or `/api/discard-originals`, writes PNGs to temp storage, copies `CF_HDROP` file list (plus bitmap for single images) to the Windows clipboard, restores focus to Antigravity, and sends `Ctrl+V`.

3. **Windows Hotkey & Floating Icon Daemon (`scripts/hotkey-daemon.ps1`)**
   - Single-instance PowerShell STA WinForms app (`Global\AGYFastSketchHotkeyDaemon` mutex) with embedded C# (`Add-Type`).
   - Uses a non-blocking `WH_KEYBOARD_LL` hook feeding a lock-free `ConcurrentQueue` drained on a 35ms UI timer — intercepts `Ctrl+Shift+V` only when `CF_BITMAP`/`CF_DIB` is present on the clipboard, and snapshots copied/pasted screenshots into `batch-queue/` (pruned to 12 items / 15 minutes).
   - Renders a non-activating (`WS_EX_NOACTIVATE`) GDI+ Material icon button (`AgySketchPill`) anchored to Antigravity's window rect, plus a custom non-activating hover tooltip (`AgyQuickTooltip`, `WS_EX_NOACTIVATE | WS_EX_TRANSPARENT`) so hovering never steals focus from the chat composer.

### Data & Configuration Paths

All user state lives under `${PLUGIN_DATA}` (Windows default: `%USERPROFILE%\.gemini\antigravity\plugin_data\agy-fast-sketch\`):

- `settings.json`:
  ```json
  {
    "preferOnTopPopup": true,
    "autoPasteOnCtrlShiftV": true,
    "floatingPillMode": "pinned",
    "pillOffsetX": 0,
    "pillOffsetY": -68,
    "warnOnUnsavedExit": true
  }
  ```
- `sketches/` — saved annotated PNGs (auto-pruned to the 50 most recent files)
- `batch-queue/` — temporary clipboard image snapshots for the multi-image reel
- `browser-profile/` — isolated Chromium `--app` profile
- `active-popup.json` / `hotkey-daemon.pid` — runtime lock/PID files

### Building from Source

```bash
npm install
npm run build
```

`build.mjs` runs `esbuild` to produce:
- `dist/server.mjs` (Node 18+ ESM bundle)
- `dist/popup.mjs` (Node 18+ ESM bundle)
- `dist/app.html` (minified ES2022 browser IIFE + CSS inlined into `template.html`)

### Troubleshooting

- **Floating icon doesn't appear on Windows:** Check the system tray for the AgyQuickSketch icon (if missing, run `scripts\start-hotkey.vbs`). Right-click the tray icon → **Floating Sketch Button** → verify **Always Pinned in AGY** is selected, or click **Reset Button Position**.
- **Disabled the unsaved-exit prompt by mistake:** Right-click the tray icon → check **Warn Before Unsaved Exit**, or set `"warnOnUnsavedExit": true` in `settings.json` (or ask the agent to call `configure_sketch`).
- **Popup won't launch:** Ensure Chrome, Edge, or Brave is installed and `node` is on your `PATH`.

---

## License

[MIT](LICENSE)
