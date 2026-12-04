# AgyQuickSketch Windows Hotkey, Floating Edit Button & System Tray Daemon
# - Ctrl+Shift+V: if clipboard contains an image, intercepts paste and opens
#   the floating AgyQuickSketch popup with that image loaded.
#   If clipboard contains plain text, passes Ctrl+Shift+V through untouched!
# - Ctrl+Alt+S: always opens AgyQuickSketch popup over the active window.
# - Floating icon button: sleek non-focus-stealing Material button over
#   Antigravity (configurable via tray menu: Auto-Show 6s / Always Pinned / Off;
#   draggable to remember position).

param(
  [string]$PluginRoot = (Split-Path -Parent $PSScriptRoot),
  [string]$DataDir = (Join-Path $env:USERPROFILE ".gemini\antigravity\plugin_data\agy-fast-sketch")
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

# Single-instance mutex so we never spawn duplicate tray icons/hooks
$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Global\AGYFastSketchHotkeyDaemon", [ref]$createdNew)
if (-not $createdNew) {
  exit 0
}

$popupScript = Join-Path $PluginRoot "dist\popup.mjs"
$settingsPath = Join-Path $DataDir "settings.json"
$batchDir = Join-Path $DataDir "batch-queue"
$selfCopyMarkerPath = Join-Path $DataDir "last-self-copy.txt"
$pidFile = Join-Path $DataDir "hotkey-daemon.pid"
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
New-Item -ItemType Directory -Force -Path $batchDir | Out-Null
Set-Content -Path $pidFile -Value $PID -Encoding ASCII

$nodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
if (-not $nodeExe) { $nodeExe = "node" }

function Read-SketchSettings {
  $defaults = @{
    preferOnTopPopup = $true
    autoPasteOnCtrlShiftV = $true
    floatingPillMode = "pinned"
    pillOffsetX = 0
    pillOffsetY = -68
    warnOnUnsavedExit = $true
  }
  if (Test-Path $settingsPath) {
    try {
      $json = Get-Content $settingsPath -Raw | ConvertFrom-Json
      if ($null -ne $json.preferOnTopPopup) { $defaults.preferOnTopPopup = [bool]$json.preferOnTopPopup }
      if ($null -ne $json.autoPasteOnCtrlShiftV) { $defaults.autoPasteOnCtrlShiftV = [bool]$json.autoPasteOnCtrlShiftV }
      if ($json.floatingPillMode -in @("toast", "pinned", "off")) { $defaults.floatingPillMode = [string]$json.floatingPillMode }
      if ($null -ne $json.pillOffsetX) { $defaults.pillOffsetX = [int]$json.pillOffsetX }
      if ($null -ne $json.pillOffsetY) { $defaults.pillOffsetY = [int]$json.pillOffsetY }
      if ($null -ne $json.warnOnUnsavedExit) { $defaults.warnOnUnsavedExit = [bool]$json.warnOnUnsavedExit }
    } catch {}
  }
  return $defaults
}

function Write-SketchSettings($cfg) {
  New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
  ($cfg | ConvertTo-Json -Depth 3) | Set-Content -Path $settingsPath -Encoding UTF8
}

function Is-RecentSelfCopy {
  if (-not (Test-Path $selfCopyMarkerPath)) { return $false }
  try {
    $ageSec = ((Get-Date) - (Get-Item $selfCopyMarkerPath).LastWriteTime).TotalSeconds
    return ($ageSec -ge -1 -and $ageSec -lt 4.0)
  } catch {
    return $false
  }
}

function Prune-BatchQueue {
  if (-not (Test-Path $batchDir)) { return @() }
  $cutoff = (Get-Date).AddMinutes(-15)
  $files = @(Get-ChildItem -Path $batchDir -Filter "*.png" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime)
  $kept = New-Object System.Collections.ArrayList
  foreach ($f in $files) {
    if ($f.LastWriteTime -lt $cutoff) {
      Remove-Item $f.FullName -Force -ErrorAction SilentlyContinue
      Remove-Item ($f.FullName -replace '\.png$', '.json') -Force -ErrorAction SilentlyContinue
    } else {
      [void]$kept.Add($f)
    }
  }
  while ($kept.Count -gt 12) {
    $old = $kept[0]
    Remove-Item $old.FullName -Force -ErrorAction SilentlyContinue
    Remove-Item ($old.FullName -replace '\.png$', '.json') -Force -ErrorAction SilentlyContinue
    $kept.RemoveAt(0)
  }
  return @($kept)
}

function Get-BatchCount {
  return (Prune-BatchQueue).Count
}

function Clear-BatchQueue {
  if (-not (Test-Path $batchDir)) { return }
  Get-ChildItem -Path $batchDir -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}

function Capture-ClipboardToBatch([bool]$MarkPasted) {
  if (Is-RecentSelfCopy) { return (Get-BatchCount) }
  if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) { return (Get-BatchCount) }
  $img = $null
  $ms = $null
  $sha = $null
  try {
    $img = [System.Windows.Forms.Clipboard]::GetImage()
    if ($null -eq $img) { return (Get-BatchCount) }
    $ms = New-Object System.IO.MemoryStream
    $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $bytes = $ms.ToArray()
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $hashBytes = $sha.ComputeHash($bytes)
    $hash8 = ([BitConverter]::ToString($hashBytes) -replace '-', '').Substring(0, 8).ToLowerInvariant()

    $existing = Get-ChildItem -Path $batchDir -Filter ("*_" + $hash8 + ".png") -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -ne $existing) {
      if ($MarkPasted) {
        $metaPath = $existing.FullName -replace '\.png$', '.json'
        '{"pasted":true}' | Set-Content -Path $metaPath -Encoding UTF8
      }
      return (Get-BatchCount)
    }

    $stamp = [DateTime]::UtcNow.Ticks
    $pngPath = Join-Path $batchDir ("{0}_{1}.png" -f $stamp, $hash8)
    $metaPath = $pngPath -replace '\.png$', '.json'
    [System.IO.File]::WriteAllBytes($pngPath, $bytes)
    $metaVal = if ($MarkPasted) { '{"pasted":true}' } else { '{"pasted":false}' }
    $metaVal | Set-Content -Path $metaPath -Encoding UTF8
  } catch {
    # Ignore transient clipboard lock errors
  } finally {
    if ($null -ne $sha) { $sha.Dispose() }
    if ($null -ne $ms) { $ms.Dispose() }
    if ($null -ne $img) { $img.Dispose() }
  }
  return (Get-BatchCount)
}

