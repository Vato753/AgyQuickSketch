import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearBatchQueue,
  copyPngFileToClipboard,
  execFileAsync,
  findChromiumAppBinary,
  getPowerShellExe,
  listBatchImages,
  listChatUploadedImages,
  listRecentSketches,
  loadImageFromDisk,
  markSelfClipboardCopy,
  parseDataDir,
  readOsClipboardImage,
  readSettings,
  savePngBuffer,
  stripDataUrlPrefix,
  writeSettings,
} from "./shared.js";

interface PopupArgs {
  dataDir: string;
  sourceImage: string | null;
  deleteSource: boolean;
  fromClipboard: boolean;
  fromBatch: boolean;
  autoPaste: boolean;
  prevHwnd: string | null;
}

function parseArgs(): PopupArgs {
  const dataDir = parseDataDir(process.argv);
  let sourceImage: string | null = null;
  let deleteSource = false;
  let fromClipboard = false;
  let fromBatch = false;
  let autoPaste = false;
  let prevHwnd: string | null = null;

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

async function getForegroundHwndWin(): Promise<string | null> {
  if (process.platform !== "win32") return null;
  try {
    const ps =
      'Add-Type -Name U -Namespace W -MemberDefinition \'[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();\'; [W.U]::GetForegroundWindow().ToInt64()';
    const { stdout } = await execFileAsync(
      getPowerShellExe(),
      ["-NoProfile", "-InputFormat", "None", "-WindowStyle", "Hidden", "-Command", ps],
      {
        windowsHide: true,
        timeout: 3000,
      }
    );
    const val = stdout.trim();
    return /^\d+$/.test(val) && val !== "0" ? val : null;
  } catch {
    return null;
  }
}

function pinPopupAlwaysOnTopWin(titleMarker: string, prevHwnd: string | null): void {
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
  execFile(
    getPowerShellExe(),
    ["-NoProfile", "-InputFormat", "None", "-WindowStyle", "Hidden", "-Command", ps],
    {
      env: {
        ...process.env,
        AGY_POPUP_MARKER: titleMarker,
        AGY_PREV_HWND: prevHwnd || "0",
      },
      windowsHide: true,
      timeout: 15000,
    },
    () => {
      // Fire-and-forget; ignore errors
    }
  );
}

async function restoreFocusAndPasteFilesWin(
  prevHwnd: string | null,
  filePaths: string[],
  shouldPaste: boolean,
  cleanupPaths: string[] = [],
  popupTitleMarker = ""
): Promise<void> {
  if (process.platform !== "win32") return;
  markSelfClipboardCopy(args.dataDir);
  const manifestPath = join(tmpdir(), `agy-fast-sketch-paste-${randomBytes(4).toString("hex")}.json`);
  writeFileSync(manifestPath, JSON.stringify(filePaths), "utf8");
  const selfCopyPath = join(args.dataDir, "last-self-copy.txt");
  const pasteLogPath = join(args.dataDir, "last-paste.log");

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
          AGY_PASTE_LOG: pasteLogPath,
        },
        windowsHide: true,
        timeout: Math.max(12000, filePaths.length * 1400 + 6000),
      }
    );
  } finally {
    markSelfClipboardCopy(args.dataDir);
    for (const p of [manifestPath, ...cleanupPaths]) {
      if (existsSync(p)) {
        try {
          unlinkSync(p);
        } catch {
          // Ignore cleanup error
        }
      }
    }
  }
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on("data", (c: Buffer) => {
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
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const args = parseArgs();
const sketchesDir = join(args.dataDir, "sketches");
const profileDir = join(args.dataDir, "popup-profile");
const activePopupFile = join(args.dataDir, "active-popup.json");
mkdirSync(sketchesDir, { recursive: true });
mkdirSync(profileDir, { recursive: true });

const distDir = dirname(fileURLToPath(import.meta.url));
const appHtmlPath = process.env.AGY_FAST_SKETCH_HTML || join(distDir, "app.html");
const token = randomBytes(4).toString("hex");
const titleMarker = `AgyQuickSketch [${token}]`;

// Capture foreground window before opening popup if caller didn't pass one
let currentPrevHwnd = args.prevHwnd || (await getForegroundHwndWin());
let currentAutoPaste = args.autoPaste;

interface InitialSlidePayload {
  id: string;
  fileName: string;
  dataUrl: string;
  alreadyPasted: boolean;
}

const initialSlides: InitialSlidePayload[] = [];
if (args.sourceImage) {
  const loaded = loadImageFromDisk(args.sourceImage);
  if (loaded.ok && loaded.dataUrl) {
    initialSlides.push({
      id: "init-0",
      fileName: loaded.fileName || "image.png",
      dataUrl: loaded.dataUrl,
      alreadyPasted: false,
    });
  }
  if (args.deleteSource && existsSync(args.sourceImage)) {
    try {
      unlinkSync(args.sourceImage);
    } catch {
      // Ignore cleanup error
    }
  }
} else if (args.fromBatch) {
  const batch = listBatchImages(args.dataDir);
  for (const item of batch) {
    initialSlides.push({
      id: item.id,
      fileName: item.fileName,
      dataUrl: item.dataUrl,
      alreadyPasted: item.alreadyPasted,
    });
  }
  if (initialSlides.length === 0) {
    const clip = await readOsClipboardImage();
    if (clip.ok && clip.dataUrl) {
      initialSlides.push({
        id: "clip-0",
        fileName: clip.fileName || "clipboard.png",
        dataUrl: clip.dataUrl,
        alreadyPasted: false,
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
      alreadyPasted: false,
    });
  }
}

let initialDataUrl = initialSlides[0]?.dataUrl ?? null;
let initialFileName = initialSlides[0]?.fileName ?? null;

interface ActivePopupLock {
  pid: number;
  port: number;
  token: string;
  titleMarker: string;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function tryHandOffToExistingPopup(payload: {
  token?: string;
  prevHwnd: string | null;
  autoPaste: boolean;
  initialSlides: InitialSlidePayload[];
}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!existsSync(activePopupFile)) {
      resolve(false);
      return;
    }
    let lock: ActivePopupLock | null = null;
    try {
      lock = JSON.parse(readFileSync(activePopupFile, "utf8")) as ActivePopupLock;
    } catch {
      resolve(false);
      return;
    }
    if (!lock || !isPidAlive(lock.pid) || !lock.port || !lock.token) {
      try {
        unlinkSync(activePopupFile);
      } catch {
        // Ignore
      }
      resolve(false);
      return;
    }

    const body = JSON.stringify({
      token: lock.token,
      prevHwnd: payload.prevHwnd,
      autoPaste: payload.autoPaste,
      initialSlides: payload.initialSlides,
    });
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: lock.port,
        path: "/api/incoming-launch",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
        timeout: 1800,
      },
      (resp) => {
        resp.resume();
        resolve(resp.statusCode === 200);
      }
    );
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
    req.write(body);
    req.end();
  });
}

