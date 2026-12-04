import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  copyPngFileToClipboard,
  listChatUploadedImages,
  listRecentSketches,
  loadImageFromDisk,
  normalizeFilePath,
  parseDataDir,
  readOsClipboardImage,
  readSettings,
  savePngBuffer,
  stripDataUrlPrefix,
  writeSettings,
} from "./shared.js";

const APP_URI = "ui://agy-fast-sketch/app.html";
const APP_MIME_TYPE = "text/html;profile=mcp-app";

const distDir = dirname(fileURLToPath(import.meta.url));
const pluginRoot = dirname(distDir);
const dataDir = parseDataDir(process.argv);
const sketchesDir = join(dataDir, "sketches");
mkdirSync(sketchesDir, { recursive: true });

function getAppHtmlPath(): string {
  return process.env.AGY_FAST_SKETCH_HTML || join(distDir, "app.html");
}

function getPopupScriptPath(): string {
  return join(distDir, "popup.mjs");
}

function spawnFloatingPopup(opts: {
  sourceImage?: string | null;
  deleteSource?: boolean;
  fromClipboard?: boolean;
  autoPaste?: boolean;
}): { ok: boolean; error?: string } {
  const popupScript = getPopupScriptPath();
  if (!existsSync(popupScript)) {
    return { ok: false, error: `Popup launcher not built: ${popupScript}` };
  }
  const args = [popupScript, `--data-dir=${dataDir}`];
  if (opts.sourceImage) {
    args.push(`--source-image=${opts.sourceImage}`);
    if (opts.deleteSource) args.push("--delete-source");
  } else if (opts.fromClipboard) {
    args.push("--from-clipboard");
  }
  if (opts.autoPaste) {
    args.push("--auto-paste");
  }
  const child = spawn(process.execPath, args, {
    stdio: "ignore",
    detached: true,
    windowsHide: true,
  });
  child.unref();
  return { ok: true };
}