Add-Type -ReferencedAssemblies "System.Windows.Forms", "System.Drawing" -TypeDefinition @"
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public class AgyKeyboardHook {
  public const int WH_KEYBOARD_LL = 13;
  public const int WM_KEYDOWN = 0x0100;
  public const int WM_SYSKEYDOWN = 0x0104;
  public const int VK_V = 0x56;
  public const int VK_S = 0x53;
  public const int VK_CONTROL = 0x11;
  public const int VK_SHIFT = 0x10;
  public const int VK_MENU = 0x12;

  public const uint CF_BITMAP = 2;
  public const uint CF_DIB = 8;

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left, Top, Right, Bottom;
  }

  public delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc lpfn, IntPtr hMod, uint dwThreadId);

  [DllImport("user32.dll", SetLastError = true)]
  [return: MarshalAs(UnmanagedType.Bool)]
  public static extern bool UnhookWindowsHookEx(IntPtr hhk);

  [DllImport("user32.dll")]
  public static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

  [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
  public static extern IntPtr GetModuleHandle(string lpModuleName);

  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);

  [DllImport("user32.dll")]
  public static extern bool IsClipboardFormatAvailable(uint format);

  [DllImport("user32.dll")]
  public static extern uint GetClipboardSequenceNumber();

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern bool AllowSetForegroundWindow(int dwProcessId);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);

  public static long FindAntigravityHwnd() {
    long found = 0;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      if (IsAntigravityWindow(h)) {
        found = h.ToInt64();
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static IntPtr HookHandle = IntPtr.Zero;
  public static LowLevelKeyboardProc KeepAliveDelegate;
  public static ConcurrentQueue<Tuple<string, long>> Queue = new ConcurrentQueue<Tuple<string, long>>();
  private static long lastTriggerTicks = 0;
  private static long lastPasteObsTicks = 0;

  private static bool IsDown(int vk) {
    return (GetAsyncKeyState(vk) & 0x8000) != 0;
  }

  public static bool HasClipboardImage() {
    return IsClipboardFormatAvailable(CF_BITMAP) || IsClipboardFormatAvailable(CF_DIB);
  }

  public static bool IsAntigravityWindow(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero || IsIconic(hWnd)) return false;
    try {
      StringBuilder sb = new StringBuilder(512);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString();
      if (title.IndexOf("AgyQuickSketch", StringComparison.OrdinalIgnoreCase) >= 0 ||
          title.IndexOf("AGYFastSketch", StringComparison.OrdinalIgnoreCase) >= 0) {
        return false;
      }
      if (title.IndexOf("Antigravity", StringComparison.OrdinalIgnoreCase) >= 0) {
        return true;
      }
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      if (pid > 0) {
        using (Process p = Process.GetProcessById((int)pid)) {
          string pn = p.ProcessName ?? "";
          if (pn.IndexOf("antigravity", StringComparison.OrdinalIgnoreCase) >= 0) {
            return true;
          }
        }
      }
    } catch {
      // Ignore transient process/window errors
    }
    return false;
  }

  public static void Install() {
    KeepAliveDelegate = new LowLevelKeyboardProc(HookCallback);
    using (Process curProcess = Process.GetCurrentProcess())
    using (ProcessModule curModule = curProcess.MainModule) {
      HookHandle = SetWindowsHookEx(WH_KEYBOARD_LL, KeepAliveDelegate, GetModuleHandle(curModule.ModuleName), 0);
    }
  }

  public static void Uninstall() {
    if (HookHandle != IntPtr.Zero) {
      UnhookWindowsHookEx(HookHandle);
      HookHandle = IntPtr.Zero;
    }
  }

  private static IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam) {
    if (nCode >= 0 && (wParam == (IntPtr)WM_KEYDOWN || wParam == (IntPtr)WM_SYSKEYDOWN)) {
      int vkCode = Marshal.ReadInt32(lParam);
      bool ctrl = IsDown(VK_CONTROL);
      bool shift = IsDown(VK_SHIFT);
      bool alt = IsDown(VK_MENU);

      long nowTicks = DateTime.UtcNow.Ticks;
      bool debounced = (nowTicks - lastTriggerTicks) < TimeSpan.FromMilliseconds(450).Ticks;

      // Ctrl+Shift+V: intercept ONLY if clipboard holds an image (bitmap/DIB)
      if (vkCode == VK_V && ctrl && shift && !alt) {
        if (HasClipboardImage()) {
          if (!debounced) {
            lastTriggerTicks = nowTicks;
            long fg = GetForegroundWindow().ToInt64();
            Queue.Enqueue(Tuple.Create("ctrl_shift_v", fg));
          }
          return (IntPtr)1;
        }
      }

      // Ctrl+Alt+S: always open AGYFastSketch floating popup
      if (vkCode == VK_S && ctrl && alt && !shift) {
        if (!debounced) {
          lastTriggerTicks = nowTicks;
          long fg = GetForegroundWindow().ToInt64();
          Queue.Enqueue(Tuple.Create("ctrl_alt_s", fg));
        }
        return (IntPtr)1;
      }

      // Plain Ctrl+V with image on clipboard: NEVER block, just notify floating Sketch button
      if (vkCode == VK_V && ctrl && !shift && !alt) {
        if (HasClipboardImage()) {
          if ((nowTicks - lastPasteObsTicks) > TimeSpan.FromMilliseconds(350).Ticks) {
            lastPasteObsTicks = nowTicks;
            long fg = GetForegroundWindow().ToInt64();
            Queue.Enqueue(Tuple.Create("ctrl_v_image", fg));
          }
        }
      }
    }
    return CallNextHookEx(HookHandle, nCode, wParam, lParam);
  }
}

