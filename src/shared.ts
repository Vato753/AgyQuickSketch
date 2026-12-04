import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export const execFileAsync = promisify(execFile);

export function getPowerShellExe(): string {
  if (process.platform !== "win32") return "powershell.exe";
  const sysRoot = process.env.SystemRoot || "C:\\Windows";
  const full = join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return existsSync(full) ? full : "powershell.exe";
}

export const MAX_SAVED_SKETCHES = 50;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export const IMAGE_MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
};

export type FloatingPillMode = "toast" | "pinned" | "off";

export interface SketchSettings {
  preferOnTopPopup: boolean;
  autoPasteOnCtrlShiftV: boolean;
  floatingPillMode: FloatingPillMode;
  pillOffsetX: number;
  pillOffsetY: number;
  warnOnUnsavedExit: boolean;
}

export const DEFAULT_SETTINGS: SketchSettings = {
  preferOnTopPopup: true,
  autoPasteOnCtrlShiftV: true,
  floatingPillMode: "pinned",
  pillOffsetX: 0,
  pillOffsetY: -68,
  warnOnUnsavedExit: true,
};

export function parseDataDir(argv: string[] = process.argv): string {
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

export function getSettingsPath(dataDir: string): string {
  return join(dataDir, "settings.json");
}

export function readSettings(dataDir: string): SketchSettings {
  const path = getSettingsPath(dataDir);
  if (!existsSync(path)) return { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<SketchSettings>;
    const pillMode =
      raw.floatingPillMode === "toast" ||
      raw.floatingPillMode === "pinned" ||
      raw.floatingPillMode === "off"
        ? raw.floatingPillMode
        : DEFAULT_SETTINGS.floatingPillMode;
    return {
      preferOnTopPopup:
        typeof raw.preferOnTopPopup === "boolean"
          ? raw.preferOnTopPopup
          : DEFAULT_SETTINGS.preferOnTopPopup,
      autoPasteOnCtrlShiftV:
        typeof raw.autoPasteOnCtrlShiftV === "boolean"
          ? raw.autoPasteOnCtrlShiftV
          : DEFAULT_SETTINGS.autoPasteOnCtrlShiftV,
      floatingPillMode: pillMode,
      pillOffsetX:
        typeof raw.pillOffsetX === "number" && Number.isFinite(raw.pillOffsetX)
          ? raw.pillOffsetX
          : DEFAULT_SETTINGS.pillOffsetX,
      pillOffsetY:
        typeof raw.pillOffsetY === "number" && Number.isFinite(raw.pillOffsetY)
          ? raw.pillOffsetY
          : DEFAULT_SETTINGS.pillOffsetY,
      warnOnUnsavedExit:
        typeof raw.warnOnUnsavedExit === "boolean"
          ? raw.warnOnUnsavedExit
          : DEFAULT_SETTINGS.warnOnUnsavedExit,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(dataDir: string, patch: Partial<SketchSettings>): SketchSettings {
  mkdirSync(dataDir, { recursive: true });
  const next = { ...readSettings(dataDir), ...patch };
  writeFileSync(getSettingsPath(dataDir), JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

export function normalizeFilePath(input: string): string {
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

export function stripDataUrlPrefix(input: string): Buffer {
  const commaIdx = input.indexOf(",");
  const b64 = input.startsWith("data:") && commaIdx !== -1 ? input.slice(commaIdx + 1) : input;
  return Buffer.from(b64, "base64");
}

export function makeSketchId(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = randomBytes(2).toString("hex");
  return `sketch-${stamp}-${suffix}`;
}

export function pruneOldSketches(sketchesDir: string): void {
  try {
    const files = readdirSync(sketchesDir)
      .filter((f) => f.endsWith(".png"))
      .map((f) => {
        const full = join(sketchesDir, f);
        return { full, mtimeMs: statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const stale of files.slice(MAX_SAVED_SKETCHES)) {
      try {
        unlinkSync(stale.full);
      } catch {
        // Ignore cleanup errors
      }
    }
  } catch {
    // Ignore directory read errors
  }
}

export function savePngBuffer(
  sketchesDir: string,
  buf: Buffer
): { id: string; filePath: string; resourceUri: string } {
  mkdirSync(sketchesDir, { recursive: true });
  const id = makeSketchId();
  const filePath = join(sketchesDir, `${id}.png`);
  writeFileSync(filePath, buf);
  pruneOldSketches(sketchesDir);
  return {
    id,
    filePath,
    resourceUri: `sketch://${id}.png`,
  };
}

export function loadImageFromDisk(inputPath: string): {
  ok: boolean;
  dataUrl?: string;
  fileName?: string;
  filePath?: string;
  error?: string;
} {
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
      error: `Image exceeds 20 MiB limit (${(st.size / 1024 / 1024).toFixed(1)} MiB).`,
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
    filePath: normalized,
  };
}

export interface ListedImage {
  id: string;
  fileName: string;
  filePath: string;
  resourceUri?: string;
  createdAt: string;
}

export function listRecentSketches(sketchesDir: string, limit = 8): ListedImage[] {
  if (!existsSync(sketchesDir)) return [];
  try {
    return readdirSync(sketchesDir)
      .filter((f) => f.endsWith(".png"))
      .map((f) => {
        const full = join(sketchesDir, f);
        const st = statSync(full);
        const id = f.replace(/\.png$/i, "");
        return {
          id,
          fileName: f,
          filePath: full,
          resourceUri: `sketch://${f}`,
          createdAt: st.mtime.toISOString(),
          mtimeMs: st.mtimeMs,
        };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limit)
      .map(({ mtimeMs: _m, ...rest }) => rest);
  } catch {
    return [];
  }
}

export function listChatUploadedImages(limit = 12): ListedImage[] {
  const brainDir = join(homedir(), ".gemini", "antigravity", "brain");
  if (!existsSync(brainDir)) return [];
  const results: Array<ListedImage & { mtimeMs: number }> = [];
  try {
    const convDirs = readdirSync(brainDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    for (const conv of convDirs) {
      const uploadDir = join(brainDir, conv.name, ".user_uploaded");
      if (!existsSync(uploadDir)) continue;
      let files: string[];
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
            mtimeMs: st.mtimeMs,
          });
        } catch {
          // Ignore unreadable file
        }
      }
    }
  } catch {
    return [];
  }
  return results
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, limit)
    .map(({ mtimeMs: _m, ...rest }) => rest);
}

export interface BatchImageItem {
  id: string;
  fileName: string;
  filePath: string;
  dataUrl: string;
  alreadyPasted: boolean;
  createdAtMs: number;
}

const MAX_BATCH_IMAGES = 12;
const MAX_BATCH_AGE_MS = 15 * 60 * 1000;

export function getBatchQueueDir(dataDir: string): string {
  return join(dataDir, "batch-queue");
}

export function clearBatchQueue(dataDir: string): void {
  const dir = getBatchQueueDir(dataDir);
  if (!existsSync(dir)) return;
  try {
    for (const f of readdirSync(dir)) {
      try {
        unlinkSync(join(dir, f));
      } catch {
        // Ignore single-file delete error
      }
    }
  } catch {
    // Ignore dir read error
  }
}

export function listBatchImages(dataDir: string, limit = MAX_BATCH_IMAGES): BatchImageItem[] {
  const dir = getBatchQueueDir(dataDir);
  if (!existsSync(dir)) return [];
  const now = Date.now();
  const items: BatchImageItem[] = [];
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
            // Ignore prune error
          }
          continue;
        }
        let alreadyPasted = false;
        const metaPath = full.replace(/\.png$/i, ".json");
        if (existsSync(metaPath)) {
          try {
            const meta = JSON.parse(readFileSync(metaPath, "utf8")) as { pasted?: boolean };
            alreadyPasted = Boolean(meta.pasted);
          } catch {
            // Ignore corrupt meta
          }
        }
        const buf = readFileSync(full);
        items.push({
          id: f.replace(/\.png$/i, ""),
          fileName: f,
          filePath: full,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          alreadyPasted,
          createdAtMs: st.mtimeMs,
        });
      } catch {
        // Ignore unreadable item
      }
    }
  } catch {
    return [];
  }
  return items.sort((a, b) => a.createdAtMs - b.createdAtMs).slice(-limit);
}