function getHotkeyPid(): number | null {
  const pidFile = join(dataDir, "hotkey-daemon.pid");
  if (!existsSync(pidFile)) return null;
  try {
    const pid = Number(readFileSync(pidFile, "utf8").trim());
    if (!Number.isFinite(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

function manageHotkeyDaemon(action: "start" | "stop" | "status"): {
  ok: boolean;
  running: boolean;
  pid: number | null;
  message: string;
} {
  if (process.platform !== "win32") {
    return {
      ok: false,
      running: false,
      pid: null,
      message: "The Ctrl+Shift+V tray hotkey helper is currently Windows-only.",
    };
  }

  const currentPid = getHotkeyPid();

  if (action === "status") {
    return {
      ok: true,
      running: currentPid !== null,
      pid: currentPid,
      message: currentPid
        ? `AgyQuickSketch hotkey tray helper is running (PID ${currentPid}).`
        : "AgyQuickSketch hotkey tray helper is not running.",
    };
  }

  if (action === "stop") {
    if (currentPid !== null) {
      try {
        process.kill(currentPid);
      } catch {
        // Ignore if already exited
      }
      return { ok: true, running: false, pid: null, message: "Stopped hotkey tray helper." };
    }
    return { ok: true, running: false, pid: null, message: "Hotkey tray helper was not running." };
  }

  // start
  if (currentPid !== null) {
    return {
      ok: true,
      running: true,
      pid: currentPid,
      message: `Hotkey tray helper is already running (PID ${currentPid}).`,
    };
  }

  const vbsScript = join(pluginRoot, "scripts", "start-hotkey.vbs");
  if (!existsSync(vbsScript)) {
    return { ok: false, running: false, pid: null, message: `Missing script: ${vbsScript}` };
  }
  const sysRoot = process.env.SystemRoot || "C:\\Windows";
  const wscriptExe = join(sysRoot, "System32", "wscript.exe");
  const child = spawn(existsSync(wscriptExe) ? wscriptExe : "wscript.exe", [vbsScript, dataDir], {
    stdio: "ignore",
    detached: true,
    windowsHide: true,
  });
  child.unref();
  return {
    ok: true,
    running: true,
    pid: child.pid ?? null,
    message:
      "Started AgyQuickSketch Windows hotkey tray helper (Ctrl+Shift+V on clipboard image, Ctrl+Alt+S anytime).",
  };
}

const server = new McpServer(
  {
    name: "agy-fast-sketch",
    version: "0.3.0",
  },
  {
    capabilities: {
      resources: {},
      tools: {},
    },
  }
);

// 1. UI Resource: serves the single-file interactive sketch app
server.registerResource(
  "AgyQuickSketch UI",
  APP_URI,
  {
    title: "AgyQuickSketch",
    description: "Interactive image sketch and annotation canvas",
    mimeType: APP_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = readFileSync(getAppHtmlPath(), "utf8");
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  }
);

// 2. Dynamic Resource Template: exposes saved annotated sketches as MCP image resources
server.registerResource(
  "Saved Sketches",
  new ResourceTemplate("sketch://{id}.png", {
    list: async () => {
      if (!existsSync(sketchesDir)) return { resources: [] };
      const files = readdirSync(sketchesDir)
        .filter((f) => f.endsWith(".png"))
        .map((f) => ({
          name: f,
          mtimeMs: statSync(join(sketchesDir, f)).mtimeMs,
        }))
        .sort((a, b) => b.mtimeMs - a.mtimeMs)
        .slice(0, 12);
      return {
        resources: files.map((f) => ({
          uri: `sketch://${f.name}`,
          name: f.name,
          mimeType: "image/png",
          description: "Annotated PNG saved by AgyQuickSketch",
        })),
      };
    },
  }),
  {
    title: "Annotated Sketch PNG",
    description: "An annotated PNG saved from AgyQuickSketch",
    mimeType: "image/png",
  },
  async (uri, variables) => {
    const rawId = Array.isArray(variables.id) ? variables.id[0] : String(variables.id ?? "");
    const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
    const filePath = join(sketchesDir, `${safeId}.png`);
    if (!safeId || !existsSync(filePath)) {
      throw new Error(`Sketch not found: ${uri.href}`);
    }
    const buf = readFileSync(filePath);
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "image/png",
          blob: buf.toString("base64"),
        },
      ],
    };
  }
);

// 3. Main Entrypoint Tool (aux_pane + global + model callable)
server.registerTool(
  "open_sketch",
  {
    title: "AgyQuickSketch",
    description:
      "Open AgyQuickSketch to annotate an image. Pass imagePath to load an image from disk, or fromClipboard=true to load the clipboard image. Respects the user's preferOnTopPopup setting when invoked with an image or explicit popup flag.",
    inputSchema: z.object({
      imagePath: z
        .string()
        .optional()
        .describe("Optional absolute path (or file:// URI) to an image to open for annotation."),
      fromClipboard: z
        .boolean()
        .optional()
        .describe("If true, preload whatever image is currently on the OS clipboard."),
      popup: z
        .boolean()
        .optional()
        .describe(
          "Override preferOnTopPopup setting: true forces floating popup window, false forces side pane."
        ),
      title: z.string().optional().describe("Optional label."),
    }),
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "AgyQuickSketch" },
          { type: "global", title: "AgyQuickSketch" },
        ],
      },
    },
  },
  async (args) => {
    const settings = readSettings(dataDir);
    const initialPath = args?.imagePath ? normalizeFilePath(args.imagePath) : null;
    const fromClipboard = Boolean(args?.fromClipboard);
    const isManualEntrypointLaunch =
      !initialPath && !fromClipboard && args?.popup === undefined && !args?.title;

    // Respect preferOnTopPopup when explicitly called with an image, fromClipboard, or popup=true
    const shouldLaunchPopup =
      args?.popup === true ||
      (args?.popup !== false && !isManualEntrypointLaunch && settings.preferOnTopPopup);

    let launchedPopup = false;
    if (shouldLaunchPopup) {
      const res = spawnFloatingPopup({
        sourceImage: initialPath,
        fromClipboard: !initialPath && fromClipboard,
        autoPaste: false,
      });
      launchedPopup = res.ok;
    }

    const text = launchedPopup
      ? `Opened AgyQuickSketch popup${initialPath ? ` with ${initialPath}` : ""}. Press Ctrl+S when done to save & copy PNG.`
      : initialPath
        ? `Opened AgyQuickSketch with image: ${initialPath}`
        : "Opened AgyQuickSketch side pane. Paste (Ctrl+V), pick Chat Images, or drop an image to sketch.";

    return {
      content: [{ type: "text", text }],
      structuredContent: {
        initialPath,
        fromClipboard,
        launchedPopup,
        settings,
      },
    };
  }
);