public class AgySketchPill : Form {
  private const int WS_EX_TOOLWINDOW = 0x00000080;
  private const int WS_EX_TOPMOST = 0x00000008;
  private const int WS_EX_NOACTIVATE = 0x08000000;
  private const int WM_MOUSEACTIVATE = 0x0021;
  private const int MA_NOACTIVATE = 3;
  private const uint SWP_NOACTIVATE = 0x0010;
  private const uint SWP_SHOWWINDOW = 0x0040;

  [DllImport("user32.dll")]
  private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  [DllImport("user32.dll")]
  private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  public ConcurrentQueue<string> Actions = new ConcurrentQueue<string>();
  public bool IsShown = false;
  public bool IsHovered = false;
  public bool IsDragging = false;
  public long TargetHwnd = 0;
  public int BatchCount = 0;

  private bool mouseDown = false;
  private bool didDrag = false;
  private Point mouseDownScreen;
  private Point formStartPos;

  public AgySketchPill() {
    this.FormBorderStyle = FormBorderStyle.None;
    this.ShowInTaskbar = false;
    this.TopMost = true;
    this.StartPosition = FormStartPosition.Manual;
    this.Size = new Size(34, 30);
    this.DoubleBuffered = true;
    this.BackColor = Color.FromArgb(28, 29, 35);
    this.Cursor = Cursors.Hand;
    this.UpdateRoundRegion();
    this.CreateControl();
  }

  public void SetBatchCount(int count) {
    if (count < 0) count = 0;
    if (count == this.BatchCount) return;
    this.BatchCount = count;
    this.Invalidate();
  }