export function markSelfClipboardCopy(dataDir: string): void {
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, "last-self-copy.txt"), String(Date.now()), "utf8");
  } catch {
    // Ignore
  }
}

export async function copyPngFileToClipboard(pngPath: string, dataDir?: string): Promise<void> {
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
      "}",
    ].join(" ");
    await execFileAsync(getPowerShellExe(), ["-NoProfile", "-InputFormat", "None", "-STA", "-Command", ps], {
      env: { ...process.env, AGY_SKETCH_FILE: pngPath },
      windowsHide: true,
      timeout: 10000,
    });
    return;
  }

  if (process.platform === "darwin") {
    const escaped = pngPath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    await execFileAsync(
      "osascript",
      ["-e", `set the clipboard to (read (POSIX file "${escaped}") as «class PNGf»)`],
      { timeout: 10000 }
    );
    return;
  }

  try {
    await execFileAsync("sh", ["-c", 'wl-copy -t image/png < "$AGY_SKETCH_FILE"'], {
      env: { ...process.env, AGY_SKETCH_FILE: pngPath },
      timeout: 10000,
    });
  } catch {
    await execFileAsync(
      "xclip",
      ["-selection", "clipboard", "-t", "image/png", "-i", pngPath],
      { timeout: 10000 }
    );
  }
}