// 4. Settings tool (visible to model + app)
server.registerTool(
  "configure_sketch",
  {
    title: "Configure AgyQuickSketch",
    description:
      "Read or update AgyQuickSketch preferences: preferOnTopPopup (default true), autoPasteOnCtrlShiftV (default true), floatingPillMode ('toast' | 'pinned' | 'off', default 'pinned'), and warnOnUnsavedExit (default true).",
    inputSchema: z.object({
      preferOnTopPopup: z
        .boolean()
        .optional()
        .describe("If true, prefer launching the floating popup window over Antigravity."),
      autoPasteOnCtrlShiftV: z
        .boolean()
        .optional()
        .describe("If true, pressing Ctrl+S in a popup automatically pastes the annotated PNG into chat."),
      floatingPillMode: z
        .enum(["toast", "pinned", "off"])
        .optional()
        .describe("Floating Sketch button over Antigravity: 'pinned' (always visible while Antigravity is active, default), 'toast' (auto-show 6s on image copy/paste), or 'off'."),
      warnOnUnsavedExit: z
        .boolean()
        .optional()
        .describe("If true, warn before closing or resetting a window that still has unsaved edits."),
    }),
  },
  async (args) => {
    const patch: Partial<{
      preferOnTopPopup: boolean;
      autoPasteOnCtrlShiftV: boolean;
      floatingPillMode: "toast" | "pinned" | "off";
      warnOnUnsavedExit: boolean;
    }> = {};
    if (typeof args?.preferOnTopPopup === "boolean") {
      patch.preferOnTopPopup = args.preferOnTopPopup;
    }
    if (typeof args?.autoPasteOnCtrlShiftV === "boolean") {
      patch.autoPasteOnCtrlShiftV = args.autoPasteOnCtrlShiftV;
    }
    if (args?.floatingPillMode) {
      patch.floatingPillMode = args.floatingPillMode;
    }
    if (typeof args?.warnOnUnsavedExit === "boolean") {
      patch.warnOnUnsavedExit = args.warnOnUnsavedExit;
    }
    const next = Object.keys(patch).length > 0 ? writeSettings(dataDir, patch) : readSettings(dataDir);
    return {
      content: [
        {
          type: "text",
          text: `AgyQuickSketch settings: preferOnTopPopup=${next.preferOnTopPopup}, autoPasteOnCtrlShiftV=${next.autoPasteOnCtrlShiftV}, floatingPillMode=${next.floatingPillMode}, warnOnUnsavedExit=${next.warnOnUnsavedExit}`,
        },
      ],
      structuredContent: { ok: true, settings: next },
    };
  }
);

// 5. Hotkey daemon manager tool (visible to model + app)
server.registerTool(
  "manage_hotkey_daemon",
  {
    title: "Manage Hotkey Tray Helper",
    description:
      "Start, stop, or check the status of the Windows Ctrl+Shift+V / Ctrl+Alt+S AgyQuickSketch hotkey tray helper.",
    inputSchema: z.object({
      action: z.enum(["start", "stop", "status"]).default("status"),
    }),
  },
  async ({ action }) => {
    const res = manageHotkeyDaemon(action);
    return {
      content: [{ type: "text", text: res.message }],
      structuredContent: res,
    };
  }
);