  protected override bool ShowWithoutActivation {
    get { return true; }
  }

  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle |= WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE;
      return cp;
    }
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEACTIVATE) {
      m.Result = (IntPtr)MA_NOACTIVATE;
      return;
    }
    base.WndProc(ref m);
  }

  private void UpdateRoundRegion() {
    GraphicsPath path = CreateRoundRect(new RectangleF(0, 0, this.Width, this.Height), 9f);
    this.Region = new Region(path);
    path.Dispose();
  }

  public static GraphicsPath CreateRoundRect(RectangleF r, float radius) {
    GraphicsPath path = new GraphicsPath();
    float d = radius * 2f;
    path.AddArc(r.X, r.Y, d, d, 180, 90);
    path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
    path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
    path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
    path.CloseFigure();
    return path;
  }

  public static void DrawImagePencilMark(Graphics g, float ox, float oy, float size, Color ink, Color knockout, float baseStroke) {
    float s = size / 24.0f;
    float sw = baseStroke * s;

    using (Pen p = new Pen(ink, sw)) {
      p.StartCap = LineCap.Round;
      p.EndCap = LineCap.Round;
      p.LineJoin = LineJoin.Round;

      // Material rounded photo frame
      RectangleF frame = new RectangleF(ox + 2.75f * s, oy + 4.25f * s, 16.0f * s, 13.75f * s);
      using (GraphicsPath fp = CreateRoundRect(frame, 2.3f * s)) {
        g.DrawPath(p, fp);
      }

      // Top-left sun circle
      float sr = 1.4f * s;
      g.DrawEllipse(p, ox + 7.5f * s - sr, oy + 8.55f * s - sr, sr * 2f, sr * 2f);

      // Smooth curved wave horizon
      using (GraphicsPath wave = new GraphicsPath()) {
        PointF[] pts = new PointF[] {
          new PointF(ox + 4.4f * s, oy + 15.2f * s),
          new PointF(ox + 6.6f * s, oy + 13.2f * s),
          new PointF(ox + 9.2f * s, oy + 14.55f * s),
          new PointF(ox + 13.2f * s, oy + 11.1f * s),
          new PointF(ox + 16.9f * s, oy + 13.15f * s)
        };
        wave.AddCurve(pts, 0.55f);
        g.DrawPath(p, wave);
      }
    }

    // Diagonal Material pencil overlapping bottom-right with clean knockout halo
    using (GraphicsPath pencil = new GraphicsPath()) {
      PointF tip = new PointF(ox + 12.2f * s, oy + 20.1f * s);
      PointF shTL = new PointF(ox + 13.4f * s, oy + 16.45f * s);
      PointF bkTL = new PointF(ox + 18.95f * s, oy + 10.9f * s);
      PointF bkBR = new PointF(ox + 21.25f * s, oy + 13.2f * s);
      PointF shBR = new PointF(ox + 15.7f * s, oy + 18.75f * s);
      pencil.AddPolygon(new PointF[] { tip, shTL, bkTL, bkBR, shBR });

      using (SolidBrush kb = new SolidBrush(knockout))
      using (Pen kp = new Pen(knockout, (baseStroke + 2.2f) * s)) {
        kp.LineJoin = LineJoin.Round;
        kp.StartCap = LineCap.Round;
        kp.EndCap = LineCap.Round;
        g.FillPath(kb, pencil);
        g.DrawPath(kp, pencil);
      }

      using (Pen pp = new Pen(ink, sw)) {
        pp.StartCap = LineCap.Round;
        pp.EndCap = LineCap.Round;
        pp.LineJoin = LineJoin.Round;
        g.DrawPath(pp, pencil);
        g.DrawLine(pp, shTL, shBR);
      }
    }
  }

  public void ShowAt(int x, int y, long targetHwnd) {
    this.TargetHwnd = targetHwnd;
    if (!this.IsHandleCreated) {
      this.CreateHandle();
    }
    SetWindowPos(this.Handle, (IntPtr)(-1), x, y, this.Width, this.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    this.IsShown = true;
    this.Invalidate();
  }

  public void MoveTo(int x, int y) {
    if (!this.IsShown || this.IsDragging) return;
    if (this.Left == x && this.Top == y) return;
    SetWindowPos(this.Handle, (IntPtr)(-1), x, y, this.Width, this.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
  }

  public void HidePill() {
    if (!this.IsShown) return;
    this.IsShown = false;
    this.IsHovered = false;
    this.mouseDown = false;
    this.IsDragging = false;
    if (this.IsHandleCreated) {
      ShowWindow(this.Handle, 0);
    }
  }

  protected override void OnMouseEnter(EventArgs e) {
    base.OnMouseEnter(e);
    this.IsHovered = true;
    this.Invalidate();
  }

  protected override void OnMouseLeave(EventArgs e) {
    base.OnMouseLeave(e);
    this.IsHovered = false;
    this.Invalidate();
  }

  protected override void OnMouseDown(MouseEventArgs e) {
    base.OnMouseDown(e);
    if (e.Button != MouseButtons.Left) return;
    this.mouseDown = true;
    this.didDrag = false;
    this.mouseDownScreen = Cursor.Position;
    this.formStartPos = this.Location;
    this.Capture = true;
  }

  protected override void OnMouseMove(MouseEventArgs e) {
    base.OnMouseMove(e);
    if (this.mouseDown) {
      Point cur = Cursor.Position;
      int dx = cur.X - this.mouseDownScreen.X;
      int dy = cur.Y - this.mouseDownScreen.Y;
      if (!this.didDrag && (Math.Abs(dx) >= 5 || Math.Abs(dy) >= 5)) {
        this.didDrag = true;
        this.IsDragging = true;
      }
      if (this.didDrag) {
        int nx = this.formStartPos.X + dx;
        int ny = this.formStartPos.Y + dy;
        SetWindowPos(this.Handle, (IntPtr)(-1), nx, ny, this.Width, this.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
      }
    }
  }

  protected override void OnMouseUp(MouseEventArgs e) {
    base.OnMouseUp(e);
    if (e.Button == MouseButtons.Right) {
      if (e.X >= 0 && e.X < this.Width && e.Y >= 0 && e.Y < this.Height) {
        this.Actions.Enqueue("context:" + this.TargetHwnd);
      }
      return;
    }
    if (!this.mouseDown) return;
    this.mouseDown = false;
    this.Capture = false;
    bool wasDrag = this.didDrag;
    this.didDrag = false;
    this.IsDragging = false;

    if (wasDrag) {
      this.Actions.Enqueue("moved:" + this.Left + "," + this.Top);
      return;
    }

    if (e.X >= 0 && e.X < this.Width && e.Y >= 0 && e.Y < this.Height) {
      long tgt = this.TargetHwnd;
      this.HidePill();
      this.Actions.Enqueue("click:" + tgt);
    }
  }

  protected override void OnPaint(PaintEventArgs e) {
    Graphics g = e.Graphics;
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

    RectangleF bgRect = new RectangleF(0.5f, 0.5f, this.Width - 1.5f, this.Height - 1.5f);
    Color fill = this.IsHovered ? Color.FromArgb(38, 40, 50) : Color.FromArgb(28, 29, 35);
    Color border = this.IsHovered ? Color.FromArgb(74, 79, 96) : Color.FromArgb(46, 48, 58);
    Color ink = this.IsHovered ? Color.FromArgb(236, 237, 242) : Color.FromArgb(200, 202, 210);

    using (GraphicsPath bgPath = CreateRoundRect(bgRect, 8.5f)) {
      using (SolidBrush br = new SolidBrush(fill)) {
        g.FillPath(br, bgPath);
      }
      using (Pen pen = new Pen(border, 1.0f)) {
        g.DrawPath(pen, bgPath);
      }
    }

    // Centered Material-style image + pencil icon (no text label)
    DrawImagePencilMark(g, (this.Width - 20f) / 2.0f, (this.Height - 20f) / 2.0f, 20.0f, ink, fill, 1.55f);

      // Draw optional multi-batch badge
      if (this.BatchCount > 1) {
        string btxt = this.BatchCount > 9 ? "9+" : this.BatchCount.ToString();
        Rectangle badge = new Rectangle(this.Width - 14, 2, 12, 12);
        using (SolidBrush bb = new SolidBrush(Color.FromArgb(168, 199, 250))) {
          g.FillEllipse(bb, badge);
        }
        using (Font bf = new Font("Segoe UI", 6.5f, FontStyle.Bold))
        using (SolidBrush bt = new SolidBrush(Color.FromArgb(21, 21, 26)))
        using (StringFormat sf = new StringFormat()) {
          sf.Alignment = StringAlignment.Center;
          sf.LineAlignment = StringAlignment.Center;
          g.DrawString(btxt, bf, bt, new RectangleF(badge.X, badge.Y - 0.5f, badge.Width, badge.Height), sf);
        }
      }
    }
  }

public class AgyQuickTooltip : Form {
  private const int WS_EX_TOOLWINDOW = 0x00000080;
  private const int WS_EX_TOPMOST = 0x00000008;
  private const int WS_EX_NOACTIVATE = 0x08000000;
  private const int WS_EX_TRANSPARENT = 0x00000020;
  private const int WM_MOUSEACTIVATE = 0x0021;
  private const int MA_NOACTIVATE = 3;
  private const int WM_NCHITTEST = 0x0084;
  private const int HTTRANSPARENT = -1;
  private const uint SWP_NOACTIVATE = 0x0010;
  private const uint SWP_SHOWWINDOW = 0x0040;

  [DllImport("user32.dll")]
  private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  [DllImport("user32.dll")]
  private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  public bool IsShown = false;
  private string labelText = "AgyQuickSketch";

  public AgyQuickTooltip() {
    this.FormBorderStyle = FormBorderStyle.None;
    this.ShowInTaskbar = false;
    this.TopMost = true;
    this.StartPosition = FormStartPosition.Manual;
    this.Size = new Size(106, 24);
    this.DoubleBuffered = true;
    this.BackColor = Color.FromArgb(24, 25, 31);
    this.UpdateRoundRegion();
    this.CreateControl();
  }

  protected override bool ShowWithoutActivation {
    get { return true; }
  }

  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle |= WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT;
      return cp;
    }
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == WM_MOUSEACTIVATE) {
      m.Result = (IntPtr)MA_NOACTIVATE;
      return;
    }
    if (m.Msg == WM_NCHITTEST) {
      m.Result = (IntPtr)HTTRANSPARENT;
      return;
    }
    base.WndProc(ref m);
  }

  private void UpdateRoundRegion() {
    GraphicsPath path = AgySketchPill.CreateRoundRect(new RectangleF(0, 0, this.Width, this.Height), 6.5f);
    this.Region = new Region(path);
    path.Dispose();
  }

  public void ShowNearPill(Rectangle pillRect) {
    if (!this.IsHandleCreated) {
      this.CreateHandle();
    }
    Screen scr = Screen.FromRectangle(pillRect);
    Rectangle wa = scr.WorkingArea;
    int x = pillRect.Left + (pillRect.Width - this.Width) / 2;
    int y = pillRect.Top - this.Height - 6;
    if (y < wa.Top + 6) {
      y = pillRect.Bottom + 6;
    }
    x = Math.Max(wa.Left + 6, Math.Min(x, wa.Right - this.Width - 6));
    y = Math.Max(wa.Top + 6, Math.Min(y, wa.Bottom - this.Height - 6));
    SetWindowPos(this.Handle, (IntPtr)(-1), x, y, this.Width, this.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    this.IsShown = true;
    this.Invalidate();
  }

  public void HideTip() {
    if (!this.IsShown) return;
    this.IsShown = false;
    if (this.IsHandleCreated) {
      ShowWindow(this.Handle, 0);
    }
  }

  protected override void OnPaint(PaintEventArgs e) {
    Graphics g = e.Graphics;
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

    RectangleF bgRect = new RectangleF(0.5f, 0.5f, this.Width - 1.5f, this.Height - 1.5f);
    using (GraphicsPath path = AgySketchPill.CreateRoundRect(bgRect, 6.0f)) {
      using (SolidBrush br = new SolidBrush(Color.FromArgb(24, 25, 31))) {
        g.FillPath(br, path);
      }
      using (Pen pen = new Pen(Color.FromArgb(52, 56, 68), 1.0f)) {
        g.DrawPath(pen, path);
      }
    }
    using (Font f = new Font("Segoe UI", 8.5f, FontStyle.Regular))
    using (SolidBrush tb = new SolidBrush(Color.FromArgb(228, 230, 236)))
    using (StringFormat sf = new StringFormat()) {
      sf.Alignment = StringAlignment.Center;
      sf.LineAlignment = StringAlignment.Center;
      g.DrawString(this.labelText, f, tb, new RectangleF(0, 0, this.Width, this.Height), sf);
    }
  }
}
"@