export async function readOsClipboardImage(): Promise<{
  ok: boolean;
  dataUrl?: string;
  fileName?: string;
  error?: string;
}> {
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
        "}",
      ].join(" ");
      const { stdout } = await execFileAsync(
        getPowerShellExe(),
        ["-NoProfile", "-InputFormat", "None", "-STA", "-Command", ps],
        {
          env: { ...process.env, AGY_CLIP_OUT: tempOut },
          windowsHide: true,
          timeout: 10000,
        }
      );
      const line = stdout.trim();
      if (line === "IMAGE" && existsSync(tempOut)) {
        const buf = readFileSync(tempOut);
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          fileName: "clipboard.png",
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
        "  set imgData to the clipboard as «class PNGf»",
        "  write imgData to outFile",
        "end try",
        "close access outFile",
      ].join("\n");
      await execFileAsync("osascript", ["-e", script], { timeout: 10000 });
      if (existsSync(tempOut) && statSync(tempOut).size > 0) {
        const buf = readFileSync(tempOut);
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${buf.toString("base64")}`,
          fileName: "clipboard.png",
        };
      }
      return { ok: false, error: "Clipboard does not contain an image." };
    }

    try {
      const { stdout } = await execFileAsync("wl-paste", ["-t", "image/png"], {
        encoding: "buffer",
        maxBuffer: MAX_IMAGE_BYTES,
        timeout: 10000,
      });
      if (stdout && stdout.length > 0) {
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${stdout.toString("base64")}`,
          fileName: "clipboard.png",
        };
      }
    } catch {
      const { stdout } = await execFileAsync(
        "xclip",
        ["-selection", "clipboard", "-t", "image/png", "-o"],
        {
          encoding: "buffer",
          maxBuffer: MAX_IMAGE_BYTES,
          timeout: 10000,
        }
      );
      if (stdout && stdout.length > 0) {
        return {
          ok: true,
          dataUrl: `data:image/png;base64,${stdout.toString("base64")}`,
          fileName: "clipboard.png",
        };
      }
    }
    return { ok: false, error: "Clipboard does not contain an image." };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to read clipboard image.",
    };
  } finally {
    if (existsSync(tempOut)) {
      try {
        unlinkSync(tempOut);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

export function findChromiumAppBinary(): string | null {
  if (process.platform === "win32") {
    const pf = process.env["ProgramFiles"] || "C:\\Program Files";
    const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
    const local = process.env["LOCALAPPDATA"] || join(homedir(), "AppData", "Local");
    const candidates = [
      join(pf, "Google", "Chrome", "Application", "chrome.exe"),
      join(pf86, "Google", "Chrome", "Application", "chrome.exe"),
      join(local, "Google", "Chrome", "Application", "chrome.exe"),
      join(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
      join(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
      join(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      join(local, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      join(local, "Vivaldi", "Application", "vivaldi.exe"),
    ];
    for (const c of candidates) {
      if (existsSync(c)) return c;
    }
    return null;
  }

  if (process.platform === "darwin") {
    const candidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ];
    for (const c of candidates) {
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
    "/usr/bin/brave-browser",
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}