if (
  await tryHandOffToExistingPopup({
    prevHwnd: currentPrevHwnd,
    autoPaste: currentAutoPaste,
    initialSlides,
  })
) {
  process.exit(0);
}

interface IncomingLaunchRecord {
  launchId: string;
  prevHwnd: string | null;
  autoPaste: boolean;
  initialSlides: InitialSlidePayload[];
}

let browserProc: ReturnType<typeof spawn> | null = null;
let closing = false;
let finishingAction = false;
let idleTimer: NodeJS.Timeout | null = null;
let pendingIncoming: IncomingLaunchRecord | null = null;
let cdpWs: { close: () => void } | null = null;
const sseClients = new Set<ServerResponse>();

async function attachPopupCloseInterceptor(devToolsPortFile: string, appPort: number): Promise<void> {
  type MinimalWs = {
    addEventListener: (type: string, fn: (ev: { data?: unknown }) => void) => void;
    send: (data: string) => void;
    close: () => void;
  };
  const WsCtor = (globalThis as { WebSocket?: new (url: string) => MinimalWs }).WebSocket;
  if (!WsCtor) return;

  let cdpPort = 0;
  for (let i = 0; i < 40; i++) {
    if (closing || finishingAction) return;
    try {
      if (existsSync(devToolsPortFile)) {
        const firstLine = readFileSync(devToolsPortFile, "utf8").trim().split(/\r?\n/)[0]?.trim() || "";
        if (/^\d+$/.test(firstLine)) {
          cdpPort = Number(firstLine);
          if (cdpPort > 0) break;
        }
      }
    } catch {
      // Ignore transient read errors while Chromium writes DevToolsActivePort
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
        const targets = (await resp.json()) as Array<{
          type?: string;
          url?: string;
          webSocketDebuggerUrl?: string;
        }>;
        const exact = targets.find(
          (t) =>
            t.type === "page" &&
            typeof t.url === "string" &&
            t.url.startsWith(`http://127.0.0.1:${appPort}`) &&
            t.webSocketDebuggerUrl
        );
        const fallback = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        wsUrl = exact?.webSocketDebuggerUrl || fallback?.webSocketDebuggerUrl || "";
        if (wsUrl) break;
      }
    } catch {
      // Ignore while DevTools endpoint comes up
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
        // Ignore
      }
    });
    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          method?: string;
          params?: { type?: string };
        };
        if (
          msg.method === "Page.javascriptDialogOpening" &&
          msg.params?.type === "beforeunload" &&
          !closing &&
          !finishingAction
        ) {
          ws.send(
            JSON.stringify({
              id: seq++,
              method: "Page.handleJavaScriptDialog",
              params: { accept: false },
            })
          );
          broadcastSse({ type: "confirm-exit" });
        }
      } catch {
        // Ignore
      }
    });
    ws.addEventListener("close", () => {
      if (cdpWs === ws) cdpWs = null;
    });
    ws.addEventListener("error", () => {
      // Ignore
    });
  } catch {
    // Ignore; Chromium native beforeunload still protects as fallback
  }
}