function Launch-Popup([string]$TriggerKind, [long]$PrevHwnd) {
  [AgyKeyboardHook]::AllowSetForegroundWindow(-1) | Out-Null
  if ($PrevHwnd -le 0) {
    $PrevHwnd = [AgyKeyboardHook]::FindAntigravityHwnd()
  }
  $argsList = @($popupScript, "--data-dir=$DataDir")
  if ($PrevHwnd -gt 0) {
    $argsList += "--prev-hwnd=$PrevHwnd"
  }

  if ($TriggerKind -eq "ctrl_shift_v") {
    $tmpPng = Join-Path ([System.IO.Path]::GetTempPath()) ("agy-fast-sketch-hot-" + [Guid]::NewGuid().ToString("N").Substring(0, 8) + ".png")
    try {
      if ([System.Windows.Forms.Clipboard]::ContainsImage()) {
        $img = [System.Windows.Forms.Clipboard]::GetImage()
        try {
          $img.Save($tmpPng, [System.Drawing.Imaging.ImageFormat]::Png)
        } finally {
          $img.Dispose()
        }
        $argsList += "--source-image=$tmpPng"
        $argsList += "--delete-source"
        $argsList += "--auto-paste"
      } else {
        $argsList += "--from-clipboard"
        $argsList += "--auto-paste"
      }
    } catch {
      $argsList += "--from-clipboard"
      $argsList += "--auto-paste"
    }
  } elseif ($TriggerKind -eq "batch") {
    $argsList += "--from-batch"
    if ($PrevHwnd -gt 0) {
      $argsList += "--auto-paste"
    }
  } else {
    $argsList += "--from-batch"
    if ($PrevHwnd -gt 0) {
      $argsList += "--auto-paste"
    }
  }

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $nodeExe
  $psi.Arguments = ($argsList | ForEach-Object { '"' + ($_ -replace '"', '\"') + '"' }) -join ' '
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  [System.Diagnostics.Process]::Start($psi) | Out-Null
}

function Compute-PillPosition([IntPtr]$AgyHwnd, $Cfg, $PillForm) {
  $r = New-Object AgyKeyboardHook+RECT
  if (-not [AgyKeyboardHook]::GetWindowRect($AgyHwnd, [ref]$r)) { return $null }
  $aw = $r.Right - $r.Left
  $ah = $r.Bottom - $r.Top
  if ($aw -lt 260 -or $ah -lt 220) { return $null }

  $scr = [System.Windows.Forms.Screen]::FromHandle($AgyHwnd)
  $wa = $scr.WorkingArea

  $cx = $r.Left + [int](($aw - $PillForm.Width) / 2) + [int]$Cfg.pillOffsetX
  $cy = $r.Bottom + [int]$Cfg.pillOffsetY

  # Keep safely inside both the Antigravity window and monitor working area
  $minX = [Math]::Max($r.Left + 12, $wa.Left + 8)
  $maxX = [Math]::Min($r.Right - $PillForm.Width - 12, $wa.Right - $PillForm.Width - 8)
  $minY = [Math]::Max($r.Top + 42, $wa.Top + 8)
  $maxY = [Math]::Min($r.Bottom - $PillForm.Height - 12, $wa.Bottom - $PillForm.Height - 8)

  if ($maxX -lt $minX) { $maxX = $minX }
  if ($maxY -lt $minY) { $maxY = $minY }

  $x = [Math]::Max($minX, [Math]::Min($cx, $maxX))
  $y = [Math]::Max($minY, [Math]::Min($cy, $maxY))
  return @{ X = $x; Y = $y; Rect = $r }
}

