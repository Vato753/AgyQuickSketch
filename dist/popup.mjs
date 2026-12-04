import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);

// src/popup.ts
import { execFile as execFile2, spawn } from "node:child_process";
import { randomBytes as randomBytes2 } from "node:crypto";
import { existsSync as existsSync2, mkdirSync as mkdirSync2, readFileSync as readFileSync2, unlinkSync as unlinkSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { tmpdir as tmpdir2 } from "node:os";
import { dirname, join as join2 } from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// src/shared.ts
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
var execFileAsync = promisify(execFile);
function getPowerShellExe() {
  if (process.platform !== "win32") return "powershell.exe";
  const sysRoot = process.env.SystemRoot || "C:\\Windows";
  const full = join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return existsSync(full) ? full : "powershell.exe";
}
var MAX_SAVED_SKETCHES = 50;
var MAX_IMAGE_BYTES = 20 * 1024 * 1024;
var IMAGE_MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp"
};
var DEFAULT_SETTINGS = {
  preferOnTopPopup: true,
  autoPasteOnCtrlShiftV: true,
  floatingPillMode: "pinned",
  pillOffsetX: 0,
  pillOffsetY: -68,
  warnOnUnsavedExit: true
};
function parseDataDir(argv = process.argv) {
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--data-dir=")) {
      const val = arg.slice("--data-dir=".length).trim();
      if (val) return resolve(val);
    } else if (arg === "--data-dir" && argv[i + 1]) {
      return resolve(argv[i + 1]);
    }
  }
  return join(homedir(), ".gemini", "antigravity", "plugin_data", "agy-fast-sketch");
}
function getSettingsPath(dataDir) {
  return join(dataDir, "settings.json");
}
function readSettings(dataDir) {
  const path = getSettingsPath(dataDir);
  if (!existsSync(path)) return { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    const pillMode = raw.floatingPillMode === "toast" || raw.floatingPillMode === "pinned" || raw.floatingPillMode === "off" ? raw.floatingPillMode : DEFAULT_SETTINGS.floatingPillMode;
    return {
      preferOnTopPopup: typeof raw.preferOnTopPopup === "boolean" ? raw.preferOnTopPopup : DEFAULT_SETTINGS.preferOnTopPopup,
      autoPasteOnCtrlShiftV: typeof raw.autoPasteOnCtrlShiftV === "boolean" ? raw.autoPasteOnCtrlShiftV : DEFAULT_SETTINGS.autoPasteOnCtrlShiftV,
      floatingPillMode: pillMode,
      pillOffsetX: typeof raw.pillOffsetX === "number" && Number.isFinite(raw.pillOffsetX) ? raw.pillOffsetX : DEFAULT_SETTINGS.pillOffsetX,
      pillOffsetY: typeof raw.pillOffsetY === "number" && Number.isFinite(raw.pillOffsetY) ? raw.pillOffsetY : DEFAULT_SETTINGS.pillOffsetY,
      warnOnUnsavedExit: typeof raw.warnOnUnsavedExit === "boolean" ? raw.warnOnUnsavedExit : DEFAULT_SETTINGS.warnOnUnsavedExit
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
function writeSettings(dataDir, patch) {
  mkdirSync(dataDir, { recursive: true });
  const next = { ...readSettings(dataDir), ...patch };
  writeFileSync(getSettingsPath(dataDir), JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}
function normalizeFilePath(input) {
  const trimmed = input.trim();
  if (trimmed.startsWith("file://")) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}
function stripDataUrlPrefix(input) {
  const commaIdx = input.indexOf(",");
  const b64 = input.startsWith("data:") && commaIdx !== -1 ? input.slice(commaIdx + 1) : input;
  return Buffer.from(b64, "base64");
}
function makeSketchId() {
  const now = /* @__PURE__ */ new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = randomBytes(2).toString("hex");
  return `sketch-${stamp}-${suffix}`;
}
function pruneOldSketches(sketchesDir2) {
  try {
    const files = readdirSync(sketchesDir2).filter((f) => f.endsWith(".png")).map((f) => {
      const full = join(sketchesDir2, f);
      return { full, mtimeMs: statSync(full).mtimeMs };
    }).sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const stale of files.slice(MAX_SAVED_SKETCHES)) {
      try {
        unlinkSync(stale.full);
      } catch {
      }
    }
  } catch {
  }
}
function savePngBuffer(sketchesDir2, buf) {
  mkdirSync(sketchesDir2, { recursive: true });
  const id = makeSketchId();
  const filePath = join(sketchesDir2, `${id}.png`);
  writeFileSync(filePath, buf);
  pruneOldSketches(sketchesDir2);
  return {
    id,
    filePath,
    resourceUri: `sketch://${id}.png`
  };
}
function loadImageFromDisk(inputPath) {
  const normalized = normalizeFilePath(inputPath);
  if (!existsSync(normalized)) {
    return { ok: false, error: `File not found: ${normalized}` };
  }
  const st = statSync(normalized);
  if (!st.isFile()) {
    return { ok: false, error: `Not a file: ${normalized}` };
  }
  if (st.size > MAX_IMAGE_BYTES) {
    return {
      ok: false,
      error: `Image exceeds 20 MiB limit (${(st.size / 1024 / 1024).toFixed(1)} MiB).`
    };
  }
  const ext = extname(normalized).toLowerCase();
  const mime = IMAGE_MIME_BY_EXT[ext];
  if (!mime) {
    return { ok: false, error: `Unsupported image extension: ${ext || "(none)"}` };
  }
  const buf = readFileSync(normalized);
  return {
    ok: true,
    dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
    fileName: basename(normalized),
    filePath: normalized
  };
}
function listRecentSketches(sketchesDir2, limit = 8) {
  if (!existsSync(sketchesDir2)) return [];
  try {
    return readdirSync(sketchesDir2).filter((f) => f.endsWith(".png")).map((f) => {
      const full = join(sketchesDir2, f);
      const st = statSync(full);
      const id = f.replace(/\.png$/i, "");
      return {
        id,
        fileName: f,
        filePath: full,
        resourceUri: `sketch://${f}`,
        createdAt: st.mtime.toISOString(),
        mtimeMs: st.mtimeMs
      };
    }).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limit).map(({ mtimeMs: _m, ...rest }) => rest);
  } catch {
    return [];
  }
}
function listChatUploadedImages(limit = 12) {
  const brainDir = join(homedir(), ".gemini", "antigravity", "brain");
  if (!existsSync(brainDir)) return [];
  const results = [];
  try {
    const convDirs = readdirSync(brainDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const conv of convDirs) {
      const uploadDir = join(brainDir, conv.name, ".user_uploaded");
      if (!existsSync(uploadDir)) continue;
      let files;
      try {
        files = readdirSync(uploadDir);
      } catch {
        continue;
      }
      for (const f of files) {
        const ext = extname(f).toLowerCase();
        if (!IMAGE_MIME_BY_EXT[ext]) continue;
        const full = join(uploadDir, f);
        try {
          const st = statSync(full);
          if (!st.isFile() || st.size === 0 || st.size > MAX_IMAGE_BYTES) continue;
          results.push({
            id: `${conv.name.slice(0, 8)}-${f}`,
            fileName: f,
            filePath: full,
            createdAt: st.mtime.toISOString(),
            mtimeMs: st.mtimeMs
          });
        } catch {
        }
      }
    }
  } catch {
    return [];
  }
  return results.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, limit).map(({ mtimeMs: _m, ...rest }) => rest);
}
var MAX_BATCH_IMAGES = 12;
var MAX_BATCH_AGE_MS = 15 * 60 * 1e3;
function getBatchQueueDir(dataDir) {
  return join(dataDir, "batch-queue");
}
function clearBatchQueue(dataDir) {
  const dir = getBatchQueueDir(dataDir);
  if (!existsSync(dir)) return;
  try {
    for (const f of readdirSync(dir)) {
      try {
        unlinkSync(join(dir, f));
      } catch {
      }
    }
  } catch {
  }
}
function listBatchImages(dataDir, limit = MAX_BATCH_IMAGES) {
  const dir = getBatchQueueDir(dataDir);
  if (!existsSync(dir)) return [];
  const now = Date.now();
  const items = [];
  try {
    const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".png"));
    for (const f of files) {
      const full = join(dir, f);
      try {
        const st = statSync(full);
        if (!st.isFile() || st.size === 0 || st.size > MAX_IMAGE_BYTES) continue;
        if (now - st.mtimeMs > MAX_BATCH_AGE_MS) {
          try {
            unlinkSync(full);
            const meta = full.replace(/\.png$/i, ".json");
            if (existsSync(meta)) unlinkSync(meta);
          } catch {
          }
          continue;
        }
        let alreadyPasted = false;
        const metaPath = full.replace(/\.png$/i, ".json");
        if (existsSync(metaPath)) {
          try {
            const meta = JSON.parse(readFileSync(metaPath, "utf8"));
            alreadyPasted = Boolean(meta.pasted);
          } catch {
          }
        }
        const buf = readFileSync(full);
        items.push({
          id: f.replace(/\.png$/i, ""),
          fileName: f,
          filePath: full,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          alreadyPasted,
          createdAtMs: st.mtimeMs
        });
      } catch {
      }
    }
  } catch {
    return [];
  }
  return items.sort((a, b) => a.createdAtMs - b.createdAtMs).slice(-limit);
}
function markSelfClipboardCopy(dataDir) {
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, "last-self-copy.txt"), String(Date.now()), "utf8");
  } catch {
  }
}
async function copyPngFileToClipboard(pngPath, dataDir) {
  if (dataDir) {
    markSelfClipboardCopy(dataDir);
  }
  if (process.platform === "win32") {
    const ps = [
      "Add-Type -AssemblyName System.Windows.Forms;",
      "Add-Type -AssemblyName System.Drawing;",
      "$img = [System.Drawing.Image]::FromFile($env:AGY_SKETCH_FILE);",
      "try {",
      "  $bmp = New-Object System.Drawing.Bitmap $img;",
      "  [System.Windows.Forms.Clipboard]::SetImage($bmp);",
      "} finally {",
      "  $img.Dispose();",
      "}"
    ].join(" ");
    await execFileAsync(getPowerShellExe(), ["-NoProfile", "-InputFormat", "None", "-STA", "-Command", ps], {
      env: { ...process.env, AGY_SKETCH_FILE: pngPath },
      windowsHide: true,
      timeout: 1e4
    });
    return;
  }
  if (process.platform === "darwin") {
    const escaped = pngPath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    await execFileAsync(
      "osascript",
      ["-e", `set the clipboard to (read (POSIX file "${escaped}") as \xABclass PNGf\xBB)`],
      { timeout: 1e4 }
    );
    return;
  }
  try {
    await execFileAsync("sh", ["-c", 'wl-copy -t image/png < "$AGY_SKETCH_FILE"'], {
      env: { ...process.env, AGY_SKETCH_FILE: pngPath },
      timeout: 1e4
    });
  } catch {
    await execFileAsync(
      "xclip",
      ["-selection", "clipboard", "-t", "image/png", "-i", pngPath],
      { timeout: 1e4 }
    );
  }
}
async function readOsClipboardImage() {
  const tempOut = join(tmpdir(), `agy-fast-sketch-clip-${randomBytes(4).toString("hex")}.png`);
  try {
    if (process.platform === "win32") {
      const ps = [
        "Add-Type -AssemblyName System.Windows.Forms;",
        "Add-Type -AssemblyName System.Drawing;",
        "if ([System.Windows.Forms.Clipboard]::ContainsImage()) {",
        "  $img = [System.Windows.Forms.Clipboard]::GetImage();",
        "  try { $img.Save($env:AGY_CLIP_OUT, [System.Drawing.Imaging.ImageFormat]::Png); } finally { $img.Dispose(); }",
        "  Write-Output 'IMAGE';",
        "} elseif ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {",
        "  $files = [System.Windows.Forms.Clipboard]::GetFileDropList();",
        "  if ($files.Count -gt 0) { Write-Output ('FILE:' + $files[0]); } else { Write-Output 'EMPTY'; }",
        "} else {",
        "  Write-Output 'EMPTY';",
        "}"
      ].join(" ");
      const { stdout } = await execFileAsync(
        getPowerShellExe(),
        ["-NoProfile", "-InputFormat", "None", "-STA", "-Command", ps],
        {
          env: { ...process.env, AGY_CLIP_OUT: tempOut },
          windowsHide: true,
          timeout: 1e4
        }
      );
      const line = stdout.trim();
      if (line === "IMAGE" && existsSync(tempOut)) {
        const buf = readFileSync(tempOut);
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          fileName: "clipboard.png"
        };
      }
      if (line.startsWith("FILE:")) {
        const droppedPath = line.slice("FILE:".length).trim();
        const loaded = loadImageFromDisk(droppedPath);
        if (loaded.ok) return loaded;
      }
      return { ok: false, error: "Clipboard does not contain an image." };
    }
    if (process.platform === "darwin") {
      const escaped = tempOut.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      const script = [
        `set outFile to open for access POSIX file "${escaped}" with write permission`,
        "try",
        "  set imgData to the clipboard as \xABclass PNGf\xBB",
        "  write imgData to outFile",
        "end try",
        "close access outFile"
      ].join("\n");
      await execFileAsync("osascript", ["-e", script], { timeout: 1e4 });
      if (existsSync(tempOut) && statSync(tempOut).size > 0) {
        const buf = readFileSync(tempOut);
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          fileName: "clipboard.png"
        };
      }
      return { ok: false, error: "Clipboard does not contain an image." };
    }
    try {
      const { stdout } = await execFileAsync("wl-paste", ["-t", "image/png"], {
        encoding: "buffer",
        maxBuffer: MAX_IMAGE_BYTES,
        timeout: 1e4
      });
      if (stdout && stdout.length > 0) {
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${stdout.toString("base64")}`,
          fileName: "clipboard.png"
        };
      }
    } catch {
      const { stdout } = await execFileAsync(
        "xclip",
        ["-selection", "clipboard", "-t", "image/png", "-o"],
        {
          encoding: "buffer",
          maxBuffer: MAX_IMAGE_BYTES,
          timeout: 1e4
        }
      );
      if (stdout && stdout.length > 0) {
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${stdout.toString("base64")}`,
          fileName: "clipboard.png"
        };
      }
    }
    return { ok: false, error: "Clipboard does not contain an image." };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to read clipboard image."
    };
  } finally {
    if (existsSync(tempOut)) {
      try {
        unlinkSync(tempOut);
      } catch {
      }
    }
  }
}
function findChromiumAppBinary() {
  if (process.platform === "win32") {
    const pf = process.env["ProgramFiles"] || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const local = process.env["LOCALAPPDATA"] || join(homedir(), "AppData", "Local");
    const candidates2 = [
      join(pf, "Google", "Chrome", "Application", "chrome.exe"),
      join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
      join(local, "Google", "Chrome", "Application", "chrome.exe"),
      join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
      join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
      join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      join(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      join(local, "Vivaldi", "Application", "vivaldi.exe")
    ];
    for (const c of candidates2) {
      if (existsSync(c)) return c;
    }
    return null;
  }
  if (process.platform === "darwin") {
    const candidates2 = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Chromium.app/Contents/MacOS/Chromium"
    ];
    for (const c of candidates2) {
      if (existsSync(c)) return c;
    }
    return null;
  }
  const candidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/usr/bin/brave-browser"
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

// src/popup.ts
function parseArgs() {
  const dataDir = parseDataDir(process.argv);
  let sourceImage = null;
  let deleteSource = false;
  let fromClipboard = false;
  let fromBatch = false;
  let autoPaste = false;
  let prevHwnd = null;
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith("--source-image=")) {
      sourceImage = a.slice("--source-image=".length);
    } else if (a === "--source-image" && process.argv[i + 1]) {
      sourceImage = process.argv[++i];
    } else if (a === "--delete-source") {
      deleteSource = true;
    } else if (a === "--from-clipboard") {
      fromClipboard = true;
    } else if (a === "--from-batch") {
      fromBatch = true;
    } else if (a === "--auto-paste") {
      autoPaste = true;
    } else if (a.startsWith("--prev-hwnd=")) {
      prevHwnd = a.slice("--prev-hwnd=".length);
    } else if (a === "--prev-hwnd" && process.argv[i + 1]) {
      prevHwnd = process.argv[++i];
    }
  }
  return { dataDir, sourceImage, deleteSource, fromClipboard, fromBatch, autoPaste, prevHwnd };
}
async function getForegroundHwndWin() {
  if (process.platform !== "win32") return null;
  try {
    const ps = `Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'; [W.U]::GetForegroundWindow().ToInt64()`;
    const { stdout } = await execFileAsync(
      getPowerShellExe(),
      ["-NoProfile", "-InputFormat", "None", "-WindowStyle", "Hidden", "-Command", ps],
      {
        windowsHide: true,
        timeout: 3e3
      }
    );
    const val = stdout.trim();
    return /^\d+$/.test(val) && val !== "0" ? val : null;
  } catch {
    return null;
  }
}
function pinPopupAlwaysOnTopWin(titleMarker2, prevHwnd) {
  if (process.platform !== "win32") return;
  const ps = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class AgyWinHelper {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr SetActiveWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

  public static IntPtr FindByTitleSubstring(string needle) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      if (sb.ToString().Contains(needle)) {
        if (IsWindowVisible(h) || IsIconic(h)) {
          found = h;
          return false;
        }
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static void ForceForeground(IntPtr hwnd) {
    AllowSetForegroundWindow(-1);
    if (IsIconic(hwnd)) {
      ShowWindow(hwnd, 9); // SW_RESTORE
    } else {
      ShowWindow(hwnd, 5); // SW_SHOW
    }

    IntPtr fg = GetForegroundWindow();
    uint curThread = GetCurrentThreadId();
    uint dummy;
    uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
    uint targetThread = GetWindowThreadProcessId(hwnd, out dummy);

    bool attachedFg = false;
    bool attachedTarget = false;
    try {
      if (fgThread != 0 && fgThread != curThread) {
        attachedFg = AttachThreadInput(curThread, fgThread, true);
      }
      if (targetThread != 0 && targetThread != curThread && targetThread != fgThread) {
        attachedTarget = AttachThreadInput(curThread, targetThread, true);
      }
      BringWindowToTop(hwnd);
      SetForegroundWindow(hwnd);
      SetActiveWindow(hwnd);
      SetFocus(hwnd);
    } finally {
      if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
      if (attachedFg) AttachThreadInput(curThread, fgThread, false);
    }

    if (GetForegroundWindow() != hwnd) {
      // Harmless Alt tap unlocks Windows foreground lock if AttachThreadInput was blocked
      keybd_event(0x12, 0, 0, UIntPtr.Zero);
      keybd_event(0x12, 0, 0x0002, UIntPtr.Zero);
      BringWindowToTop(hwnd);
      SetForegroundWindow(hwnd);
      SwitchToThisWindow(hwnd, true);
    }
  }
}
"@
Add-Type -AssemblyName System.Windows.Forms
$marker = $env:AGY_POPUP_MARKER
$prevId = [Int64]0
if ($env:AGY_PREV_HWND -match '^\\d+$') { $prevId = [Int64]$env:AGY_PREV_HWND }
$hwnd = [IntPtr]::Zero
for ($i = 0; $i -lt 120; $i++) {
  $hwnd = [AgyWinHelper]::FindByTitleSubstring($marker)
  if ($hwnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 60
}
if ($hwnd -ne [IntPtr]::Zero) {
  $w = 980; $h = 700
  $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  if ($prevId -gt 0) {
    $r = New-Object AgyWinHelper+RECT
    if ([AgyWinHelper]::GetWindowRect([IntPtr]$prevId, [ref]$r)) {
      $pw = $r.Right - $r.Left
      $ph = $r.Bottom - $r.Top
      if ($pw -gt 200 -and $ph -gt 200) {
        $scr = [System.Windows.Forms.Screen]::FromHandle([IntPtr]$prevId)
        $wa = $scr.WorkingArea
        $w = [Math]::Min(1040, [Math]::Max(760, [int]($pw * 0.78)))
        $h = [Math]::Min(760, [Math]::Max(560, [int]($ph * 0.80)))
        $x = $r.Left + [int](($pw - $w) / 2)
        $y = $r.Top + [int](($ph - $h) / 2)
      }
    }
  }
  if ($null -eq $x) {
    $x = $wa.Left + [int](($wa.Width - $w) / 2)
    $y = $wa.Top + [int](($wa.Height - $h) / 2)
  }
  $x = [Math]::Max($wa.Left + 12, [Math]::Min($x, $wa.Right - $w - 12))
  $y = [Math]::Max($wa.Top + 12, [Math]::Min($y, $wa.Bottom - $h - 12))
  $HWND_TOPMOST = [IntPtr](-1)
  $HWND_NOTOPMOST = [IntPtr](-2)
  [AgyWinHelper]::ShowWindow($hwnd, 9) | Out-Null
  [AgyWinHelper]::SetWindowPos($hwnd, $HWND_TOPMOST, $x, $y, $w, $h, 0x0040) | Out-Null
  [AgyWinHelper]::ForceForeground($hwnd)
  Start-Sleep -Milliseconds 140
  if ([AgyWinHelper]::GetForegroundWindow() -ne $hwnd) {
    [AgyWinHelper]::SetWindowPos($hwnd, $HWND_TOPMOST, $x, $y, $w, $h, 0x0040) | Out-Null
    [AgyWinHelper]::ForceForeground($hwnd)
    Start-Sleep -Milliseconds 120
  }
  # Release HWND_TOPMOST after bringing the window to front so normal system windows can go above it
  [AgyWinHelper]::SetWindowPos($hwnd, $HWND_NOTOPMOST, 0, 0, 0, 0, 0x0013) | Out-Null
}
`;
  execFile2(
    getPowerShellExe(),
    ["-NoProfile", "-InputFormat", "None", "-WindowStyle", "Hidden", "-Command", ps],
    {
      env: {
        ...process.env,
        AGY_POPUP_MARKER: titleMarker2,
        AGY_PREV_HWND: prevHwnd || "0"
      },
      windowsHide: true,
      timeout: 15e3
    },
    () => {
    }
  );
}
async function restoreFocusAndPasteFilesWin(prevHwnd, filePaths, shouldPaste, cleanupPaths = [], popupTitleMarker = "") {
  if (process.platform !== "win32") return;
  markSelfClipboardCopy(args.dataDir);
  const manifestPath = join2(tmpdir2(), `agy-fast-sketch-paste-${randomBytes2(4).toString("hex")}.json`);
  writeFileSync2(manifestPath, JSON.stringify(filePaths), "utf8");
  const selfCopyPath = join2(args.dataDir, "last-self-copy.txt");
  const pasteLogPath = join2(args.dataDir, "last-paste.log");
  const ps = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class AgyPasteHelper {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr hWnd, bool fAltTab);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool AllowSetForegroundWindow(int dwProcessId);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT {
    public uint type;
    public InputUnion U;
  }
  [StructLayout(LayoutKind.Explicit)]
  public struct InputUnion {
    [FieldOffset(0)] public MOUSEINPUT mi;
    [FieldOffset(0)] public KEYBDINPUT ki;
    [FieldOffset(0)] public HARDWAREINPUT hi;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT {
    public int dx, dy;
    public uint mouseData, dwFlags, time;
    public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct KEYBDINPUT {
    public ushort wVk, wScan;
    public uint dwFlags, time;
    public IntPtr dwExtraInfo;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct HARDWAREINPUT {
    public uint uMsg;
    public ushort wParamL, wParamH;
  }

  public const uint INPUT_KEYBOARD = 1;
  public const uint KEYEVENTF_KEYUP = 0x0002;

  public static IntPtr FindByTitleSubstring(string needle) {
    if (string.IsNullOrEmpty(needle)) return IntPtr.Zero;
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h) && !IsIconic(h)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      if (sb.ToString().IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {
        found = h;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static IntPtr FindAntigravityWindow() {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var sb = new StringBuilder(512);
      GetWindowText(h, sb, sb.Capacity);
      string t = sb.ToString();
      if (t.IndexOf("AgyQuickSketch", StringComparison.OrdinalIgnoreCase) >= 0 ||
          t.IndexOf("AGYFastSketch", StringComparison.OrdinalIgnoreCase) >= 0) return true;
      if (t.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0) {
        found = h;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static string GetTitle(IntPtr h) {
    if (h == IntPtr.Zero) return "";
    var sb = new StringBuilder(256);
    GetWindowText(h, sb, sb.Capacity);
    return sb.ToString();
  }

  public static void ForceForeground(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return;
    AllowSetForegroundWindow(-1);
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
    if (GetForegroundWindow() == hwnd) return;

    IntPtr fg = GetForegroundWindow();
    uint curThread = GetCurrentThreadId();
    uint dummy;
    uint fgThread = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out dummy) : 0;
    uint targetThread = GetWindowThreadProcessId(hwnd, out dummy);
    bool attachedFg = false;
    bool attachedTarget = false;
    try {
      if (fgThread != 0 && fgThread != curThread) attachedFg = AttachThreadInput(curThread, fgThread, true);
      if (targetThread != 0 && targetThread != curThread && targetThread != fgThread) attachedTarget = AttachThreadInput(curThread, targetThread, true);
      BringWindowToTop(hwnd);
      SetForegroundWindow(hwnd);
    } finally {
      if (attachedTarget) AttachThreadInput(curThread, targetThread, false);
      if (attachedFg) AttachThreadInput(curThread, fgThread, false);
    }
    if (GetForegroundWindow() != hwnd) {
      SwitchToThisWindow(hwnd, true);
    }
  }

  public static void WaitModifiersReleased() {
    int[] keys = new int[] { 0x11, 0xA2, 0xA3, 0x10, 0xA0, 0xA1, 0x12, 0xA4, 0xA5 };
    for (int i = 0; i < 18; i++) {
      bool anyDown = false;
      foreach (int vk in keys) {
        if ((GetAsyncKeyState(vk) & 0x8000) != 0) { anyDown = true; break; }
      }
      if (!anyDown) break;
      System.Threading.Thread.Sleep(20);
    }
  }

  private static INPUT MakeKey(ushort vk, bool up) {
    INPUT inp = new INPUT();
    inp.type = INPUT_KEYBOARD;
    inp.U.ki.wVk = vk;
    inp.U.ki.wScan = (ushort)MapVirtualKey(vk, 0);
    inp.U.ki.dwFlags = up ? KEYEVENTF_KEYUP : 0;
    return inp;
  }

  public static uint SendCtrlV() {
    int cb = Marshal.SizeOf(typeof(INPUT));
    INPUT[] seq = new INPUT[] {
      MakeKey(0xA2, false), // VK_LCONTROL down
      MakeKey(0x56, false), // V down
      MakeKey(0x56, true),  // V up
      MakeKey(0xA2, true)   // VK_LCONTROL up
    };
    return SendInput((uint)seq.Length, seq, cb);
  }
}
"@
$logs = New-Object System.Collections.Generic.List[string]
$logs.Add("ts=" + [DateTime]::UtcNow.ToString("o") + " prev=" + $env:AGY_PREV_HWND + " paste=" + $env:AGY_DO_PASTE)
try {
  # Wait briefly for Chrome popup to finish closing so Windows hands off foreground cleanly
  for ($w = 0; $w -lt 25; $w++) {
    $popHwnd = [AgyPasteHelper]::FindByTitleSubstring($env:AGY_POPUP_MARKER)
    if ($popHwnd -eq [IntPtr]::Zero) { break }
    Start-Sleep -Milliseconds 25
  }

  $target = [IntPtr]::Zero
  if ($env:AGY_PREV_HWND -match '^\\d+$' -and [Int64]$env:AGY_PREV_HWND -gt 0) {
    $cand = [IntPtr]([Int64]$env:AGY_PREV_HWND)
    if ([AgyPasteHelper]::IsWindow($cand)) { $target = $cand }
  }
  if ($target -eq [IntPtr]::Zero) {
    $target = [AgyPasteHelper]::FindAntigravityWindow()
  }
  $fgBefore = [AgyPasteHelper]::GetForegroundWindow()
  $logs.Add("target=" + $target.ToInt64() + " title=[" + [AgyPasteHelper]::GetTitle($target) + "] fgBefore=" + $fgBefore.ToInt64())

  if ($target -ne [IntPtr]::Zero) {
    [AgyPasteHelper]::ForceForeground($target)
    Start-Sleep -Milliseconds 220
    if ([AgyPasteHelper]::GetForegroundWindow() -ne $target) {
      [AgyPasteHelper]::ForceForeground($target)
      Start-Sleep -Milliseconds 120
    }
  }
  $fgAfter = [AgyPasteHelper]::GetForegroundWindow()
  $logs.Add("fgAfter=" + $fgAfter.ToInt64() + " title=[" + [AgyPasteHelper]::GetTitle($fgAfter) + "]")

  if ($env:AGY_DO_PASTE -eq '1') {
    [AgyPasteHelper]::WaitModifiersReleased()
    $files = Get-Content $env:AGY_PASTE_LIST -Raw | ConvertFrom-Json
    if ($files -is [string]) { $files = @($files) }
    $logs.Add("count=" + $files.Count)
    foreach ($fp in $files) {
      if ($fp -and (Test-Path $fp)) {
        [IO.File]::WriteAllText($env:AGY_SELF_COPY_FILE, [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString())
        $bmp = $null
        $img = [System.Drawing.Image]::FromFile($fp)
        try {
          $bmp = New-Object System.Drawing.Bitmap $img
          $copied = $false
          for ($try = 0; $try -lt 6; $try++) {
            try {
              [System.Windows.Forms.Clipboard]::SetImage($bmp)
              $copied = $true
              break
            } catch {
              Start-Sleep -Milliseconds 30
            }
          }
          if (-not $copied) {
            throw "Clipboard.SetImage failed after retries for $fp"
          }
        } finally {
          if ($null -ne $bmp) { $bmp.Dispose() }
          $img.Dispose()
        }
        Start-Sleep -Milliseconds 45
        $sent = [AgyPasteHelper]::SendCtrlV()
        $logs.Add("pasted file=" + [IO.Path]::GetFileName($fp) + " sendInput=" + $sent)
        Start-Sleep -Milliseconds 300
      }
    }
    [IO.File]::WriteAllText($env:AGY_SELF_COPY_FILE, [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds().ToString())
  }
} catch {
  $logs.Add("ERR=" + $_.Exception.ToString())
} finally {
  try { [IO.File]::WriteAllLines($env:AGY_PASTE_LOG, $logs) } catch {}
}
`;
  try {
    await execFileAsync(
      getPowerShellExe(),
      ["-NoProfile", "-InputFormat", "None", "-STA", "-WindowStyle", "Hidden", "-Command", ps],
      {
        env: {
          ...process.env,
          AGY_PREV_HWND: prevHwnd || "0",
          AGY_DO_PASTE: shouldPaste ? "1" : "0",
          AGY_PASTE_LIST: manifestPath,
          AGY_POPUP_MARKER: popupTitleMarker,
          AGY_SELF_COPY_FILE: selfCopyPath,
          AGY_PASTE_LOG: pasteLogPath
        },
        windowsHide: true,
        timeout: Math.max(12e3, filePaths.length * 1400 + 6e3)
      }
    );
  } finally {
    markSelfClipboardCopy(args.dataDir);
    for (const p of [manifestPath, ...cleanupPaths]) {
      if (existsSync2(p)) {
        try {
          unlinkSync2(p);
        } catch {
        }
      }
    }
  }
}
function readJsonBody(req) {
  return new Promise((resolve2, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.length;
      if (total > 120 * 1024 * 1024) {
        reject(new Error("Request body too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve2(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}
function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}
var args = parseArgs();
var sketchesDir = join2(args.dataDir, "sketches");
var profileDir = join2(args.dataDir, "popup-profile");
var activePopupFile = join2(args.dataDir, "active-popup.json");
mkdirSync2(sketchesDir, { recursive: true });
mkdirSync2(profileDir, { recursive: true });
var distDir = dirname(fileURLToPath2(import.meta.url));
var appHtmlPath = process.env.AGY_FAST_SKETCH_HTML || join2(distDir, "app.html");
var token = randomBytes2(4).toString("hex");
var titleMarker = `AgyQuickSketch [${token}]`;
var currentPrevHwnd = args.prevHwnd || await getForegroundHwndWin();
var currentAutoPaste = args.autoPaste;
var initialSlides = [];
if (args.sourceImage) {
  const loaded = loadImageFromDisk(args.sourceImage);
  if (loaded.ok && loaded.dataUrl) {
    initialSlides.push({
      id: "init-0",
      fileName: loaded.fileName || "image.png",
      dataUrl: loaded.dataUrl,
      alreadyPasted: false
    });
  }
  if (args.deleteSource && existsSync2(args.sourceImage)) {
    try {
      unlinkSync2(args.sourceImage);
    } catch {
    }
  }
} else if (args.fromBatch) {
  const batch = listBatchImages(args.dataDir);
  for (const item of batch) {
    initialSlides.push({
      id: item.id,
      fileName: item.fileName,
      dataUrl: item.dataUrl,
      alreadyPasted: item.alreadyPasted
    });
  }
  if (initialSlides.length === 0) {
    const clip = await readOsClipboardImage();
    if (clip.ok && clip.dataUrl) {
      initialSlides.push({
        id: "clip-0",
        fileName: clip.fileName || "clipboard.png",
        dataUrl: clip.dataUrl,
        alreadyPasted: false
      });
    }
  }
} else if (args.fromClipboard) {
  const clip = await readOsClipboardImage();
  if (clip.ok && clip.dataUrl) {
    initialSlides.push({
      id: "clip-0",
      fileName: clip.fileName || "clipboard.png",
      dataUrl: clip.dataUrl,
      alreadyPasted: false
    });
  }
}
var initialDataUrl = initialSlides[0]?.dataUrl ?? null;
var initialFileName = initialSlides[0]?.fileName ?? null;
function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function tryHandOffToExistingPopup(payload) {
  return new Promise((resolve2) => {
    if (!existsSync2(activePopupFile)) {
      resolve2(false);
      return;
    }
    let lock = null;
    try {
      lock = JSON.parse(readFileSync2(activePopupFile, "utf8"));
    } catch {
      resolve2(false);
      return;
    }
    if (!lock || !isPidAlive(lock.pid) || !lock.port || !lock.token) {
      try {
        unlinkSync2(activePopupFile);
      } catch {
      }
      resolve2(false);
      return;
    }
    const body = JSON.stringify({
      token: lock.token,
      prevHwnd: payload.prevHwnd,
      autoPaste: payload.autoPaste,
      initialSlides: payload.initialSlides
    });
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: lock.port,
        path: "/api/incoming-launch",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body)
        },
        timeout: 1800
      },
      (resp) => {
        resp.resume();
        resolve2(resp.statusCode === 200);
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve2(false);
    });
    req.on("error", () => resolve2(false));
    req.write(body);
    req.end();
  });
}
if (await tryHandOffToExistingPopup({
  prevHwnd: currentPrevHwnd,
  autoPaste: currentAutoPaste,
  initialSlides
})) {
  process.exit(0);
}
var browserProc = null;
var closing = false;
var finishingAction = false;
var idleTimer = null;
var pendingIncoming = null;
var cdpWs = null;
var sseClients = /* @__PURE__ */ new Set();
async function attachPopupCloseInterceptor(devToolsPortFile, appPort) {
  const WsCtor = globalThis.WebSocket;
  if (!WsCtor) return;
  let cdpPort = 0;
  for (let i = 0; i < 40; i++) {
    if (closing || finishingAction) return;
    try {
      if (existsSync2(devToolsPortFile)) {
        const firstLine = readFileSync2(devToolsPortFile, "utf8").trim().split(/\r?\n/)[0]?.trim() || "";
        if (/^\d+$/.test(firstLine)) {
          cdpPort = Number(firstLine);
          if (cdpPort > 0) break;
        }
      }
    } catch {
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!cdpPort || closing || finishingAction) return;
  let wsUrl = "";
  for (let i = 0; i < 20; i++) {
    if (closing || finishingAction) return;
    try {
      const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
      if (resp.ok) {
        const targets = await resp.json();
        const exact = targets.find(
          (t) => t.type === "page" && typeof t.url === "string" && t.url.startsWith(`http://127.0.0.1:${appPort}`) && t.webSocketDebuggerUrl
        );
        const fallback = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        wsUrl = exact?.webSocketDebuggerUrl || fallback?.webSocketDebuggerUrl || "";
        if (wsUrl) break;
      }
    } catch {
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!wsUrl || closing || finishingAction) return;
  try {
    const ws = new WsCtor(wsUrl);
    cdpWs = ws;
    let seq = 1;
    ws.addEventListener("open", () => {
      try {
        ws.send(JSON.stringify({ id: seq++, method: "Page.enable" }));
      } catch {
      }
    });
    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.method === "Page.javascriptDialogOpening" && msg.params?.type === "beforeunload" && !closing && !finishingAction) {
          ws.send(
            JSON.stringify({
              id: seq++,
              method: "Page.handleJavaScriptDialog",
              params: { accept: false }
            })
          );
          broadcastSse({ type: "confirm-exit" });
        }
      } catch {
      }
    });
    ws.addEventListener("close", () => {
      if (cdpWs === ws) cdpWs = null;
    });
    ws.addEventListener("error", () => {
    });
  } catch {
  }
}
function broadcastSse(event) {
  const frame = `data: ${JSON.stringify(event)}

`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}
function removeOwnActiveLock() {
  try {
    if (!existsSync2(activePopupFile)) return;
    const raw = JSON.parse(readFileSync2(activePopupFile, "utf8"));
    if (raw.pid === process.pid) {
      unlinkSync2(activePopupFile);
    }
  } catch {
  }
}
function shutdown(exitCode = 0) {
  if (closing) return;
  closing = true;
  if (idleTimer) clearTimeout(idleTimer);
  removeOwnActiveLock();
  try {
    cdpWs?.close();
  } catch {
  }
  cdpWs = null;
  for (const client of sseClients) {
    try {
      client.end();
    } catch {
    }
  }
  sseClients.clear();
  try {
    httpServer.close();
  } catch {
  }
  setTimeout(() => process.exit(exitCode), 150);
}
function bumpIdleTimer() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => shutdown(0), 30 * 60 * 1e3);
}
var httpServer = createServer(async (req, res) => {
  bumpIdleTimer();
  const urlObj = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = urlObj.pathname;
  try {
    if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      const html = readFileSync2(appHtmlPath, "utf8").replace(
        "<title>AgyQuickSketch</title>",
        `<title>${titleMarker}</title>`
      );
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store"
      });
      res.end(html);
      return;
    }
    if (req.method === "GET" && pathname === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive"
      });
      res.write(": ok\n\n");
      sseClients.add(res);
      req.on("close", () => {
        sseClients.delete(res);
      });
      if (pendingIncoming) {
        const settings = readSettings(args.dataDir);
        res.write(
          `data: ${JSON.stringify({
            type: "incoming-launch",
            launchId: pendingIncoming.launchId,
            autoPaste: pendingIncoming.autoPaste && settings.autoPasteOnCtrlShiftV,
            initialSlides: pendingIncoming.initialSlides
          })}

`
        );
      }
      return;
    }
    if (req.method === "POST" && pathname === "/api/incoming-launch") {
      if (closing || finishingAction) {
        sendJson(res, 409, { ok: false, error: "Popup closing" });
        return;
      }
      const body = await readJsonBody(req);
      if (body.token !== token) {
        sendJson(res, 403, { ok: false, error: "Invalid token" });
        return;
      }
      const inSlides = Array.isArray(body.initialSlides) ? body.initialSlides : [];
      const inPrev = typeof body.prevHwnd === "string" && body.prevHwnd ? body.prevHwnd : currentPrevHwnd;
      const inAuto = typeof body.autoPaste === "boolean" ? body.autoPaste : currentAutoPaste;
      const launchId = randomBytes2(4).toString("hex");
      pendingIncoming = {
        launchId,
        prevHwnd: inPrev,
        autoPaste: inAuto,
        initialSlides: inSlides
      };
      pinPopupAlwaysOnTopWin(titleMarker, inPrev);
      const settings = readSettings(args.dataDir);
      broadcastSse({
        type: "incoming-launch",
        launchId,
        autoPaste: inAuto && settings.autoPasteOnCtrlShiftV,
        initialSlides: inSlides
      });
      sendJson(res, 200, { ok: true, launchId });
      return;
    }
    if (req.method === "POST" && pathname === "/api/incoming-commit") {
      const body = await readJsonBody(req);
      const launchId = typeof body.launchId === "string" ? body.launchId : "";
      const accepted = Boolean(body.accepted);
      if (pendingIncoming && (!launchId || pendingIncoming.launchId === launchId)) {
        if (accepted) {
          currentPrevHwnd = pendingIncoming.prevHwnd;
          currentAutoPaste = pendingIncoming.autoPaste;
          initialSlides.length = 0;
          initialSlides.push(...pendingIncoming.initialSlides);
          initialDataUrl = initialSlides[0]?.dataUrl ?? null;
          initialFileName = initialSlides[0]?.fileName ?? null;
        }
        pendingIncoming = null;
      }
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && pathname === "/api/init") {
      const settings = readSettings(args.dataDir);
      const batchCount = listBatchImages(args.dataDir).length;
      sendJson(res, 200, {
        ok: true,
        mode: "popup",
        titleMarker,
        autoPaste: currentAutoPaste && settings.autoPasteOnCtrlShiftV,
        initialDataUrl,
        initialFileName,
        initialSlides,
        batchCount,
        settings
      });
      return;
    }
    if (req.method === "GET" && pathname === "/api/batch-images") {
      sendJson(res, 200, { items: listBatchImages(args.dataDir) });
      return;
    }
    if (req.method === "POST" && pathname === "/api/clear-batch") {
      clearBatchQueue(args.dataDir);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && pathname === "/api/clipboard-image") {
      const clip = await readOsClipboardImage();
      sendJson(res, 200, clip);
      return;
    }
    if (req.method === "GET" && pathname === "/api/chat-images") {
      sendJson(res, 200, { items: listChatUploadedImages(12) });
      return;
    }
    if (req.method === "GET" && pathname === "/api/recent-sketches") {
      sendJson(res, 200, { items: listRecentSketches(sketchesDir, 8) });
      return;
    }
    if (req.method === "POST" && pathname === "/api/load-file") {
      const body = await readJsonBody(req);
      const p = typeof body.path === "string" ? body.path : "";
      sendJson(res, 200, loadImageFromDisk(p));
      return;
    }
    if (req.method === "POST" && pathname === "/api/settings") {
      const body = await readJsonBody(req);
      const patch = {};
      if (typeof body.preferOnTopPopup === "boolean") {
        patch.preferOnTopPopup = body.preferOnTopPopup;
      }
      if (typeof body.autoPasteOnCtrlShiftV === "boolean") {
        patch.autoPasteOnCtrlShiftV = body.autoPasteOnCtrlShiftV;
      }
      if (typeof body.warnOnUnsavedExit === "boolean") {
        patch.warnOnUnsavedExit = body.warnOnUnsavedExit;
      }
      const next = writeSettings(args.dataDir, patch);
      sendJson(res, 200, { ok: true, settings: next });
      return;
    }
    if (req.method === "POST" && pathname === "/api/copy") {
      const body = await readJsonBody(req);
      const imageBase64 = typeof body.imageBase64 === "string" ? body.imageBase64 : "";
      const buf = stripDataUrlPrefix(imageBase64);
      const saved = savePngBuffer(sketchesDir, buf);
      await copyPngFileToClipboard(saved.filePath, args.dataDir);
      sendJson(res, 200, { ok: true, filePath: saved.filePath, resourceUri: saved.resourceUri });
      return;
    }
    if (req.method === "POST" && pathname === "/api/done") {
      const body = await readJsonBody(req);
      const rawList = Array.isArray(body.images) ? body.images.filter((x) => typeof x === "string" && x.length > 0) : typeof body.imageBase64 === "string" && body.imageBase64 ? [body.imageBase64] : [];
      const shouldPaste = Boolean(body.autoPaste);
      if (rawList.length === 0) {
        sendJson(res, 400, { ok: false, error: "No images to save." });
        return;
      }
      const savedItems = [];
      for (const item of rawList) {
        const buf = stripDataUrlPrefix(item);
        if (buf.length > 0) {
          savedItems.push(savePngBuffer(sketchesDir, buf));
        }
      }
      const filePaths = savedItems.map((s) => s.filePath);
      if (filePaths.length === 0) {
        sendJson(res, 400, { ok: false, error: "No valid images to save." });
        return;
      }
      finishingAction = true;
      if (!shouldPaste) {
        await copyPngFileToClipboard(filePaths[filePaths.length - 1], args.dataDir);
      }
      clearBatchQueue(args.dataDir);
      sendJson(res, 200, {
        ok: true,
        count: savedItems.length,
        filePath: filePaths[0] ?? null,
        filePaths
      });
      setTimeout(async () => {
        try {
          await restoreFocusAndPasteFilesWin(currentPrevHwnd, filePaths, shouldPaste, [], titleMarker);
        } catch {
        }
        shutdown(0);
      }, 90);
      return;
    }
    if (req.method === "POST" && pathname === "/api/discard-originals") {
      const body = await readJsonBody(req);
      const rawList = Array.isArray(body.images) ? body.images.filter((x) => typeof x === "string" && x.length > 0) : [];
      const shouldPaste = Boolean(body.autoPaste);
      const tempFiles = [];
      for (let i = 0; i < rawList.length; i++) {
        const buf = stripDataUrlPrefix(rawList[i]);
        if (buf.length > 0) {
          const tmp = join2(
            tmpdir2(),
            `agy-fast-sketch-orig-${randomBytes2(3).toString("hex")}-${i}.png`
          );
          writeFileSync2(tmp, buf);
          tempFiles.push(tmp);
        }
      }
      finishingAction = true;
      if (!shouldPaste && tempFiles.length > 0) {
        await copyPngFileToClipboard(tempFiles[0], args.dataDir);
      }
      clearBatchQueue(args.dataDir);
      sendJson(res, 200, { ok: true, count: tempFiles.length });
      setTimeout(async () => {
        try {
          await restoreFocusAndPasteFilesWin(
            currentPrevHwnd,
            tempFiles,
            shouldPaste,
            tempFiles,
            titleMarker
          );
        } catch {
        }
        shutdown(0);
      }, 90);
      return;
    }
    if (req.method === "POST" && pathname === "/api/cancel") {
      finishingAction = true;
      sendJson(res, 200, { ok: true });
      setTimeout(async () => {
        try {
          await restoreFocusAndPasteFilesWin(currentPrevHwnd, [], false, [], titleMarker);
        } catch {
        }
        shutdown(0);
      }, 60);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
httpServer.listen(0, "127.0.0.1", () => {
  bumpIdleTimer();
  const addr = httpServer.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  try {
    writeFileSync2(
      activePopupFile,
      JSON.stringify({ pid: process.pid, port, token, titleMarker }),
      "utf8"
    );
  } catch {
  }
  const popupUrl = `http://127.0.0.1:${port}/?mode=popup&token=${token}`;
  const bin = findChromiumAppBinary();
  if (!bin) {
    console.error("AgyQuickSketch: No Chrome/Edge/Brave binary found for floating popup.");
    shutdown(1);
    return;
  }
  const devToolsPortFile = join2(profileDir, "DevToolsActivePort");
  try {
    if (existsSync2(devToolsPortFile)) unlinkSync2(devToolsPortFile);
  } catch {
  }
  const browserArgs = [
    `--app=${popupUrl}`,
    `--user-data-dir=${profileDir}`,
    "--remote-debugging-port=0",
    "--window-size=980,700",
    "--new-window",
    "--no-first-run",
    "--no-default-browser-check"
  ];
  browserProc = spawn(bin, browserArgs, {
    stdio: "ignore",
    windowsHide: false
  });
  void attachPopupCloseInterceptor(devToolsPortFile, port);
  pinPopupAlwaysOnTopWin(titleMarker, currentPrevHwnd);
  browserProc.on("exit", () => {
    if (!closing && !finishingAction) {
      setTimeout(() => {
        if (!closing && !finishingAction) shutdown(0);
      }, 450);
    }
  });
});