function broadcastSse(event: unknown): void {
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

function removeOwnActiveLock(): void {
  try {
    if (!existsSync(activePopupFile)) return;
    const raw = JSON.parse(readFileSync(activePopupFile, "utf8")) as Partial<ActivePopupLock>;
    if (raw.pid === process.pid) {
      unlinkSync(activePopupFile);
    }
  } catch {
    // Ignore
  }
}

function shutdown(exitCode = 0): void {
  if (closing) return;
  closing = true;
  if (idleTimer) clearTimeout(idleTimer);
  removeOwnActiveLock();
  try {
    cdpWs?.close();
  } catch {
    // Ignore
  }
  cdpWs = null;
  for (const client of sseClients) {
    try {
      client.end();
    } catch {
      // Ignore
    }
  }
  sseClients.clear();
  try {
    httpServer.close();
  } catch {
    // Ignore
  }
  setTimeout(() => process.exit(exitCode), 150);
}

function bumpIdleTimer(): void {
  if (idleTimer) clearTimeout(idleTimer);
  // Safety auto-exit after 30 minutes of total inactivity
  idleTimer = setTimeout(() => shutdown(0), 30 * 60 * 1000);
}

const httpServer = createServer(async (req, res) => {
  bumpIdleTimer();
  const urlObj = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = urlObj.pathname;

  try {
    if (req.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      const html = readFileSync(appHtmlPath, "utf8").replace(
        "<title>AgyQuickSketch</title>",
        `<title>${titleMarker}</title>`
      );
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(html);
      return;
    }

    if (req.method === "GET" && pathname === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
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
            initialSlides: pendingIncoming.initialSlides,
          })}\n\n`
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
      const inSlides = Array.isArray(body.initialSlides)
        ? (body.initialSlides as InitialSlidePayload[])
        : [];
      const inPrev = typeof body.prevHwnd === "string" && body.prevHwnd ? body.prevHwnd : currentPrevHwnd;
      const inAuto = typeof body.autoPaste === "boolean" ? body.autoPaste : currentAutoPaste;
      const launchId = randomBytes(4).toString("hex");
      pendingIncoming = {
        launchId,
        prevHwnd: inPrev,
        autoPaste: inAuto,
        initialSlides: inSlides,
      };
      pinPopupAlwaysOnTopWin(titleMarker, inPrev);
      const settings = readSettings(args.dataDir);
      broadcastSse({
        type: "incoming-launch",
        launchId,
        autoPaste: inAuto && settings.autoPasteOnCtrlShiftV,
        initialSlides: inSlides,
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
        settings,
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
      const patch: Record<string, boolean> = {};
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
      const rawList = Array.isArray(body.images)
        ? (body.images as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0)
        : typeof body.imageBase64 === "string" && body.imageBase64
          ? [body.imageBase64]
          : [];
      const shouldPaste = Boolean(body.autoPaste);

      if (rawList.length === 0) {
        sendJson(res, 400, { ok: false, error: "No images to save." });
        return;
      }

      const savedItems: Array<{ filePath: string; resourceUri: string }> = [];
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
        filePaths,
      });

      // Give browser window a tick to close itself, then restore AGY focus and paste all images
      setTimeout(async () => {
        try {
          await restoreFocusAndPasteFilesWin(currentPrevHwnd, filePaths, shouldPaste, [], titleMarker);
        } catch {
          // Ignore paste/focus errors
        }
        shutdown(0);
      }, 90);
      return;
    }

    if (req.method === "POST" && pathname === "/api/discard-originals") {
      const body = await readJsonBody(req);
      const rawList = Array.isArray(body.images)
        ? (body.images as unknown[]).filter((x): x is string => typeof x === "string" && x.length > 0)
        : [];
      const shouldPaste = Boolean(body.autoPaste);
      const tempFiles: string[] = [];
      for (let i = 0; i < rawList.length; i++) {
        const buf = stripDataUrlPrefix(rawList[i]);
        if (buf.length > 0) {
          const tmp = join(
            tmpdir(),
            `agy-fast-sketch-orig-${randomBytes(3).toString("hex")}-${i}.png`
          );
          writeFileSync(tmp, buf);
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
          // Ignore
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
          // Ignore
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
    writeFileSync(
      activePopupFile,
      JSON.stringify({ pid: process.pid, port, token, titleMarker }),
      "utf8"
    );
  } catch {
    // Ignore
  }
  const popupUrl = `http://127.0.0.1:${port}/?mode=popup&token=${token}`;

  const bin = findChromiumAppBinary();
  if (!bin) {
    console.error("AgyQuickSketch: No Chrome/Edge/Brave binary found for floating popup.");
    shutdown(1);
    return;
  }

  const devToolsPortFile = join(profileDir, "DevToolsActivePort");
  try {
    if (existsSync(devToolsPortFile)) unlinkSync(devToolsPortFile);
  } catch {
    // Ignore
  }

  const browserArgs = [
    `--app=${popupUrl}`,
    `--user-data-dir=${profileDir}`,
    "--remote-debugging-port=0",
    "--window-size=980,700",
    "--new-window",
    "--no-first-run",
    "--no-default-browser-check",
  ];

  browserProc = spawn(bin, browserArgs, {
    stdio: "ignore",
    windowsHide: false,
  });

  // Intercept Chromium beforeunload dialogs on OS X/Alt+F4 so the custom HTML modal handles unsaved exits
  void attachPopupCloseInterceptor(devToolsPortFile, port);

  // Bring popup to front centered over the previous foreground window (AGY), then release topmost
  pinPopupAlwaysOnTopWin(titleMarker, currentPrevHwnd);

  browserProc.on("exit", () => {
    if (!closing && !finishingAction) {
      // Wait briefly in case an action request is just arriving
      setTimeout(() => {
        if (!closing && !finishingAction) shutdown(0);
      }, 450);
    }
  });
});