# Build crisp tray icon in memory (Material image+pencil on AGY dark plaque)
$bmp = New-Object System.Drawing.Bitmap 32, 32
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$g.Clear([System.Drawing.Color]::Transparent)
$trayFill = [System.Drawing.Color]::FromArgb(255, 28, 29, 35)
$trayBorder = [System.Drawing.Color]::FromArgb(255, 56, 60, 74)
$trayInk = [System.Drawing.Color]::FromArgb(255, 212, 214, 222)
$trayPath = [AgySketchPill]::CreateRoundRect((New-Object System.Drawing.RectangleF 1, 1, 30, 30), 8.5)
$bgBrush = New-Object System.Drawing.SolidBrush $trayFill
$bgPen = New-Object System.Drawing.Pen $trayBorder, 1.2
$g.FillPath($bgBrush, $trayPath)
$g.DrawPath($bgPen, $trayPath)
[AgySketchPill]::DrawImagePencilMark($g, 4.0, 4.0, 24.0, $trayInk, $trayFill, 1.8)
$bgBrush.Dispose()
$bgPen.Dispose()
$trayPath.Dispose()
$g.Dispose()
$iconHandle = $bmp.GetHicon()
$trayIconObj = [System.Drawing.Icon]::FromHandle($iconHandle)

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $trayIconObj
$notify.Text = "AgyQuickSketch (Ctrl+Shift+V on image | Ctrl+Alt+S)"
$notify.Visible = $true

$pill = New-Object AgySketchPill
$hoverTip = New-Object AgyQuickTooltip
$script:hoverStartAt = [DateTime]::MinValue
$script:cfgCache = Read-SketchSettings
$script:cfgLastRead = [DateTime]::UtcNow
$script:lastSeenClipSeq = [AgyKeyboardHook]::GetClipboardSequenceNumber()
$script:pendingClipToastSeq = [uint32]0
$script:pendingClipToastAt = [DateTime]::MinValue
$script:pillShownAt = [DateTime]::MinValue
$script:suppressToastUntil = [DateTime]::MinValue
$script:pinnedDismissedUntil = [DateTime]::MinValue
$script:tickCounter = 0

function Sync-PillMenuChecks {
  $m = $script:cfgCache.floatingPillMode
  $miPillToast.Checked = ($m -eq "toast")
  $miPillPinned.Checked = ($m -eq "pinned")
  $miPillOff.Checked = ($m -eq "off")
}

function Set-FloatingPillMode([string]$Mode) {
  $c = Read-SketchSettings
  $c.floatingPillMode = $Mode
  Write-SketchSettings $c
  $script:cfgCache = $c
  $script:cfgLastRead = [DateTime]::UtcNow
  $script:pinnedDismissedUntil = [DateTime]::MinValue
  if ($Mode -eq "off") {
    $pill.HidePill()
    $hoverTip.HideTip()
  }
  Sync-PillMenuChecks
}

$menu = New-Object System.Windows.Forms.ContextMenuStrip

$miOpen = New-Object System.Windows.Forms.ToolStripMenuItem "Open AgyQuickSketch (Ctrl+Alt+S)"
$miOpen.add_Click({ Launch-Popup "ctrl_alt_s" 0 })

$miClearBatch = New-Object System.Windows.Forms.ToolStripMenuItem "Clear Queued Batch Images"
$miClearBatch.add_Click({
  Clear-BatchQueue
  $pill.SetBatchCount(0)
})

$miPreferPopup = New-Object System.Windows.Forms.ToolStripMenuItem "Prefer Floating Popup Window"
$miPreferPopup.CheckOnClick = $true
$miPreferPopup.Checked = [bool]$script:cfgCache.preferOnTopPopup
$miPreferPopup.add_Click({
  $c = Read-SketchSettings
  $c.preferOnTopPopup = $miPreferPopup.Checked
  Write-SketchSettings $c
  $script:cfgCache = $c
})

$miAutoPaste = New-Object System.Windows.Forms.ToolStripMenuItem "Auto-Paste on Ctrl+S"
$miAutoPaste.CheckOnClick = $true
$miAutoPaste.Checked = [bool]$script:cfgCache.autoPasteOnCtrlShiftV
$miAutoPaste.add_Click({
  $c = Read-SketchSettings
  $c.autoPasteOnCtrlShiftV = $miAutoPaste.Checked
  Write-SketchSettings $c
  $script:cfgCache = $c
})

$miWarnExit = New-Object System.Windows.Forms.ToolStripMenuItem "Warn Before Unsaved Exit"
$miWarnExit.CheckOnClick = $true
$miWarnExit.Checked = [bool]$script:cfgCache.warnOnUnsavedExit
$miWarnExit.add_Click({
  $c = Read-SketchSettings
  $c.warnOnUnsavedExit = $miWarnExit.Checked
  Write-SketchSettings $c
  $script:cfgCache = $c
})