// 6. App-only tools
server.registerTool(
  "save_sketch",
  {
    title: "Save Sketch",
    description: "Persist an annotated PNG image to local plugin storage.",
    inputSchema: z.object({
      imageBase64: z.string(),
      caption: z.string().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
    }),
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ imageBase64, caption, width, height }) => {
    const buf = stripDataUrlPrefix(imageBase64);
    if (buf.length === 0) {
      return { isError: true, content: [{ type: "text", text: "Empty image buffer." }] };
    }
    const saved = savePngBuffer(sketchesDir, buf);
    server.sendResourceListChanged();
    return {
      content: [{ type: "text", text: `Saved ${saved.filePath}` }],
      structuredContent: {
        ok: true,
        id: saved.id,
        filePath: saved.filePath,
        resourceUri: saved.resourceUri,
        bytes: buf.length,
        width: width ?? null,
        height: height ?? null,
        caption: caption ?? "",
      },
    };
  }
);

server.registerTool(
  "copy_sketch_to_clipboard",
  {
    title: "Copy Sketch to Clipboard",
    description: "Save and copy an annotated PNG image to the OS clipboard.",
    inputSchema: z.object({
      imageBase64: z.string(),
    }),
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ imageBase64 }) => {
    try {
      const buf = stripDataUrlPrefix(imageBase64);
      const saved = savePngBuffer(sketchesDir, buf);
      await copyPngFileToClipboard(saved.filePath, dataDir);
      return {
        content: [{ type: "text", text: `Copied ${saved.filePath} to clipboard.` }],
        structuredContent: { ok: true, filePath: saved.filePath, resourceUri: saved.resourceUri },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [{ type: "text", text: `Clipboard copy failed: ${msg}` }],
        structuredContent: { ok: false, error: msg },
      };
    }
  }
);

server.registerTool(
  "read_clipboard_image",
  {
    title: "Read Clipboard Image",
    description: "Read an image from the OS clipboard and return it as a base64 data URL.",
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ["app"] } },
  },
  async () => {
    const res = await readOsClipboardImage();
    return {
      content: [{ type: "text", text: res.ok ? "Loaded clipboard image." : res.error || "No image." }],
      structuredContent: res,
    };
  }
);

server.registerTool(
  "load_image_file",
  {
    title: "Load Image File",
    description: "Read an image file from disk and return it as a base64 data URL.",
    inputSchema: z.object({ path: z.string() }),
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ path }) => {
    const res = loadImageFromDisk(path);
    return {
      content: [{ type: "text", text: res.ok ? `Loaded ${res.fileName}` : res.error || "Failed." }],
      structuredContent: res,
    };
  }
);

server.registerTool(
  "list_recent_sketches",
  {
    title: "List Recent Sketches",
    description: "List recently saved annotated sketches.",
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ["app"] } },
  },
  async () => {
    const items = listRecentSketches(sketchesDir, 8);
    return {
      content: [{ type: "text", text: `${items.length} recent sketches.` }],
      structuredContent: { items },
    };
  }
);

server.registerTool(
  "list_chat_images",
  {
    title: "List Chat Uploaded Images",
    description: "List recent images uploaded by the user in Antigravity chats.",
    inputSchema: z.object({}),
    _meta: { ui: { visibility: ["app"] } },
  },
  async () => {
    const items = listChatUploadedImages(12);
    return {
      content: [{ type: "text", text: `${items.length} chat images found.` }],
      structuredContent: { items },
    };
  }
);

server.registerTool(
  "launch_popup",
  {
    title: "Pop Out Floating Window",
    description: "Launch AgyQuickSketch in a floating popup window.",
    inputSchema: z.object({
      imageBase64: z.string().optional(),
      fromClipboard: z.boolean().optional(),
    }),
    _meta: { ui: { visibility: ["app"] } },
  },
  async ({ imageBase64, fromClipboard }) => {
    let sourceImage: string | null = null;
    let deleteSource = false;
    if (imageBase64) {
      const tmpPath = join(tmpdir(), `agy-fast-sketch-pop-${randomBytes(4).toString("hex")}.png`);
      writeFileSync(tmpPath, stripDataUrlPrefix(imageBase64));
      sourceImage = tmpPath;
      deleteSource = true;
    }
    const res = spawnFloatingPopup({
      sourceImage,
      deleteSource,
      fromClipboard: !sourceImage && Boolean(fromClipboard),
      autoPaste: readSettings(dataDir).autoPasteOnCtrlShiftV,
    });
    return {
      content: [{ type: "text", text: res.ok ? "Launched floating popup." : res.error || "Failed." }],
      structuredContent: res,
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