# Floating Sketch Button submenu
$miPillSub = New-Object System.Windows.Forms.ToolStripMenuItem "Floating Sketch Button"
$miPillToast = New-Object System.Windows.Forms.ToolStripMenuItem "Auto-Show on Image (6s)"
$miPillToast.add_Click({ Set-FloatingPillMode "toast" })
$miPillPinned = New-Object System.Windows.Forms.ToolStripMenuItem "Always Pinned in AGY"
$miPillPinned.add_Click({ Set-FloatingPillMode "pinned" })
$miPillOff = New-Object System.Windows.Forms.ToolStripMenuItem "Off"
$miPillOff.add_Click({ Set-FloatingPillMode "off" })
$miPillResetPos = New-Object System.Windows.Forms.ToolStripMenuItem "Reset Button Position"
$miPillResetPos.add_Click({
  $c = Read-SketchSettings
  $c.pillOffsetX = 0
  $c.pillOffsetY = -68
  Write-SketchSettings $c
  $script:cfgCache = $c
  $script:cfgLastRead = [DateTime]::UtcNow
})
$null = $miPillSub.DropDownItems.Add($miPillToast)
$null = $miPillSub.DropDownItems.Add($miPillPinned)
$null = $miPillSub.DropDownItems.Add($miPillOff)
$null = $miPillSub.DropDownItems.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $miPillSub.DropDownItems.Add($miPillResetPos)
Sync-PillMenuChecks

$miExit = New-Object System.Windows.Forms.ToolStripMenuItem "Exit AgyQuickSketch Helper"
$miExit.add_Click({
  [System.Windows.Forms.Application]::Exit()
})

$null = $menu.Items.Add($miOpen)
$null = $menu.Items.Add($miClearBatch)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($miPillSub)
$null = $menu.Items.Add($miPreferPopup)
$null = $menu.Items.Add($miAutoPaste)
$null = $menu.Items.Add($miWarnExit)
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$null = $menu.Items.Add($miExit)
$notify.ContextMenuStrip = $menu
$notify.add_DoubleClick({ Launch-Popup "ctrl_alt_s" 0 })

function Show-PillForWindow([IntPtr]$AgyHwnd) {
  $pill.SetBatchCount((Get-BatchCount))
  $pos = Compute-PillPosition $AgyHwnd $script:cfgCache $pill
  if ($null -ne $pos) {
    $pill.ShowAt($pos.X, $pos.Y, $AgyHwnd.ToInt64())
    $script:pillShownAt = [DateTime]::UtcNow
  }
}

# Poll pure-C# ConcurrentQueues on STA UI thread (zero re-entrancy in low-level keyboard hook)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 35
$timer.add_Tick({
  $now = [DateTime]::UtcNow
  $script:tickCounter++

  # 1. Drain keyboard hook events
  $item = $null
  while ([AgyKeyboardHook]::Queue.TryDequeue([ref]$item)) {
    $kind = $item.Item1
    $hwndLong = $item.Item2
    if ($kind -eq "ctrl_shift_v" -or $kind -eq "ctrl_alt_s") {
      $pill.HidePill()
      $hoverTip.HideTip()
      $script:suppressToastUntil = $now.AddSeconds(4)
      $script:pendingClipToastSeq = [uint32]0
      Launch-Popup $kind $hwndLong
    } elseif ($kind -eq "ctrl_v_image") {
      $fgPtr = [IntPtr]$hwndLong
      $inAgy = [AgyKeyboardHook]::IsAntigravityWindow($fgPtr)
      if ($now -ge $script:suppressToastUntil -and -not (Is-RecentSelfCopy)) {
        $cnt = Capture-ClipboardToBatch $inAgy
        $pill.SetBatchCount($cnt)
        if ($script:cfgCache.floatingPillMode -ne "off" -and $inAgy) {
          $script:pinnedDismissedUntil = [DateTime]::MinValue
          Show-PillForWindow $fgPtr
        }
      }
    }
  }

  # 2. Drain floating pill user interactions (click / dismiss / drag)
  $act = $null
  while ($pill.Actions.TryDequeue([ref]$act)) {
    if ($act.StartsWith("click:")) {
      $tgt = [long]0
      [void][long]::TryParse($act.Substring(6), [ref]$tgt)
      if ($tgt -le 0) { $tgt = [AgyKeyboardHook]::GetForegroundWindow().ToInt64() }
      $pill.HidePill()
      $hoverTip.HideTip()
      $script:suppressToastUntil = $now.AddSeconds(4)
      $script:pendingClipToastSeq = [uint32]0
      Launch-Popup "batch" $tgt
    } elseif ($act.StartsWith("context:")) {
      $tgt = [long]0
      [void][long]::TryParse($act.Substring(8), [ref]$tgt)
      $pillMenu = New-Object System.Windows.Forms.ContextMenuStrip
      $pmOpen = New-Object System.Windows.Forms.ToolStripMenuItem "Open AgyQuickSketch"
      $pmOpen.add_Click({
        $pill.HidePill()
        $script:suppressToastUntil = [DateTime]::UtcNow.AddSeconds(4)
        Launch-Popup "batch" $tgt
      }.GetNewClosure())
      $pmHide = New-Object System.Windows.Forms.ToolStripMenuItem "Hide Button (30s)"
      $pmHide.add_Click({
        $pill.HidePill()
        $script:pinnedDismissedUntil = [DateTime]::UtcNow.AddSeconds(30)
      })
      $pmReset = New-Object System.Windows.Forms.ToolStripMenuItem "Reset Button Position"
      $pmReset.add_Click({
        $c = Read-SketchSettings
        $c.pillOffsetX = 0
        $c.pillOffsetY = -68
        Write-SketchSettings $c
        $script:cfgCache = $c
        $script:cfgLastRead = [DateTime]::UtcNow
      })
      $pmOff = New-Object System.Windows.Forms.ToolStripMenuItem "Turn Off Floating Button"
      $pmOff.add_Click({ Set-FloatingPillMode "off" })
      $null = $pillMenu.Items.Add($pmOpen)
      $null = $pillMenu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
      $null = $pillMenu.Items.Add($pmHide)
      $null = $pillMenu.Items.Add($pmReset)
      $null = $pillMenu.Items.Add($pmOff)
      $pillMenu.Show([System.Windows.Forms.Cursor]::Position)
    } elseif ($act -eq "dismiss") {
      $script:pendingClipToastSeq = [uint32]0
      if ($script:cfgCache.floatingPillMode -eq "pinned") {
        $script:pinnedDismissedUntil = $now.AddSeconds(30)
      }
    } elseif ($act.StartsWith("moved:")) {
      $parts = $act.Substring(6).Split(",")
      if ($parts.Length -eq 2 -and $pill.TargetHwnd -gt 0) {
        $nx = [int]$parts[0]
        $ny = [int]$parts[1]
        $r = New-Object AgyKeyboardHook+RECT
        if ([AgyKeyboardHook]::GetWindowRect([IntPtr]$pill.TargetHwnd, [ref]$r)) {
          $aw = $r.Right - $r.Left
          $c = Read-SketchSettings
          $c.pillOffsetX = $nx - ($r.Left + [int](($aw - $pill.Width) / 2))
          $c.pillOffsetY = $ny - $r.Bottom
          Write-SketchSettings $c
          $script:cfgCache = $c
          $script:cfgLastRead = $now
          $script:pillShownAt = $now
        }
      }
    }
  }

  # Hover tooltip ("AgyQuickSketch") on non-activating floating icon plaque
  if ($pill.IsShown -and $pill.IsHovered -and -not $pill.IsDragging) {
    if ($script:hoverStartAt -eq [DateTime]::MinValue) {
      $script:hoverStartAt = $now
    } elseif (-not $hoverTip.IsShown -and ($now - $script:hoverStartAt).TotalMilliseconds -ge 200) {
      $hoverTip.ShowNearPill($pill.Bounds)
    }
  } else {
    $script:hoverStartAt = [DateTime]::MinValue
    if ($hoverTip.IsShown) { $hoverTip.HideTip() }
  }

  # 3. Periodic lightweight check (~140ms): settings refresh, clipboard batch watcher & pill visibility
  if (($script:tickCounter % 4) -ne 0) { return }

  if (($now - $script:cfgLastRead).TotalSeconds -ge 2.0) {
    $script:cfgCache = Read-SketchSettings
    $script:cfgLastRead = $now
    $miPreferPopup.Checked = [bool]$script:cfgCache.preferOnTopPopup
    $miAutoPaste.Checked = [bool]$script:cfgCache.autoPasteOnCtrlShiftV
    $miWarnExit.Checked = [bool]$script:cfgCache.warnOnUnsavedExit
    Sync-PillMenuChecks
  }

  # Always detect new clipboard images via O(1) sequence counter and snapshot into batch-queue
  $seq = [AgyKeyboardHook]::GetClipboardSequenceNumber()
  if ($seq -ne $script:lastSeenClipSeq) {
    $script:lastSeenClipSeq = $seq
    if ([AgyKeyboardHook]::HasClipboardImage() -and $now -ge $script:suppressToastUntil -and -not (Is-RecentSelfCopy)) {
      $cnt = Capture-ClipboardToBatch $false
      $pill.SetBatchCount($cnt)
      $script:pendingClipToastSeq = $seq
      $script:pendingClipToastAt = $now
      $script:pinnedDismissedUntil = [DateTime]::MinValue
    }
  }

  $mode = $script:cfgCache.floatingPillMode
  if ($mode -eq "off") {
    if ($pill.IsShown) { $pill.HidePill() }
    return
  }

  $fg = [AgyKeyboardHook]::GetForegroundWindow()
  $isAgy = [AgyKeyboardHook]::IsAntigravityWindow($fg)

  if ($mode -eq "pinned") {
    if ($isAgy -and $now -ge $script:pinnedDismissedUntil) {
      $pill.SetBatchCount((Get-BatchCount))
      if (-not $pill.IsShown) {
        Show-PillForWindow $fg
      } else {
        $pill.TargetHwnd = $fg.ToInt64()
        $pos = Compute-PillPosition $fg $script:cfgCache $pill
        if ($null -ne $pos) { $pill.MoveTo($pos.X, $pos.Y) }
      }
    } else {
      if ($pill.IsShown -and -not $pill.IsDragging) { $pill.HidePill() }
    }
    return
  }

  # mode == "toast"
  if ($script:pendingClipToastSeq -ne 0) {
    if (($now - $script:pendingClipToastAt).TotalSeconds -gt 60) {
      $script:pendingClipToastSeq = [uint32]0
    } elseif ($isAgy -and $now -ge $script:suppressToastUntil -and -not (Is-RecentSelfCopy)) {
      $script:pendingClipToastSeq = [uint32]0
      Show-PillForWindow $fg
    }
  }

  if ($pill.IsShown) {
    if (-not $isAgy -and -not $pill.IsDragging) {
      $pill.HidePill()
    } elseif ($pill.IsHovered -or $pill.IsDragging) {
      # Pause countdown while hovering or dragging
      $script:pillShownAt = $now
    } elseif (($now - $script:pillShownAt).TotalSeconds -ge 6.0) {
      $pill.HidePill()
    } else {
      $pill.TargetHwnd = $fg.ToInt64()
      $pos = Compute-PillPosition $fg $script:cfgCache $pill
      if ($null -ne $pos) { $pill.MoveTo($pos.X, $pos.Y) }
    }
  }
})
$timer.Start()

[AgyKeyboardHook]::Install()

try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $timer.Stop()
  $timer.Dispose()
  $hoverTip.HideTip()
  $hoverTip.Dispose()
  $pill.HidePill()
  $pill.Dispose()
  [AgyKeyboardHook]::Uninstall()
  $notify.Visible = $false
  $notify.Dispose()
  if (Test-Path $pidFile) { Remove-Item $pidFile -Force -ErrorAction SilentlyContinue }
  $mutex.ReleaseMutex()
  $mutex.Dispose()
}
