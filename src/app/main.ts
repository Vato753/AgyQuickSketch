import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps/app-with-deps";

type ToolKind =
  | "select"
  | "pen"
  | "highlighter"
  | "rect"
  | "ellipse"
  | "arrow"
  | "line"
  | "callout"
  | "text";

interface Point {
  x: number;
  y: number;
}

interface BaseShape {
  id: string;
  color: string;
  width: number;
}

interface StrokeShape extends BaseShape {
  type: "pen" | "highlighter";
  points: Point[];
}

interface BoxShape extends BaseShape {
  type: "rect" | "ellipse";
  fill: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface SegmentShape extends BaseShape {
  type: "line" | "arrow";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface CalloutShape extends BaseShape {
  type: "callout";
  x: number;
  y: number;
  number: number;
}

interface TextShape extends BaseShape {
  type: "text";
  x: number;
  y: number;
  text: string;
}

type Shape = StrokeShape | BoxShape | SegmentShape | CalloutShape | TextShape;

interface ListedImage {
  id: string;
  fileName: string;
  filePath: string;
  resourceUri?: string;
  createdAt: string;
}

interface SketchSettings {
  preferOnTopPopup: boolean;
  autoPasteOnCtrlShiftV: boolean;
  floatingPillMode?: "toast" | "pinned" | "off";
  warnOnUnsavedExit?: boolean;
}

interface ReelSlide {
  id: string;
  fileName: string;
  isStarting: boolean;
  alreadyPasted: boolean;
  originalDataUrl: string | null;
  baseImage: HTMLImageElement | null;
  imgW: number;
  imgH: number;
  isBlankCanvas: boolean;
  shapes: Shape[];
  undoStack: Shape[][];
  redoStack: Shape[][];
  selectedId: string | null;
  zoom: number;
  panX: number;
  panY: number;
  hasViewState: boolean;
  thumbUrl: string;
}

interface InitialSlideInit {
  id: string;
  fileName: string;
  dataUrl: string;
  alreadyPasted: boolean;
}

const PRESET_COLORS = [
  "#ff3b30",
  "#ff9500",
  "#ffcc00",
  "#34c759",
  "#32ade6",
  "#007aff",
  "#bf5af2",
  "#ffffff",
  "#111111",
];

// Detect popup mode (?mode=popup served by dist/popup.mjs)
const urlParams = new URLSearchParams(window.location.search);
const isPopupMode = urlParams.get("mode") === "popup";

// DOM elements
const stageEl = document.getElementById("stage") as HTMLElement;
const canvas = document.getElementById("canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const emptyStateEl = document.getElementById("empty-state") as HTMLElement;
const dropOverlayEl = document.getElementById("drop-overlay") as HTMLElement;
const textOverlayEl = document.getElementById("text-overlay") as HTMLElement;
const textInputEl = document.getElementById("text-input") as HTMLInputElement;
const toastEl = document.getElementById("toast") as HTMLElement;
const fileInputEl = document.getElementById("file-input") as HTMLInputElement;
const noteInputEl = document.getElementById("note-input") as HTMLInputElement;

const chatPopoverEl = document.getElementById("chat-popover") as HTMLElement;
const chatPopoverListEl = document.getElementById("chat-popover-list") as HTMLElement;
const btnChatAddAll = document.getElementById("btn-chat-add-all") as HTMLButtonElement;
const btnClosePopover = document.getElementById("btn-close-popover") as HTMLButtonElement;

const reelBarEl = document.getElementById("reel-bar") as HTMLElement;
const reelListEl = document.getElementById("reel-list") as HTMLElement;
const btnReelPaste = document.getElementById("btn-reel-paste") as HTMLButtonElement;
const btnReelBatch = document.getElementById("btn-reel-batch") as HTMLButtonElement;
const btnReelFile = document.getElementById("btn-reel-file") as HTMLButtonElement;
const btnReelChat = document.getElementById("btn-reel-chat") as HTMLButtonElement;

const btnPaste = document.getElementById("btn-paste") as HTMLButtonElement;
const btnChatImages = document.getElementById("btn-chat-images") as HTMLButtonElement;
const btnOpen = document.getElementById("btn-open") as HTMLButtonElement;
const btnBlank = document.getElementById("btn-blank") as HTMLButtonElement;
const emptyPaste = document.getElementById("empty-paste") as HTMLButtonElement;
const emptyChat = document.getElementById("empty-chat") as HTMLButtonElement;
const emptyOpen = document.getElementById("empty-open") as HTMLButtonElement;
const emptyBlank = document.getElementById("empty-blank") as HTMLButtonElement;
const btnUndo = document.getElementById("btn-undo") as HTMLButtonElement;
const btnRedo = document.getElementById("btn-redo") as HTMLButtonElement;
const btnClearMarks = document.getElementById("btn-clear-marks") as HTMLButtonElement;
const btnReset = document.getElementById("btn-reset") as HTMLButtonElement;
const btnFill = document.getElementById("btn-fill") as HTMLButtonElement;
const btnPreferPopup = document.getElementById("btn-prefer-popup") as HTMLButtonElement;
const btnPopout = document.getElementById("btn-popout") as HTMLButtonElement;
const btnZoomOut = document.getElementById("btn-zoom-out") as HTMLButtonElement;
const btnZoomFit = document.getElementById("btn-zoom-fit") as HTMLButtonElement;
const btnZoomIn = document.getElementById("btn-zoom-in") as HTMLButtonElement;

const btnPopupDone = document.getElementById("btn-popup-done") as HTMLButtonElement;
const btnPopupDiscard = document.getElementById("btn-popup-discard") as HTMLButtonElement;
const btnPopupCancel = document.getElementById("btn-popup-cancel") as HTMLButtonElement;
const btnAttach = document.getElementById("btn-attach") as HTMLButtonElement;
const btnSend = document.getElementById("btn-send") as HTMLButtonElement;
const btnCopy = document.getElementById("btn-copy") as HTMLButtonElement;
const btnDownload = document.getElementById("btn-download") as HTMLButtonElement;
const attachedPill = document.getElementById("attached-pill") as HTMLElement;
const btnClearAttach = document.getElementById("btn-clear-attach") as HTMLButtonElement;
const confirmModalEl = document.getElementById("confirm-modal") as HTMLElement;
const confirmModalTitleEl = document.getElementById("confirm-modal-title") as HTMLElement;
const confirmModalMsgEl = document.getElementById("confirm-modal-msg") as HTMLElement;
const confirmNeverWrapEl = document.getElementById("confirm-never-wrap") as HTMLElement;
const chkConfirmNeverEl = document.getElementById("chk-confirm-never") as HTMLInputElement;
const btnConfirmKeep = document.getElementById("btn-confirm-keep") as HTMLButtonElement;
const btnConfirmReplace = document.getElementById("btn-confirm-replace") as HTMLButtonElement;

const colorSwatchesEl = document.getElementById("color-swatches") as HTMLElement;
const customColorEl = document.getElementById("custom-color") as HTMLInputElement;
const sizeSliderEl = document.getElementById("size-slider") as HTMLInputElement;
const recentWrapEl = document.getElementById("recent-wrap") as HTMLElement;
const recentListEl = document.getElementById("recent-list") as HTMLElement;

// App state
let activeTool: ToolKind = "pen";
let activeColor = PRESET_COLORS[0];
let activeWidth = 4;
let fillEnabled = false;

let baseImage: HTMLImageElement | null = null;
let imgW = 0;
let imgH = 0;
let isBlankCanvas = false;
const blankBgColor = "#1a1f29";

let shapes: Shape[] = [];
let undoStack: Shape[][] = [];
let redoStack: Shape[][] = [];
let selectedId: string | null = null;
let activeDraft: Shape | null = null;

// Viewport transform
let zoom = 1;
let panX = 0;
let panY = 0;
let isSpaceDown = false;
let isPanning = false;
let panStartScreen: Point = { x: 0, y: 0 };
let panStartOffset: Point = { x: 0, y: 0 };

type HandleId = "p1" | "p2" | "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

interface HandlePoint {
  id: HandleId;
  x: number;
  y: number;
  cursor: string;
}

// Manipulating selected shape
let manipMode: "none" | "move" | "handle" = "none";
let activeHandle: HandleId | null = null;
let manipSnapshot: Shape | null = null;
let dragLastImg: Point = { x: 0, y: 0 };
let dragMoved = false;
let hoverCursor: string | null = null;

// Pending inline text position / edit target
let pendingTextPos: Point | null = null;
let editingTextShapeId: string | null = null;

// Multi-image reel state
let slides: ReelSlide[] = [];
let activeSlideIndex = -1;
let initialOriginals: Array<{ dataUrl: string; alreadyPasted: boolean }> = [];
let availableBatchCount = 0;

interface IncomingLaunchEvent {
  launchId: string;
  autoPaste: boolean;
  initialSlides: InitialSlideInit[];
}

// Host / Popup runtime state
let hostConnected = false;
let canUpdateContext = false;
let canSendMessage = false;
let canServerTools = false;
let popupAutoPaste = false;
let settings: SketchSettings = {
  preferOnTopPopup: true,
  autoPasteOnCtrlShiftV: true,
  warnOnUnsavedExit: true,
};
let isBusy = false;
let allowCloseWithoutPrompt = false;
let confirmModalMode: "none" | "incoming" | "exit" | "reset" = "none";
let pendingIncomingLaunch: IncomingLaunchEvent | null = null;

let toastTimer: number | null = null;

function showToast(msg: string, isError = false, ms = 2400): void {
  toastEl.textContent = msg;
  toastEl.classList.toggle("error", isError);
  toastEl.classList.remove("hidden");
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.add("hidden");
    toastTimer = null;
  }, ms);
}

function makeId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function cloneShapes(list: Shape[]): Shape[] {
  return JSON.parse(JSON.stringify(list));
}

function pushUndo(): void {
  undoStack.push(cloneShapes(shapes));
  if (undoStack.length > 80) undoStack.shift();
  redoStack = [];
  updateButtons();
}

function getActiveSlide(): ReelSlide | null {
  return activeSlideIndex >= 0 && activeSlideIndex < slides.length ? slides[activeSlideIndex] : null;
}

function renderSlideToPng(slide: ReelSlide, includeShapes: boolean): string {
  const out = document.createElement("canvas");
  out.width = slide.imgW;
  out.height = slide.imgH;
  const octx = out.getContext("2d")!;
  if (slide.baseImage) {
    octx.drawImage(slide.baseImage, 0, 0, slide.imgW, slide.imgH);
  } else {
    octx.fillStyle = blankBgColor;
    octx.fillRect(0, 0, slide.imgW, slide.imgH);
  }
  if (includeShapes && slide.shapes.length > 0) {
    const resScale = Math.max(1, Math.hypot(slide.imgW, slide.imgH) / 1100);
    for (const s of slide.shapes) {
      renderShape(octx, s, resScale);
    }
  }
  return out.toDataURL("image/png");
}

function generateSlideThumb(slide: ReelSlide): string {
  const tw = 140;
  const th = 92;
  const out = document.createElement("canvas");
  out.width = tw;
  out.height = th;
  const octx = out.getContext("2d")!;
  octx.fillStyle = "#11161f";
  octx.fillRect(0, 0, tw, th);
  if (slide.imgW > 0 && slide.imgH > 0) {
    const scale = Math.min(tw / slide.imgW, th / slide.imgH);
    const dw = slide.imgW * scale;
    const dh = slide.imgH * scale;
    const ox = (tw - dw) / 2;
    const oy = (th - dh) / 2;
    octx.save();
    octx.translate(ox, oy);
    octx.scale(scale, scale);
    if (slide.baseImage) {
      octx.drawImage(slide.baseImage, 0, 0, slide.imgW, slide.imgH);
    } else {
      octx.fillStyle = blankBgColor;
      octx.fillRect(0, 0, slide.imgW, slide.imgH);
    }
    const resScale = Math.max(1, Math.hypot(slide.imgW, slide.imgH) / 1100);
    for (const s of slide.shapes) {
      renderShape(octx, s, resScale);
    }
    octx.restore();
  }
  return out.toDataURL("image/png");
}

function syncCurrentSlideState(refreshThumb = true): void {
  const slide = getActiveSlide();
  if (!slide) return;
  slide.shapes = cloneShapes(shapes);
  slide.undoStack = undoStack.map((u) => cloneShapes(u));
  slide.redoStack = redoStack.map((r) => cloneShapes(r));
  slide.selectedId = selectedId;
  slide.zoom = zoom;
  slide.panX = panX;
  slide.panY = panY;
  slide.hasViewState = hasDocument();
  if (refreshThumb) {
    slide.thumbUrl = generateSlideThumb(slide);
  }
}

function onShapesMutated(): void {
  syncCurrentSlideState(true);
  renderReel();
  updateButtons();
}

function getResScale(): number {
  if (!imgW || !imgH) return 1;
  return Math.max(1, Math.hypot(imgW, imgH) / 1100);
}

function hasDocument(): boolean {
  return imgW > 0 && imgH > 0;
}

function contrastTextColor(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  return luma > 165 ? "#111111" : "#ffffff";
}

function hexWithAlpha(hex: string, alpha: number): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function screenToImage(clientX: number, clientY: number): Point {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (clientX - rect.left - panX) / zoom,
    y: (clientY - rect.top - panY) / zoom,
  };
}

function imageToStage(pt: Point): Point {
  return {
    x: pt.x * zoom + panX,
    y: pt.y * zoom + panY,
  };
}

function resizeCanvas(): void {
  const rect = stageEl.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.floor(rect.width));
  const h = Math.max(1, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  render();
}

function fitToView(): void {
  if (!hasDocument()) return;
  const rect = stageEl.getBoundingClientRect();
  const pad = 24;
  const availW = Math.max(40, rect.width - pad * 2);
  const availH = Math.max(40, rect.height - pad * 2);
  zoom = Math.min(availW / imgW, availH / imgH, 2);
  if (zoom <= 0 || !Number.isFinite(zoom)) zoom = 1;
  panX = (rect.width - imgW * zoom) / 2;
  panY = (rect.height - imgH * zoom) / 2;
  updateZoomLabel();
  render();
}

function setZoomAround(newZoom: number, pivotStageX: number, pivotStageY: number): void {
  if (!hasDocument()) return;
  const clamped = Math.max(0.1, Math.min(12, newZoom));
  const imgX = (pivotStageX - panX) / zoom;
  const imgY = (pivotStageY - panY) / zoom;
  zoom = clamped;
  panX = pivotStageX - imgX * zoom;
  panY = pivotStageY - imgY * zoom;
  updateZoomLabel();
  render();
}

function updateZoomLabel(): void {
  btnZoomFit.textContent = hasDocument() ? `${Math.round(zoom * 100)}%` : "Fit";
}

function renderShape(c: CanvasRenderingContext2D, s: Shape, resScale: number): void {
  const sw = Math.max(1, s.width * resScale);
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";

  if (s.type === "pen" || s.type === "highlighter") {
    if (s.points.length === 0) {
      c.restore();
      return;
    }
    const isHi = s.type === "highlighter";
    c.strokeStyle = isHi ? hexWithAlpha(s.color, 0.36) : s.color;
    c.lineWidth = isHi ? sw * 3.4 : sw;
    c.beginPath();
    if (s.points.length === 1) {
      c.fillStyle = c.strokeStyle;
      c.arc(s.points[0].x, s.points[0].y, c.lineWidth / 2, 0, Math.PI * 2);
      c.fill();
    } else {
      c.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length - 1; i++) {
        const midX = (s.points[i].x + s.points[i + 1].x) / 2;
        const midY = (s.points[i].y + s.points[i + 1].y) / 2;
        c.quadraticCurveTo(s.points[i].x, s.points[i].y, midX, midY);
      }
      const last = s.points[s.points.length - 1];
      c.lineTo(last.x, last.y);
      c.stroke();
    }
  } else if (s.type === "rect") {
    const x = Math.min(s.x1, s.x2);
    const y = Math.min(s.y1, s.y2);
    const w = Math.abs(s.x2 - s.x1);
    const h = Math.abs(s.y2 - s.y1);
    if (s.fill) {
      c.fillStyle = hexWithAlpha(s.color, 0.22);
      c.fillRect(x, y, w, h);
    }
    c.strokeStyle = s.color;
    c.lineWidth = sw;
    c.strokeRect(x, y, w, h);
  } else if (s.type === "ellipse") {
    const cx = (s.x1 + s.x2) / 2;
    const cy = (s.y1 + s.y2) / 2;
    const rx = Math.abs(s.x2 - s.x1) / 2;
    const ry = Math.abs(s.y2 - s.y1) / 2;
    c.beginPath();
    c.ellipse(cx, cy, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
    if (s.fill) {
      c.fillStyle = hexWithAlpha(s.color, 0.22);
      c.fill();
    }
    c.strokeStyle = s.color;
    c.lineWidth = sw;
    c.stroke();
  } else if (s.type === "line" || s.type === "arrow") {
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const len = Math.hypot(dx, dy);
    c.strokeStyle = s.color;
    c.fillStyle = s.color;
    c.lineWidth = sw;

    if (s.type === "arrow" && len > 2) {
      const angle = Math.atan2(dy, dx);
      const headLen = Math.min(len * 0.65, Math.max(sw * 3.8, 14 * resScale));
      const headHalfAngle = Math.PI / 7;
      const shaftEndX = s.x2 - Math.cos(angle) * headLen * 0.65;
      const shaftEndY = s.y2 - Math.sin(angle) * headLen * 0.65;

      c.beginPath();
      c.moveTo(s.x1, s.y1);
      c.lineTo(shaftEndX, shaftEndY);
      c.stroke();

      c.beginPath();
      c.moveTo(s.x2, s.y2);
      c.lineTo(
        s.x2 - headLen * Math.cos(angle - headHalfAngle),
        s.y2 - headLen * Math.sin(angle - headHalfAngle)
      );
      c.lineTo(
        s.x2 - headLen * Math.cos(angle + headHalfAngle),
        s.y2 - headLen * Math.sin(angle + headHalfAngle)
      );
      c.closePath();
      c.fill();
    } else {
      c.beginPath();
      c.moveTo(s.x1, s.y1);
      c.lineTo(s.x2, s.y2);
      c.stroke();
    }
  } else if (s.type === "callout") {
    const r = Math.max(13 * resScale, sw * 2.7);
    c.shadowColor = "rgba(0, 0, 0, 0.38)";
    c.shadowBlur = 6 * resScale;
    c.shadowOffsetY = 2 * resScale;
    c.fillStyle = s.color;
    c.beginPath();
    c.arc(s.x, s.y, r, 0, Math.PI * 2);
    c.fill();

    c.shadowColor = "transparent";
    c.lineWidth = Math.max(1.8 * resScale, sw * 0.35);
    c.strokeStyle = contrastTextColor(s.color);
    c.stroke();

    c.fillStyle = contrastTextColor(s.color);
    c.font = `700 ${Math.round(r * 1.15)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(String(s.number), s.x, s.y + r * 0.04);
  } else if (s.type === "text") {
    const fontSize = Math.max(16 * resScale, (12 + s.width * 2.2) * resScale);
    c.font = `700 ${Math.round(fontSize)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
    c.textAlign = "left";
    c.textBaseline = "middle";
    const metrics = c.measureText(s.text);
    const padX = fontSize * 0.38;
    const padY = fontSize * 0.24;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize * 1.15 + padY * 2;
    const bx = s.x - padX;
    const by = s.y - boxH / 2;
    const darkText = contrastTextColor(s.color) === "#111111";

    c.fillStyle = darkText ? "rgba(15, 23, 42, 0.84)" : "rgba(255, 255, 255, 0.88)";
    drawRoundedRect(c, bx, by, boxW, boxH, fontSize * 0.24);
    c.fill();

    c.strokeStyle = hexWithAlpha(s.color, 0.85);
    c.lineWidth = Math.max(1.5 * resScale, sw * 0.32);
    c.stroke();

    c.fillStyle = s.color;
    c.fillText(s.text, s.x, s.y + fontSize * 0.04);
  }

  c.restore();
}

function drawRoundedRect(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rad, y);
  c.lineTo(x + w - rad, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad);
  c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad);
  c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

function getShapeBounds(s: Shape, resScale: number): { x: number; y: number; w: number; h: number } {
  const sw = Math.max(1, s.width * resScale);
  if (s.type === "pen" || s.type === "highlighter") {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = s.type === "highlighter" ? sw * 1.8 : sw;
    return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
  }
  if (s.type === "rect" || s.type === "ellipse" || s.type === "line" || s.type === "arrow") {
    const x = Math.min(s.x1, s.x2) - sw;
    const y = Math.min(s.y1, s.y2) - sw;
    return {
      x,
      y,
      w: Math.abs(s.x2 - s.x1) + sw * 2,
      h: Math.abs(s.y2 - s.y1) + sw * 2,
    };
  }
  if (s.type === "callout") {
    const r = Math.max(13 * resScale, sw * 2.7) + 4 * resScale;
    return { x: s.x - r, y: s.y - r, w: r * 2, h: r * 2 };
  }
  const fontSize = Math.max(16 * resScale, (12 + s.width * 2.2) * resScale);
  ctx.save();
  ctx.font = `700 ${Math.round(fontSize)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  const tw = ctx.measureText(s.text).width;
  ctx.restore();
  const padX = fontSize * 0.4;
  const boxH = fontSize * 1.65;
  return { x: s.x - padX, y: s.y - boxH / 2, w: tw + padX * 2, h: boxH };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function hitTestShape(pt: Point, s: Shape, resScale: number): boolean {
  const tol = Math.max(8 / zoom, s.width * resScale * 1.2);
  if (s.type === "pen" || s.type === "highlighter") {
    const hitTol = s.type === "highlighter" ? tol * 2 : tol;
    for (let i = 0; i < s.points.length; i++) {
      const a = s.points[i];
      const b = s.points[Math.min(i + 1, s.points.length - 1)];
      if (distToSegment(pt, a, b) <= hitTol) return true;
    }
    return false;
  }
  if (s.type === "line" || s.type === "arrow") {
    return distToSegment(pt, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }) <= tol * 1.3;
  }
  if (s.type === "callout") {
    const r = Math.max(13 * resScale, s.width * resScale * 2.7) + 4 / zoom;
    return Math.hypot(pt.x - s.x, pt.y - s.y) <= r;
  }
  const b = getShapeBounds(s, resScale);
  return (
    pt.x >= b.x - 4 / zoom &&
    pt.x <= b.x + b.w + 4 / zoom &&
    pt.y >= b.y - 4 / zoom &&
    pt.y <= b.y + b.h + 4 / zoom
  );
}

function getShapeHandles(s: Shape, resScale: number): HandlePoint[] {
  if (s.type === "line" || s.type === "arrow") {
    return [
      { id: "p1", x: s.x1, y: s.y1, cursor: "grab" },
      { id: "p2", x: s.x2, y: s.y2, cursor: "grab" },
    ];
  }
  if (s.type === "rect" || s.type === "ellipse") {
    const x1 = Math.min(s.x1, s.x2);
    const x2 = Math.max(s.x1, s.x2);
    const y1 = Math.min(s.y1, s.y2);
    const y2 = Math.max(s.y1, s.y2);
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    return [
      { id: "nw", x: x1, y: y1, cursor: "nwse-resize" },
      { id: "n", x: mx, y: y1, cursor: "ns-resize" },
      { id: "ne", x: x2, y: y1, cursor: "nesw-resize" },
      { id: "e", x: x2, y: my, cursor: "ew-resize" },
      { id: "se", x: x2, y: y2, cursor: "nwse-resize" },
      { id: "s", x: mx, y: y2, cursor: "ns-resize" },
      { id: "sw", x: x1, y: y2, cursor: "nesw-resize" },
      { id: "w", x: x1, y: my, cursor: "ew-resize" },
    ];
  }
  if (s.type === "pen" || s.type === "highlighter") {
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of s.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (!Number.isFinite(minX)) return [];
    return [
      { id: "nw", x: minX, y: minY, cursor: "nwse-resize" },
      { id: "ne", x: maxX, y: minY, cursor: "nesw-resize" },
      { id: "se", x: maxX, y: maxY, cursor: "nwse-resize" },
      { id: "sw", x: minX, y: maxY, cursor: "nesw-resize" },
    ];
  }
  if (s.type === "callout") {
    const r = Math.max(13 * resScale, s.width * resScale * 2.7);
    return [{ id: "e", x: s.x + r, y: s.y, cursor: "ew-resize" }];
  }
  const b = getShapeBounds(s, resScale);
  return [{ id: "se", x: b.x + b.w, y: b.y + b.h, cursor: "nwse-resize" }];
}

function hitTestHandle(pt: Point, s: Shape, resScale: number): HandlePoint | null {
  const handles = getShapeHandles(s, resScale);
  const rad = Math.max(10 / zoom, 8);
  let best: HandlePoint | null = null;
  let bestDist = Infinity;
  for (const h of handles) {
    const d = Math.hypot(pt.x - h.x, pt.y - h.y);
    if (d <= rad && d < bestDist) {
      bestDist = d;
      best = h;
    }
  }
  return best;
}

function applyHandleDrag(
  orig: Shape,
  target: Shape,
  handle: HandleId,
  pt: Point,
  shiftKey: boolean,
  resScale: number
): void {
  if ((orig.type === "line" || orig.type === "arrow") && (target.type === "line" || target.type === "arrow")) {
    const anchor = handle === "p1" ? { x: orig.x2, y: orig.y2 } : { x: orig.x1, y: orig.y1 };
    let nx = pt.x;
    let ny = pt.y;
    if (shiftKey) {
      const dx = nx - anchor.x;
      const dy = ny - anchor.y;
      const len = Math.hypot(dx, dy);
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      nx = anchor.x + Math.cos(angle) * len;
      ny = anchor.y + Math.sin(angle) * len;
    }
    if (handle === "p1") {
      target.x1 = nx;
      target.y1 = ny;
    } else {
      target.x2 = nx;
      target.y2 = ny;
    }
    return;
  }

  if ((orig.type === "rect" || orig.type === "ellipse") && (target.type === "rect" || target.type === "ellipse")) {
    let minX = Math.min(orig.x1, orig.x2);
    let maxX = Math.max(orig.x1, orig.x2);
    let minY = Math.min(orig.y1, orig.y2);
    let maxY = Math.max(orig.y1, orig.y2);

    if (handle.includes("w")) minX = pt.x;
    if (handle.includes("e")) maxX = pt.x;
    if (handle.includes("n")) minY = pt.y;
    if (handle.includes("s")) maxY = pt.y;

    if (shiftKey && handle.length === 2) {
      const ax = handle.includes("w") ? Math.max(orig.x1, orig.x2) : Math.min(orig.x1, orig.x2);
      const ay = handle.includes("n") ? Math.max(orig.y1, orig.y2) : Math.min(orig.y1, orig.y2);
      const side = Math.max(Math.abs(pt.x - ax), Math.abs(pt.y - ay));
      const sx = handle.includes("w") ? -1 : 1;
      const sy = handle.includes("n") ? -1 : 1;
      minX = ax;
      minY = ay;
      maxX = ax + sx * side;
      maxY = ay + sy * side;
    }

    target.x1 = minX;
    target.y1 = minY;
    target.x2 = maxX;
    target.y2 = maxY;
    return;
  }

  if ((orig.type === "pen" || orig.type === "highlighter") && (target.type === "pen" || target.type === "highlighter")) {
    let oMinX = Infinity,
      oMinY = Infinity,
      oMaxX = -Infinity,
      oMaxY = -Infinity;
    for (const p of orig.points) {
      if (p.x < oMinX) oMinX = p.x;
      if (p.y < oMinY) oMinY = p.y;
      if (p.x > oMaxX) oMaxX = p.x;
      if (p.y > oMaxY) oMaxY = p.y;
    }
    const anchorX = handle.includes("w") ? oMaxX : oMinX;
    const anchorY = handle.includes("n") ? oMaxY : oMinY;
    const dragOrigX = handle.includes("w") ? oMinX : oMaxX;
    const dragOrigY = handle.includes("n") ? oMinY : oMaxY;
    const oldW = dragOrigX - anchorX;
    const oldH = dragOrigY - anchorY;
    const newW = pt.x - anchorX;
    const newH = pt.y - anchorY;
    const sx = Math.abs(oldW) < 4 ? 1 : newW / oldW;
    const sy = Math.abs(oldH) < 4 ? 1 : newH / oldH;
    for (let i = 0; i < orig.points.length; i++) {
      target.points[i].x = anchorX + (orig.points[i].x - anchorX) * sx;
      target.points[i].y = anchorY + (orig.points[i].y - anchorY) * sy;
    }
    return;
  }

  if (orig.type === "callout" && target.type === "callout") {
    const dist = Math.max(12 * resScale, Math.abs(pt.x - orig.x));
    const nextW = Math.round(Math.max(1, Math.min(24, dist / (2.7 * resScale))));
    target.width = nextW;
    return;
  }

  if (orig.type === "text" && target.type === "text") {
    const ob = getShapeBounds(orig, resScale);
    const scale = Math.max(0.35, Math.max((pt.x - ob.x) / Math.max(16, ob.w), (pt.y - ob.y) / Math.max(16, ob.h)));
    const origFont = Math.max(16 * resScale, (12 + orig.width * 2.2) * resScale);
    const targetFont = origFont * scale;
    const nextW = Math.round(Math.max(1, Math.min(24, (targetFont / resScale - 12) / 2.2)));
    target.width = nextW;
  }
}

function translateShape(s: Shape, dx: number, dy: number): void {
  if (s.type === "pen" || s.type === "highlighter") {
    for (const p of s.points) {
      p.x += dx;
      p.y += dy;
    }
  } else if (s.type === "rect" || s.type === "ellipse" || s.type === "line" || s.type === "arrow") {
    s.x1 += dx;
    s.y1 += dy;
    s.x2 += dx;
    s.y2 += dy;
  } else {
    s.x += dx;
    s.y += dy;
  }
}

function render(): void {
  const dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);

  if (!hasDocument()) return;

  ctx.save();
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = 18 / zoom;
  ctx.fillStyle = isBlankCanvas ? blankBgColor : "#ffffff";
  ctx.fillRect(0, 0, imgW, imgH);
  ctx.restore();

  if (baseImage) {
    ctx.drawImage(baseImage, 0, 0, imgW, imgH);
  } else if (isBlankCanvas) {
    ctx.fillStyle = blankBgColor;
    ctx.fillRect(0, 0, imgW, imgH);
    ctx.fillStyle = "rgba(148, 163, 184, 0.16)";
    for (let x = 32; x < imgW; x += 32) {
      for (let y = 32; y < imgH; y += 32) {
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  const resScale = getResScale();
  for (const s of shapes) {
    renderShape(ctx, s, resScale);
  }
  if (activeDraft) {
    renderShape(ctx, activeDraft, resScale);
  }

  if (selectedId) {
    const sel = shapes.find((s) => s.id === selectedId);
    if (sel) {
      ctx.save();
      if (sel.type === "line" || sel.type === "arrow") {
        ctx.strokeStyle = "rgba(56, 189, 248, 0.72)";
        ctx.lineWidth = 1.4 / zoom;
        ctx.setLineDash([4 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(sel.x1, sel.y1);
        ctx.lineTo(sel.x2, sel.y2);
        ctx.stroke();
      } else {
        const b = getShapeBounds(sel, resScale);
        const pad = 5 / zoom;
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.6 / zoom;
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
      }

      if (activeTool === "select") {
        ctx.setLineDash([]);
        const handles = getShapeHandles(sel, resScale);
        const hr = 4.6 / zoom;
        ctx.lineWidth = 1.6 / zoom;
        for (const h of handles) {
          ctx.fillStyle = "#ffffff";
          ctx.strokeStyle = "#38bdf8";
          ctx.beginPath();
          ctx.arc(h.x, h.y, hr, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }

  ctx.restore();
}

function exportPngDataUrl(): string {
  const out = document.createElement("canvas");
  out.width = imgW;
  out.height = imgH;
  const octx = out.getContext("2d")!;
  if (baseImage) {
    octx.drawImage(baseImage, 0, 0, imgW, imgH);
  } else {
    octx.fillStyle = blankBgColor;
    octx.fillRect(0, 0, imgW, imgH);
  }
  const resScale = getResScale();
  for (const s of shapes) {
    renderShape(octx, s, resScale);
  }
  return out.toDataURL("image/png");
}

function renderReel(): void {
  const showReel = slides.length > 0 || isPopupMode;
  reelBarEl.classList.toggle("hidden", !showReel);
  btnReelBatch.classList.toggle("hidden", !isPopupMode || availableBatchCount <= 0);
  if (availableBatchCount > 0) {
    btnReelBatch.textContent = `+ Batch (${availableBatchCount})`;
  }

  if (!showReel) return;

  reelListEl.innerHTML = "";
  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    const card = document.createElement("div");
    card.className = "reel-thumb" + (i === activeSlideIndex ? " active" : "");
    card.title = `${slide.fileName} (${slide.imgW}×${slide.imgH})${
      slide.shapes.length > 0 ? ` • ${slide.shapes.length} mark(s)` : ""
    }`;

    const img = document.createElement("img");
    img.src = slide.thumbUrl;
    img.alt = slide.fileName;
    card.appendChild(img);

    const idxBadge = document.createElement("span");
    idxBadge.className = "reel-index";
    idxBadge.textContent = String(i + 1);
    card.appendChild(idxBadge);

    if (slide.shapes.length > 0) {
      const editBadge = document.createElement("span");
      editBadge.className = "reel-edited-badge";
      editBadge.textContent = String(slide.shapes.length);
      card.appendChild(editBadge);
    }

    const removeBtn = document.createElement("button");
    removeBtn.className = "reel-remove";
    removeBtn.textContent = "×";
    removeBtn.title = "Remove from reel";
    removeBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      removeSlideAt(i);
    });
    card.appendChild(removeBtn);

    card.addEventListener("click", () => {
      if (i !== activeSlideIndex) {
        activateSlide(i);
      }
    });

    reelListEl.appendChild(card);
  }
}

function activateSlide(index: number): void {
  if (index < 0 || index >= slides.length) return;
  if (activeSlideIndex >= 0 && activeSlideIndex < slides.length && activeSlideIndex !== index) {
    syncCurrentSlideState(true);
  }
  cancelTextInput();
  closeChatPopover();
  activeSlideIndex = index;
  const slide = slides[index];
  baseImage = slide.baseImage;
  isBlankCanvas = slide.isBlankCanvas;
  imgW = slide.imgW;
  imgH = slide.imgH;
  shapes = cloneShapes(slide.shapes);
  undoStack = slide.undoStack.map((u) => cloneShapes(u));
  redoStack = slide.redoStack.map((r) => cloneShapes(r));
  selectedId = slide.selectedId;
  activeDraft = null;

  emptyStateEl.classList.add("hidden");
  if (slide.hasViewState) {
    zoom = slide.zoom;
    panX = slide.panX;
    panY = slide.panY;
    updateZoomLabel();
    render();
  } else {
    fitToView();
    slide.zoom = zoom;
    slide.panX = panX;
    slide.panY = panY;
    slide.hasViewState = true;
  }
  renderReel();
  updateButtons();

  const activeEl = reelListEl.children[index] as HTMLElement | undefined;
  activeEl?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function removeSlideAt(index: number): void {
  if (index < 0 || index >= slides.length) return;
  if (index === activeSlideIndex) {
    syncCurrentSlideState(false);
  }
  slides.splice(index, 1);
  if (slides.length === 0) {
    activeSlideIndex = -1;
    resetCanvas();
    return;
  }
  const nextIdx =
    index < activeSlideIndex
      ? activeSlideIndex - 1
      : index === activeSlideIndex
        ? Math.min(index, slides.length - 1)
        : activeSlideIndex;
  activeSlideIndex = -1; // avoid double sync into deleted index
  activateSlide(nextIdx);
}

function appendDataUrlSlide(
  dataUrl: string,
  label = "image.png",
  opts: { select?: boolean; isStarting?: boolean; alreadyPasted?: boolean; silent?: boolean } = {}
): Promise<ReelSlide | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const slide: ReelSlide = {
        id: makeId(),
        fileName: label,
        isStarting: opts.isStarting ?? true,
        alreadyPasted: opts.alreadyPasted ?? false,
        originalDataUrl: dataUrl,
        baseImage: img,
        imgW: w,
        imgH: h,
        isBlankCanvas: false,
        shapes: [],
        undoStack: [],
        redoStack: [],
        selectedId: null,
        zoom: 1,
        panX: 0,
        panY: 0,
        hasViewState: false,
        thumbUrl: "",
      };
      slide.thumbUrl = generateSlideThumb(slide);
      slides.push(slide);
      if (opts.select !== false) {
        activateSlide(slides.length - 1);
      } else {
        if (activeSlideIndex === -1 && slides.length === 1) {
          activateSlide(0);
        } else {
          renderReel();
          updateButtons();
        }
      }
      if (!opts.silent && label) {
        showToast(`Added ${label} (${w}×${h}) • ${slides.length} in reel`);
      }
      resolve(slide);
    };
    img.onerror = () => {
      showToast("Could not decode image.", true);
      resolve(null);
    };
    img.src = dataUrl;
  });
}

function loadDataUrlImage(dataUrl: string, label?: string): void {
  void appendDataUrlSlide(dataUrl, label || "image.png", { select: true, isStarting: true });
}

function loadFileObject(file: File): void {
  if (!file.type.startsWith("image/")) {
    showToast("Please drop or pick an image file.", true);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === "string") {
      void appendDataUrlSlide(reader.result, file.name, { select: true, isStarting: true });
    }
  };
  reader.readAsDataURL(file);
}

function startBlankCanvas(): void {
  const slide: ReelSlide = {
    id: makeId(),
    fileName: `blank-${slides.length + 1}.png`,
    isStarting: false,
    alreadyPasted: false,
    originalDataUrl: null,
    baseImage: null,
    imgW: 1280,
    imgH: 800,
    isBlankCanvas: true,
    shapes: [],
    undoStack: [],
    redoStack: [],
    selectedId: null,
    zoom: 1,
    panX: 0,
    panY: 0,
    hasViewState: false,
    thumbUrl: "",
  };
  slide.thumbUrl = generateSlideThumb(slide);
  slides.push(slide);
  activateSlide(slides.length - 1);
  showToast("Blank 1280×800 canvas added");
}

function resetCanvas(): void {
  slides = [];
  activeSlideIndex = -1;
  baseImage = null;
  isBlankCanvas = false;
  imgW = 0;
  imgH = 0;
  shapes = [];
  undoStack = [];
  redoStack = [];
  selectedId = null;
  activeDraft = null;
  cancelTextInput();
  emptyStateEl.classList.remove("hidden");
  renderReel();
  updateButtons();
  updateZoomLabel();
  render();
  void refreshRecentSketches();
}

function syncSettingsUi(): void {
  btnPreferPopup.classList.toggle("active", settings.preferOnTopPopup);
  btnPreferPopup.title = settings.preferOnTopPopup
    ? "Prefer Floating Popup Window: ON (opens in front, unpins automatically; click for side pane)"
    : "Prefer Floating Popup Window: OFF (click to prefer floating popup window)";
}

function updateButtons(): void {
  const hasDoc = hasDocument();
  const totalCount = slides.length;
  btnUndo.disabled = undoStack.length === 0;
  btnRedo.disabled = redoStack.length === 0;
  btnClearMarks.disabled = !hasDoc || shapes.length === 0;
  btnReset.disabled = totalCount === 0 && !hasDoc;
  btnCopy.disabled = !hasDoc || isBusy;
  btnDownload.disabled = !hasDoc || isBusy;

  const hasOriginalSet = slides.length > 0 || initialOriginals.length > 0;
  const origCount = slides.length > 0 ? slides.length : initialOriginals.length;

  if (isPopupMode) {
    btnPopout.classList.add("hidden");
    noteInputEl.classList.add("hidden");
    btnAttach.classList.add("hidden");
    btnSend.classList.add("hidden");
    btnPopupDone.classList.remove("hidden");
    btnPopupCancel.classList.remove("hidden");
    btnPopupDiscard.classList.toggle("hidden", !hasOriginalSet);
    btnPopupDone.textContent =
      totalCount > 1
        ? popupAutoPaste
          ? `Save & Insert ${totalCount} (Ctrl+S)`
          : `Save ${totalCount} & Copy (Ctrl+S)`
        : popupAutoPaste
          ? "Save & Paste (Ctrl+S)"
          : "Save & Copy (Ctrl+S)";
    btnPopupDone.disabled = !hasDoc || isBusy;
    btnPopupDiscard.textContent =
      origCount > 1 ? `Exit & Paste Originals (${origCount})` : "Exit & Paste Original";
    btnPopupDiscard.disabled = !hasOriginalSet || isBusy;
  } else {
    btnPopout.classList.toggle("hidden", !canServerTools);
    btnPopupDone.classList.add("hidden");
    btnPopupDiscard.classList.add("hidden");
    btnPopupCancel.classList.add("hidden");
    btnAttach.classList.toggle("hidden", hostConnected && !canUpdateContext);
    btnSend.classList.toggle("hidden", hostConnected && !canSendMessage);
    btnAttach.textContent = totalCount > 1 ? `Attach ${totalCount} (Ctrl+S)` : "Attach (Ctrl+S)";
    btnSend.textContent = totalCount > 1 ? `Send ${totalCount}` : "Send";
    btnAttach.disabled = !hasDoc || isBusy || !canUpdateContext;
    btnSend.disabled = !hasDoc || isBusy || !canSendMessage;
  }

  syncSettingsUi();
  updateCursor();
}

function updateCursor(): void {
  if (isPanning) {
    canvas.style.cursor = "grabbing";
  } else if (isSpaceDown) {
    canvas.style.cursor = "grab";
  } else if (activeTool === "select") {
    canvas.style.cursor = hoverCursor || "default";
  } else if (activeTool === "text") {
    canvas.style.cursor = "text";
  } else {
    canvas.style.cursor = "crosshair";
  }
}

function syncControlsFromShape(sel: Shape): void {
  activeColor = sel.color.toLowerCase();
  customColorEl.value = activeColor.length === 7 ? activeColor : "#ff3b30";
  document.querySelectorAll<HTMLButtonElement>("#color-swatches .swatch").forEach((sw) => {
    sw.classList.toggle("active", sw.dataset.color === activeColor);
  });
  activeWidth = Math.max(1, Math.min(24, sel.width));
  sizeSliderEl.value = String(activeWidth);
  document.querySelectorAll<HTMLButtonElement>(".size-chip").forEach((c) => {
    c.classList.toggle("active", Number(c.dataset.size) === activeWidth);
  });
  if (sel.type === "rect" || sel.type === "ellipse") {
    fillEnabled = Boolean(sel.fill);
    btnFill.classList.toggle("active", fillEnabled);
  }
}

function setTool(tool: ToolKind): void {
  activeTool = tool;
  if (tool !== "select") selectedId = null;
  cancelTextInput();
  document.querySelectorAll<HTMLButtonElement>("#tool-buttons .icon-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.tool === tool);
  });
  updateCursor();
  render();
}

function setColor(hex: string): void {
  activeColor = hex.toLowerCase();
  customColorEl.value = activeColor.length === 7 ? activeColor : "#ff3b30";
  document.querySelectorAll<HTMLButtonElement>("#color-swatches .swatch").forEach((s) => {
    s.classList.toggle("active", s.dataset.color === activeColor);
  });
  if (selectedId) {
    const sel = shapes.find((s) => s.id === selectedId);
    if (sel && sel.color !== activeColor) {
      pushUndo();
      sel.color = activeColor;
      render();
      onShapesMutated();
    }
  }
}

function setStrokeWidth(w: number): void {
  activeWidth = Math.max(1, Math.min(24, w));
  sizeSliderEl.value = String(activeWidth);
  document.querySelectorAll<HTMLButtonElement>(".size-chip").forEach((c) => {
    c.classList.toggle("active", Number(c.dataset.size) === activeWidth);
  });
  if (selectedId) {
    const sel = shapes.find((s) => s.id === selectedId);
    if (sel && sel.width !== activeWidth) {
      pushUndo();
      sel.width = activeWidth;
      render();
      onShapesMutated();
    }
  }
}

function nextCalloutNumber(): number {
  let max = 0;
  for (const s of shapes) {
    if (s.type === "callout" && s.number > max) max = s.number;
  }
  return max + 1;
}

function openTextInput(imgPt: Point, existing?: TextShape): void {
  editingTextShapeId = existing ? existing.id : null;
  pendingTextPos = existing ? { x: existing.x, y: existing.y } : imgPt;
  const stagePt = imageToStage(pendingTextPos);
  textOverlayEl.style.left = `${Math.max(8, Math.min(stageEl.clientWidth - 170, stagePt.x))}px`;
  textOverlayEl.style.top = `${Math.max(18, Math.min(stageEl.clientHeight - 24, stagePt.y))}px`;
  textOverlayEl.classList.remove("hidden");
  textInputEl.value = existing ? existing.text : "";
  const txtColor = existing ? existing.color : activeColor;
  textInputEl.style.color = txtColor === "#111111" ? "#ffffff" : txtColor;
  window.setTimeout(() => {
    textInputEl.focus();
    if (existing) textInputEl.select();
  }, 0);
}

function commitTextInput(): void {
  if (!pendingTextPos) return;
  const value = textInputEl.value.trim();
  if (editingTextShapeId) {
    const idx = shapes.findIndex((s) => s.id === editingTextShapeId);
    if (idx !== -1 && shapes[idx].type === "text") {
      const existing = shapes[idx] as TextShape;
      if (!value) {
        pushUndo();
        shapes.splice(idx, 1);
        if (selectedId === editingTextShapeId) selectedId = null;
        render();
        onShapesMutated();
      } else if (value !== existing.text) {
        pushUndo();
        existing.text = value;
        selectedId = existing.id;
        render();
        onShapesMutated();
      }
    }
    cancelTextInput();
    return;
  }
  if (value) {
    pushUndo();
    shapes.push({
      id: makeId(),
      type: "text",
      color: activeColor,
      width: activeWidth,
      x: pendingTextPos.x,
      y: pendingTextPos.y,
      text: value,
    });
    render();
    onShapesMutated();
  }
  cancelTextInput();
}

function cancelTextInput(): void {
  pendingTextPos = null;
  editingTextShapeId = null;
  textOverlayEl.classList.add("hidden");
  textInputEl.value = "";
}

textInputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    commitTextInput();
  } else if (e.key === "Escape") {
    e.preventDefault();
    cancelTextInput();
  }
});
textInputEl.addEventListener("blur", () => {
  if (pendingTextPos) commitTextInput();
});

// Pointer interaction
let activePointerId: number | null = null;
let drawStartImg: Point = { x: 0, y: 0 };

canvas.addEventListener("pointerdown", (e) => {
  closeChatPopover();
  if (!hasDocument()) return;
  if (pendingTextPos) {
    commitTextInput();
    return;
  }

  if (e.button === 1 || (e.button === 0 && isSpaceDown)) {
    isPanning = true;
    activePointerId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    panStartScreen = { x: e.clientX, y: e.clientY };
    panStartOffset = { x: panX, y: panY };
    updateCursor();
    return;
  }

  if (e.button !== 0) return;

  const pt = screenToImage(e.clientX, e.clientY);

  if (activeTool === "select") {
    const resScale = getResScale();
    if (selectedId) {
      const currentSel = shapes.find((s) => s.id === selectedId);
      if (currentSel) {
        const hitH = hitTestHandle(pt, currentSel, resScale);
        if (hitH) {
          manipMode = "handle";
          activeHandle = hitH.id;
          manipSnapshot = JSON.parse(JSON.stringify(currentSel)) as Shape;
          dragMoved = false;
          dragLastImg = pt;
          activePointerId = e.pointerId;
          canvas.setPointerCapture(e.pointerId);
          hoverCursor = hitH.cursor;
          updateCursor();
          render();
          return;
        }
      }
    }

    let found: Shape | null = null;
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (hitTestShape(pt, shapes[i], resScale)) {
        found = shapes[i];
        break;
      }
    }
    selectedId = found ? found.id : null;
    if (found) {
      syncControlsFromShape(found);
      manipMode = "move";
      activeHandle = null;
      manipSnapshot = JSON.parse(JSON.stringify(found)) as Shape;
      dragMoved = false;
      dragLastImg = pt;
      activePointerId = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      hoverCursor = "move";
      updateCursor();
    } else {
      manipMode = "none";
      hoverCursor = null;
      updateCursor();
    }
    render();
    return;
  }

  if (activeTool === "callout") {
    pushUndo();
    shapes.push({
      id: makeId(),
      type: "callout",
      color: activeColor,
      width: activeWidth,
      x: pt.x,
      y: pt.y,
      number: nextCalloutNumber(),
    });
    render();
    onShapesMutated();
    return;
  }

  if (activeTool === "text") {
    openTextInput(pt);
    return;
  }

  activePointerId = e.pointerId;
  canvas.setPointerCapture(e.pointerId);
  drawStartImg = pt;

  if (activeTool === "pen" || activeTool === "highlighter") {
    activeDraft = {
      id: makeId(),
      type: activeTool,
      color: activeColor,
      width: activeWidth,
      points: [pt],
    };
  } else if (activeTool === "rect" || activeTool === "ellipse") {
    activeDraft = {
      id: makeId(),
      type: activeTool,
      color: activeColor,
      width: activeWidth,
      fill: fillEnabled,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
    };
  } else if (activeTool === "line" || activeTool === "arrow") {
    activeDraft = {
      id: makeId(),
      type: activeTool,
      color: activeColor,
      width: activeWidth,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
    };
  }
  render();
});

canvas.addEventListener("pointermove", (e) => {
  if (activePointerId === null) {
    if (activeTool === "select" && hasDocument() && !isPanning && !isSpaceDown) {
      const pt = screenToImage(e.clientX, e.clientY);
      const resScale = getResScale();
      let nextCursor: string | null = null;
      if (selectedId) {
        const currentSel = shapes.find((s) => s.id === selectedId);
        if (currentSel) {
          const hitH = hitTestHandle(pt, currentSel, resScale);
          if (hitH) nextCursor = hitH.cursor;
        }
      }
      if (!nextCursor) {
        for (let i = shapes.length - 1; i >= 0; i--) {
          if (hitTestShape(pt, shapes[i], resScale)) {
            nextCursor = "move";
            break;
          }
        }
      }
      if (nextCursor !== hoverCursor) {
        hoverCursor = nextCursor;
        updateCursor();
      }
    }
    return;
  }
  if (activePointerId !== e.pointerId) return;

  if (isPanning) {
    panX = panStartOffset.x + (e.clientX - panStartScreen.x);
    panY = panStartOffset.y + (e.clientY - panStartScreen.y);
    render();
    return;
  }

  const pt = screenToImage(e.clientX, e.clientY);

  if (manipMode === "handle" && selectedId && activeHandle && manipSnapshot) {
    const sel = shapes.find((s) => s.id === selectedId);
    if (sel) {
      if (!dragMoved && Math.hypot(pt.x - dragLastImg.x, pt.y - dragLastImg.y) > 0.5) {
        pushUndo();
        dragMoved = true;
      }
      if (dragMoved) {
        applyHandleDrag(manipSnapshot, sel, activeHandle, pt, e.shiftKey, getResScale());
        syncControlsFromShape(sel);
        render();
      }
    }
    return;
  }

  if (manipMode === "move" && selectedId) {
    const sel = shapes.find((s) => s.id === selectedId);
    if (sel) {
      const dx = pt.x - dragLastImg.x;
      const dy = pt.y - dragLastImg.y;
      if (!dragMoved && Math.hypot(dx, dy) > 0.5) {
        pushUndo();
        dragMoved = true;
      }
      if (dragMoved) {
        translateShape(sel, dx, dy);
        dragLastImg = pt;
        render();
      }
    }
    return;
  }

  if (!activeDraft) return;

  if (activeDraft.type === "pen" || activeDraft.type === "highlighter") {
    const last = activeDraft.points[activeDraft.points.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.5 / zoom) {
      activeDraft.points.push(pt);
    }
  } else if (activeDraft.type === "rect" || activeDraft.type === "ellipse") {
    let x2 = pt.x;
    let y2 = pt.y;
    if (e.shiftKey) {
      const dx = x2 - drawStartImg.x;
      const dy = y2 - drawStartImg.y;
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      x2 = drawStartImg.x + Math.sign(dx || 1) * side;
      y2 = drawStartImg.y + Math.sign(dy || 1) * side;
    }
    activeDraft.x2 = x2;
    activeDraft.y2 = y2;
  } else if (activeDraft.type === "line" || activeDraft.type === "arrow") {
    let x2 = pt.x;
    let y2 = pt.y;
    if (e.shiftKey) {
      const dx = x2 - drawStartImg.x;
      const dy = y2 - drawStartImg.y;
      const len = Math.hypot(dx, dy);
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      x2 = drawStartImg.x + Math.cos(angle) * len;
      y2 = drawStartImg.y + Math.sin(angle) * len;
    }
    activeDraft.x2 = x2;
    activeDraft.y2 = y2;
  }

  render();
});

function finishPointer(e: PointerEvent): void {
  if (activePointerId !== e.pointerId) return;
  try {
    canvas.releasePointerCapture(e.pointerId);
  } catch {
    // Ignore
  }
  activePointerId = null;

  if (isPanning) {
    isPanning = false;
    updateCursor();
    return;
  }

  if (manipMode !== "none") {
    const changed = dragMoved;
    manipMode = "none";
    activeHandle = null;
    manipSnapshot = null;
    dragMoved = false;
    if (changed) onShapesMutated();
    return;
  }

  if (activeDraft) {
    let keep = true;
    if (
      activeDraft.type === "rect" ||
      activeDraft.type === "ellipse" ||
      activeDraft.type === "line" ||
      activeDraft.type === "arrow"
    ) {
      if (Math.hypot(activeDraft.x2 - activeDraft.x1, activeDraft.y2 - activeDraft.y1) < 3) {
        keep = false;
      }
    }
    if (keep) {
      pushUndo();
      shapes.push(activeDraft);
      activeDraft = null;
      render();
      onShapesMutated();
      return;
    }
    activeDraft = null;
    updateButtons();
    render();
  }
}

canvas.addEventListener("pointerup", finishPointer);
canvas.addEventListener("pointercancel", finishPointer);

canvas.addEventListener("dblclick", (e) => {
  if (!hasDocument()) return;
  if (activeTool !== "select" && activeTool !== "text") return;
  const pt = screenToImage(e.clientX, e.clientY);
  const resScale = getResScale();
  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    if (sh.type === "text" && hitTestShape(pt, sh, resScale)) {
      selectedId = sh.id;
      syncControlsFromShape(sh);
      openTextInput({ x: sh.x, y: sh.y }, sh);
      return;
    }
  }
});

stageEl.addEventListener(
  "wheel",
  (e) => {
    if (!hasDocument()) return;
    e.preventDefault();
    const rect = stageEl.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    setZoomAround(zoom * factor, e.clientX - rect.left, e.clientY - rect.top);
  },
  { passive: false }
);

// Drag & Drop
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  dropOverlayEl.classList.remove("hidden");
});
window.addEventListener("dragover", (e) => {
  e.preventDefault();
});
window.addEventListener("dragleave", (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) dropOverlayEl.classList.add("hidden");
});
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  dropOverlayEl.classList.add("hidden");
  const files = Array.from(e.dataTransfer?.files || []);
  for (const f of files) {
    loadFileObject(f);
  }
});

// Paste event
window.addEventListener("paste", (e) => {
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
    const hasImg = Array.from(e.clipboardData?.items || []).some((it) =>
      it.type.startsWith("image/")
    );
    if (!hasImg) return;
  }
  const items = e.clipboardData?.items;
  if (items) {
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const blob = item.getAsFile();
        if (blob) {
          e.preventDefault();
          loadFileObject(blob);
          return;
        }
      }
    }
  }
});

// Backend bridge (supports both Popup HTTP mode and MCP App mode)
async function apiReadClipboard(): Promise<{
  ok?: boolean;
  dataUrl?: string;
  fileName?: string;
  error?: string;
}> {
  if (isPopupMode) {
    const r = await fetch("/api/clipboard-image");
    return (await r.json()) as { ok?: boolean; dataUrl?: string; fileName?: string; error?: string };
  }
  const res = await app.callServerTool({ name: "read_clipboard_image", arguments: {} });
  return (res.structuredContent || {}) as {
    ok?: boolean;
    dataUrl?: string;
    fileName?: string;
    error?: string;
  };
}

async function apiLoadFile(path: string): Promise<{
  ok?: boolean;
  dataUrl?: string;
  fileName?: string;
  error?: string;
}> {
  if (isPopupMode) {
    const r = await fetch("/api/load-file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path }),
    });
    return (await r.json()) as { ok?: boolean; dataUrl?: string; fileName?: string; error?: string };
  }
  const res = await app.callServerTool({ name: "load_image_file", arguments: { path } });
  return (res.structuredContent || {}) as {
    ok?: boolean;
    dataUrl?: string;
    fileName?: string;
    error?: string;
  };
}

async function apiListRecent(): Promise<ListedImage[]> {
  if (isPopupMode) {
    const r = await fetch("/api/recent-sketches");
    const j = (await r.json()) as { items?: ListedImage[] };
    return j.items ?? [];
  }
  if (!canServerTools) return [];
  const res = await app.callServerTool({ name: "list_recent_sketches", arguments: {} });
  const sc = res.structuredContent as { items?: ListedImage[] } | undefined;
  return sc?.items ?? [];
}

async function apiListChatImages(): Promise<ListedImage[]> {
  if (isPopupMode) {
    const r = await fetch("/api/chat-images");
    const j = (await r.json()) as { items?: ListedImage[] };
    return j.items ?? [];
  }
  if (!canServerTools) return [];
  const res = await app.callServerTool({ name: "list_chat_images", arguments: {} });
  const sc = res.structuredContent as { items?: ListedImage[] } | undefined;
  return sc?.items ?? [];
}

async function apiUpdateSettings(patch: Partial<SketchSettings>): Promise<void> {
  if (isPopupMode) {
    const r = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const j = (await r.json()) as { settings?: SketchSettings };
    if (j.settings) settings = j.settings;
    syncSettingsUi();
    return;
  }
  if (!canServerTools) return;
  const res = await app.callServerTool({ name: "configure_sketch", arguments: patch });
  const sc = res.structuredContent as { settings?: SketchSettings } | undefined;
  if (sc?.settings) settings = sc.settings;
  syncSettingsUi();
}

async function pasteFromClipboard(): Promise<void> {
  if (navigator.clipboard && typeof navigator.clipboard.read === "function") {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          loadFileObject(new File([blob], "clipboard.png", { type: imgType }));
          return;
        }
      }
    } catch {
      // Fallback to OS clipboard helper
    }
  }

  if (isPopupMode || canServerTools) {
    try {
      const sc = await apiReadClipboard();
      if (sc?.ok && sc.dataUrl) {
        loadDataUrlImage(sc.dataUrl, sc.fileName || "clipboard");
        return;
      }
      showToast(sc?.error || "No image in clipboard.", true);
      return;
    } catch (err) {
      showToast(`Paste failed: ${err instanceof Error ? err.message : String(err)}`, true);
      return;
    }
  }

  showToast("Press Ctrl+V to paste an image.", false);
}

// Chat images popover
function closeChatPopover(): void {
  chatPopoverEl.classList.add("hidden");
}

async function toggleChatPopover(): Promise<void> {
  if (!chatPopoverEl.classList.contains("hidden")) {
    closeChatPopover();
    return;
  }
  btnChatAddAll.classList.add("hidden");
  chatPopoverListEl.innerHTML = '<div class="popover-empty">Loading chat images…</div>';
  chatPopoverEl.classList.remove("hidden");
  try {
    const items = await apiListChatImages();
    if (items.length === 0) {
      chatPopoverListEl.innerHTML =
        '<div class="popover-empty">No uploaded chat images found yet.</div>';
      return;
    }
    btnChatAddAll.classList.remove("hidden");
    btnChatAddAll.onclick = () => {
      closeChatPopover();
      void loadBatchFromChatItems(items.slice(0, 6));
    };
    chatPopoverListEl.innerHTML = "";
    for (const item of items) {
      const btn = document.createElement("button");
      btn.className = "popover-item";
      const time = new Date(item.createdAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      const nameSpan = document.createElement("span");
      nameSpan.className = "popover-item-name";
      nameSpan.textContent = item.fileName;
      const timeSpan = document.createElement("span");
      timeSpan.className = "popover-item-time";
      timeSpan.textContent = time;
      btn.appendChild(nameSpan);
      btn.appendChild(timeSpan);
      btn.title = `Add to reel: ${item.filePath}`;
      btn.addEventListener("click", () => {
        closeChatPopover();
        void loadImageFromServerPath(item.filePath);
      });
      chatPopoverListEl.appendChild(btn);
    }
  } catch (err) {
    chatPopoverListEl.innerHTML = `<div class="popover-empty">Error: ${
      err instanceof Error ? err.message : String(err)
    }</div>`;
  }
}

async function loadBatchFromChatItems(items: ListedImage[]): Promise<void> {
  let loadedCount = 0;
  for (const item of [...items].reverse()) {
    try {
      const sc = await apiLoadFile(item.filePath);
      if (sc?.ok && sc.dataUrl) {
        await appendDataUrlSlide(sc.dataUrl, sc.fileName || item.fileName, {
          select: true,
          isStarting: true,
          alreadyPasted: true,
          silent: true,
        });
        loadedCount++;
      }
    } catch {
      // Skip unreadable item
    }
  }
  if (loadedCount > 0) {
    showToast(`Added ${loadedCount} chat image(s) to reel`);
  }
}

async function loadBatchFromDaemon(): Promise<void> {
  if (!isPopupMode) return;
  try {
    const r = await fetch("/api/batch-images");
    const j = (await r.json()) as { items?: InitialSlideInit[] };
    const items = j.items || [];
    if (items.length === 0) {
      availableBatchCount = 0;
      renderReel();
      showToast("No queued screenshots in batch.");
      return;
    }
    let added = 0;
    for (const item of items) {
      await appendDataUrlSlide(item.dataUrl, item.fileName, {
        select: true,
        isStarting: true,
        alreadyPasted: item.alreadyPasted,
        silent: true,
      });
      added++;
    }
    availableBatchCount = 0;
    renderReel();
    if (added > 0) showToast(`Loaded ${added} image(s) into reel`);
  } catch (err) {
    showToast(`Failed to load batch: ${err instanceof Error ? err.message : String(err)}`, true);
  }
}

// Undo / Redo / Delete
function doUndo(): void {
  if (undoStack.length === 0) return;
  redoStack.push(cloneShapes(shapes));
  shapes = undoStack.pop()!;
  selectedId = null;
  render();
  onShapesMutated();
}

function doRedo(): void {
  if (redoStack.length === 0) return;
  undoStack.push(cloneShapes(shapes));
  shapes = redoStack.pop()!;
  selectedId = null;
  render();
  onShapesMutated();
}

function deleteSelected(): void {
  if (!selectedId) return;
  const idx = shapes.findIndex((s) => s.id === selectedId);
  if (idx === -1) return;
  pushUndo();
  shapes.splice(idx, 1);
  selectedId = null;
  render();
  onShapesMutated();
}

// Primary Ctrl+S handler
async function handleQuickSave(): Promise<void> {
  if (!hasDocument() || isBusy) return;
  if (isPopupMode) {
    await finishPopupDone();
    return;
  }
  // In AGY side pane: save + attach all slides (if supported) + copy active PNG to clipboard
  isBusy = true;
  updateButtons();
  try {
    const savedList = await saveAllToServer();
    if (savedList.length === 0) return;
    if (canUpdateContext) {
      const note = noteInputEl.value.trim();
      const lines = savedList.map(
        (s, i) =>
          `${savedList.length > 1 ? `[${i + 1}] ` : ""}Annotated image attached via AgyQuickSketch (${s.width}×${s.height}, ${s.marks} mark${s.marks === 1 ? "" : "s"}). Inspect: ${s.filePath}`
      );
      if (note) lines.push(`User note: ${note}`);
      await app.updateModelContext({
        content: [
          { type: "text", text: lines.join("\n") },
          ...savedList.map((s) => ({
            type: "resource_link" as const,
            uri: s.resourceUri,
            name: `${s.id}.png`,
            mimeType: "image/png",
          })),
        ],
      });
      attachedPill.classList.remove("hidden");
    }
    if (canServerTools) {
      await app.callServerTool({
        name: "copy_sketch_to_clipboard",
        arguments: { imageBase64: exportPngDataUrl() },
      });
    }
    showToast(
      canUpdateContext
        ? savedList.length > 1
          ? `Saved & attached ${savedList.length} images (Ctrl+S)`
          : "Saved, attached & copied PNG (Ctrl+S)"
        : "Saved & copied PNG to clipboard (Ctrl+S)"
    );
  } catch (err) {
    showToast(`Save failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    isBusy = false;
    updateButtons();
  }
}

// Keyboard shortcuts (capture phase + e.code so non-Latin layouts like RU never fall through to browser Ctrl+S)
window.addEventListener(
  "keydown",
  (e) => {
    const target = e.target as HTMLElement | null;
    const inInput = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
    const code = e.code;

    // Ctrl+S works everywhere & on any keyboard layout (e.g. EN/RU)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (code === "KeyS" || e.key.toLowerCase() === "s")) {
      e.preventDefault();
      e.stopPropagation();
      if (pendingTextPos) commitTextInput();
      void handleQuickSave();
      return;
    }

    // Ctrl+Enter also finishes in popup mode
    if (isPopupMode && (e.ctrlKey || e.metaKey) && (code === "Enter" || code === "NumpadEnter" || e.key === "Enter")) {
      e.preventDefault();
      e.stopPropagation();
      if (pendingTextPos) commitTextInput();
      void finishPopupDone();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && !e.altKey && !inInput) {
      if ((code === "KeyZ" || e.key.toLowerCase() === "z") && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        doUndo();
        return;
      }
      if (code === "KeyY" || e.key.toLowerCase() === "y" || ((code === "KeyZ" || e.key.toLowerCase() === "z") && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        doRedo();
        return;
      }
      if ((code === "KeyC" || e.key.toLowerCase() === "c") && hasDocument()) {
        e.preventDefault();
        e.stopPropagation();
        void copyAnnotatedPng();
        return;
      }
      if ((code === "KeyD" || e.key.toLowerCase() === "d") && selectedId) {
        e.preventDefault();
        e.stopPropagation();
        const sel = shapes.find((s) => s.id === selectedId);
        if (sel) {
          pushUndo();
          const copy = JSON.parse(JSON.stringify(sel)) as Shape;
          copy.id = makeId();
          translateShape(copy, 16, 16);
          shapes.push(copy);
          selectedId = copy.id;
          render();
          onShapesMutated();
        }
        return;
      }
    }

    if (inInput) return;

    if (!confirmModalEl.classList.contains("hidden")) {
      if (e.key === "Escape" || code === "Escape") {
        e.preventDefault();
        btnConfirmKeep.click();
      }
      return;
    }

    if (code === "Space" && !isSpaceDown) {
      isSpaceDown = true;
      updateCursor();
      e.preventDefault();
      return;
    }

    if (e.key === "Delete" || e.key === "Backspace" || code === "Delete" || code === "Backspace") {
      if (selectedId) {
        e.preventDefault();
        deleteSelected();
      }
      return;
    }

    if (e.key === "Escape" || code === "Escape") {
      if (!chatPopoverEl.classList.contains("hidden")) {
        closeChatPopover();
        return;
      }
      if (selectedId) {
        selectedId = null;
        render();
        return;
      }
      if (isPopupMode) {
        void cancelPopup();
      }
      return;
    }

    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if ((e.key === "ArrowLeft" || code === "ArrowLeft") && slides.length > 1) {
        e.preventDefault();
        activateSlide((activeSlideIndex - 1 + slides.length) % slides.length);
        return;
      }
      if ((e.key === "ArrowRight" || code === "ArrowRight") && slides.length > 1) {
        e.preventDefault();
        activateSlide((activeSlideIndex + 1) % slides.length);
        return;
      }
    }

    if (e.ctrlKey || e.metaKey || e.altKey) return;

    switch (code) {
      case "BracketLeft":
        if (slides.length > 1) {
          activateSlide((activeSlideIndex - 1 + slides.length) % slides.length);
        }
        return;
      case "BracketRight":
        if (slides.length > 1) {
          activateSlide((activeSlideIndex + 1) % slides.length);
        }
        return;
      case "KeyA":
      case "KeyV":
        setTool("select");
        return;
      case "KeyP":
      case "KeyB":
        setTool("pen");
        return;
      case "KeyH":
        setTool("highlighter");
        return;
      case "KeyR":
        setTool("rect");
        return;
      case "KeyO":
      case "KeyC":
        setTool("ellipse");
        return;
      case "KeyW":
        setTool("arrow");
        return;
      case "KeyL":
        setTool("line");
        return;
      case "KeyN":
        setTool("callout");
        return;
      case "KeyT":
        setTool("text");
        return;
      case "ArrowUp":
      case "ArrowDown":
      case "ArrowLeft":
      case "ArrowRight":
        if (selectedId) {
          const sel = shapes.find((s) => s.id === selectedId);
          if (sel) {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 2;
            const dx = code === "ArrowLeft" ? -step : code === "ArrowRight" ? step : 0;
            const dy = code === "ArrowUp" ? -step : code === "ArrowDown" ? step : 0;
            pushUndo();
            translateShape(sel, dx, dy);
            render();
            onShapesMutated();
          }
        }
        return;
      case "Equal":
      case "NumpadAdd": {
        const rect = stageEl.getBoundingClientRect();
        setZoomAround(zoom * 1.25, rect.width / 2, rect.height / 2);
        return;
      }
      case "Minus":
      case "NumpadSubtract": {
        const rect = stageEl.getBoundingClientRect();
        setZoomAround(zoom / 1.25, rect.width / 2, rect.height / 2);
        return;
      }
      case "Digit0":
      case "Numpad0":
        fitToView();
        return;
    }
  },
  { capture: true }
);

window.addEventListener("keyup", (e) => {
  if (e.code === "Space") {
    isSpaceDown = false;
    updateCursor();
  }
});

// Popup actions
async function finishPopupDone(): Promise<void> {
  if (slides.length === 0 || isBusy) return;
  syncCurrentSlideState(true);
  isBusy = true;
  updateButtons();
  try {
    const images = slides.map((s) => renderSlideToPng(s, true));
    const res = await fetch("/api/done", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images, autoPaste: popupAutoPaste }),
    });
    const j = (await res.json()) as { ok?: boolean; error?: string };
    if (!j.ok) {
      showToast(j.error || "Save failed.", true);
      return;
    }
    allowCloseWithoutPrompt = true;
    window.close();
  } catch (err) {
    showToast(`Save failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    isBusy = false;
    updateButtons();
  }
}

async function discardAndInsertOriginals(): Promise<void> {
  if (isBusy) return;
  syncCurrentSlideState(false);
  const images =
    slides.length > 0
      ? slides.map((s) => renderSlideToPng(s, false))
      : initialOriginals.map((o) => o.dataUrl);
  if (images.length === 0) {
    await cancelPopup(true);
    return;
  }
  isBusy = true;
  updateButtons();
  try {
    const res = await fetch("/api/discard-originals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images, autoPaste: true }),
    });
    const j = (await res.json()) as { ok?: boolean; error?: string };
    if (!j.ok) {
      showToast(j.error || "Failed to paste originals.", true);
      return;
    }
    allowCloseWithoutPrompt = true;
    window.close();
  } catch (err) {
    showToast(`Discard failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    isBusy = false;
    updateButtons();
  }
}

async function cancelPopup(force = false): Promise<void> {
  if (!force && isPopupMode && settings.warnOnUnsavedExit !== false && hasUnsavedSketches()) {
    openExitConfirmModal();
    return;
  }
  allowCloseWithoutPrompt = true;
  try {
    await fetch("/api/cancel", { method: "POST" });
  } catch {
    // Ignore
  }
  window.close();
}

// MCP Server actions
interface SavedSketchInfo {
  id: string;
  filePath: string;
  resourceUri: string;
  width: number;
  height: number;
  marks: number;
}

async function saveAllToServer(): Promise<SavedSketchInfo[]> {
  if (slides.length === 0) return [];
  if (!canServerTools) {
    showToast("Server tools unavailable.", true);
    return [];
  }
  syncCurrentSlideState(true);
  const caption = noteInputEl.value.trim();
  const savedList: SavedSketchInfo[] = [];
  for (const slide of slides) {
    const dataUrl = renderSlideToPng(slide, true);
    const res = await app.callServerTool({
      name: "save_sketch",
      arguments: { imageBase64: dataUrl, caption, width: slide.imgW, height: slide.imgH },
    });
    const sc = res.structuredContent as {
      ok?: boolean;
      id?: string;
      filePath?: string;
      resourceUri?: string;
    } | undefined;
    if (!sc?.ok || !sc.filePath || !sc.resourceUri || !sc.id) {
      showToast("Failed to save sketch.", true);
      return [];
    }
    savedList.push({
      id: sc.id,
      filePath: sc.filePath,
      resourceUri: sc.resourceUri,
      width: slide.imgW,
      height: slide.imgH,
      marks: slide.shapes.length,
    });
  }
  return savedList;
}

async function attachToNextMessage(): Promise<void> {
  if (!hasDocument() || isBusy) return;
  isBusy = true;
  updateButtons();
  try {
    const savedList = await saveAllToServer();
    if (savedList.length === 0) return;
    const note = noteInputEl.value.trim();
    const lines = savedList.map(
      (s, i) =>
        `${savedList.length > 1 ? `[${i + 1}] ` : ""}Annotated image attached via AgyQuickSketch (${s.width}×${s.height}, ${s.marks} mark${s.marks === 1 ? "" : "s"}). Inspect: ${s.filePath}`
    );
    if (note) lines.push(`User note: ${note}`);

    await app.updateModelContext({
      content: [
        { type: "text", text: lines.join("\n") },
        ...savedList.map((s) => ({
          type: "resource_link" as const,
          uri: s.resourceUri,
          name: `${s.id}.png`,
          mimeType: "image/png",
        })),
      ],
    });
    attachedPill.classList.remove("hidden");
    showToast(
      savedList.length > 1
        ? `Attached ${savedList.length} images to your next message!`
        : "Attached to your next chat message!"
    );
  } catch (err) {
    showToast(`Attach failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    isBusy = false;
    updateButtons();
  }
}

async function clearAttachment(): Promise<void> {
  if (!canUpdateContext) return;
  try {
    await app.updateModelContext({ content: [] });
    attachedPill.classList.add("hidden");
    showToast("Attachment removed");
  } catch {
    attachedPill.classList.add("hidden");
  }
}

async function sendNowToChat(): Promise<void> {
  if (!hasDocument() || isBusy) return;
  isBusy = true;
  updateButtons();
  try {
    const savedList = await saveAllToServer();
    if (savedList.length === 0) return;
    const note = noteInputEl.value.trim();
    const pathsText = savedList.map((s) => s.filePath).join("\n");
    const message = note
      ? `${note}\n\n(Annotated image(s) from AgyQuickSketch:\n${pathsText})`
      : `Please inspect my annotated image(s) from AgyQuickSketch:\n${pathsText}`;
    await app.sendMessage({
      role: "user",
      content: [{ type: "text", text: message }],
    });
    noteInputEl.value = "";
    showToast(savedList.length > 1 ? `Sent ${savedList.length} images to chat!` : "Sent to chat!");
  } catch (err) {
    showToast(`Send failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    isBusy = false;
    updateButtons();
  }
}

async function copyAnnotatedPng(): Promise<void> {
  if (!hasDocument() || isBusy) return;
  isBusy = true;
  updateButtons();
  try {
    const dataUrl = exportPngDataUrl();
    if (isPopupMode) {
      const r = await fetch("/api/copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageBase64: dataUrl }),
      });
      const j = (await r.json()) as { ok?: boolean; error?: string };
      if (j.ok) showToast("Copied PNG to clipboard!");
      else showToast(j.error || "Clipboard copy failed.", true);
      return;
    }

    if (canServerTools) {
      const res = await app.callServerTool({
        name: "copy_sketch_to_clipboard",
        arguments: { imageBase64: dataUrl },
      });
      const sc = res.structuredContent as { ok?: boolean; error?: string } | undefined;
      if (sc?.ok) {
        showToast("Copied PNG to clipboard! Press Ctrl+V in chat.");
        return;
      }
      showToast(sc?.error || "Clipboard copy failed.", true);
      return;
    }

    const blob = await (await fetch(dataUrl)).blob();
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    showToast("Copied PNG to clipboard!");
  } catch (err) {
    showToast(`Copy failed: ${err instanceof Error ? err.message : String(err)}`, true);
  } finally {
    isBusy = false;
    updateButtons();
  }
}

async function popOutFloatingWindow(): Promise<void> {
  if (!canServerTools) return;
  try {
    const args: Record<string, unknown> = hasDocument()
      ? { imageBase64: exportPngDataUrl() }
      : { fromClipboard: true };
    const res = await app.callServerTool({ name: "launch_popup", arguments: args });
    const sc = res.structuredContent as { ok?: boolean; error?: string } | undefined;
    if (sc?.ok) showToast("Opened floating popup!");
    else showToast(sc?.error || "Could not launch popup.", true);
  } catch (err) {
    showToast(`Pop-out failed: ${err instanceof Error ? err.message : String(err)}`, true);
  }
}

function downloadPng(): void {
  if (!hasDocument()) return;
  const a = document.createElement("a");
  a.href = exportPngDataUrl();
  a.download = `agy-fast-sketch-${Date.now()}.png`;
  a.click();
  showToast("Downloaded PNG");
}

async function loadImageFromServerPath(path: string): Promise<void> {
  try {
    const sc = await apiLoadFile(path);
    if (sc?.ok && sc.dataUrl) {
      loadDataUrlImage(sc.dataUrl, sc.fileName);
    } else if (sc?.error) {
      showToast(sc.error, true);
    }
  } catch (err) {
    showToast(`Load failed: ${err instanceof Error ? err.message : String(err)}`, true);
  }
}

async function refreshRecentSketches(): Promise<void> {
  try {
    const items = await apiListRecent();
    if (items.length === 0) {
      recentWrapEl.classList.add("hidden");
      return;
    }
    recentListEl.innerHTML = "";
    for (const item of items.slice(0, 6)) {
      const btn = document.createElement("button");
      btn.className = "recent-chip";
      const time = new Date(item.createdAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
      btn.textContent = `${item.id.replace("sketch-", "")} (${time})`;
      btn.title = item.filePath;
      btn.addEventListener("click", () => void loadImageFromServerPath(item.filePath));
      recentListEl.appendChild(btn);
    }
    recentWrapEl.classList.remove("hidden");
  } catch {
    recentWrapEl.classList.add("hidden");
  }
}

// Build color swatches
for (const hex of PRESET_COLORS) {
  const sw = document.createElement("button");
  sw.className = "swatch" + (hex === activeColor ? " active" : "");
  sw.style.background = hex;
  sw.dataset.color = hex;
  sw.title = hex;
  sw.addEventListener("click", () => setColor(hex));
  colorSwatchesEl.appendChild(sw);
}
customColorEl.addEventListener("input", () => setColor(customColorEl.value));

// Wire toolbar & action controls
document.querySelectorAll<HTMLButtonElement>("#tool-buttons .icon-btn").forEach((b) => {
  b.addEventListener("click", () => setTool(b.dataset.tool as ToolKind));
});
document.querySelectorAll<HTMLButtonElement>(".size-chip").forEach((c) => {
  c.addEventListener("click", () => setStrokeWidth(Number(c.dataset.size)));
});
sizeSliderEl.addEventListener("input", () => setStrokeWidth(Number(sizeSliderEl.value)));

btnFill.addEventListener("click", () => {
  fillEnabled = !fillEnabled;
  btnFill.classList.toggle("active", fillEnabled);
  if (selectedId) {
    const sel = shapes.find((s) => s.id === selectedId);
    if (sel && (sel.type === "rect" || sel.type === "ellipse") && sel.fill !== fillEnabled) {
      pushUndo();
      sel.fill = fillEnabled;
      render();
      onShapesMutated();
    }
  }
});

btnPreferPopup.addEventListener("click", () => {
  void apiUpdateSettings({ preferOnTopPopup: !settings.preferOnTopPopup });
});
btnPopout.addEventListener("click", () => void popOutFloatingWindow());

btnPaste.addEventListener("click", () => void pasteFromClipboard());
emptyPaste.addEventListener("click", () => void pasteFromClipboard());
btnChatImages.addEventListener("click", () => void toggleChatPopover());
emptyChat.addEventListener("click", () => void toggleChatPopover());
btnClosePopover.addEventListener("click", closeChatPopover);

btnOpen.addEventListener("click", () => fileInputEl.click());
emptyOpen.addEventListener("click", () => fileInputEl.click());
fileInputEl.addEventListener("change", () => {
  const files = Array.from(fileInputEl.files || []);
  for (const f of files) {
    loadFileObject(f);
  }
  fileInputEl.value = "";
});
btnBlank.addEventListener("click", startBlankCanvas);
emptyBlank.addEventListener("click", startBlankCanvas);

btnUndo.addEventListener("click", doUndo);
btnRedo.addEventListener("click", doRedo);
btnClearMarks.addEventListener("click", () => {
  if (shapes.length === 0) return;
  pushUndo();
  shapes = [];
  selectedId = null;
  render();
  onShapesMutated();
});
btnReset.addEventListener("click", () => {
  if (settings.warnOnUnsavedExit !== false && hasUnsavedSketches()) {
    openResetConfirmModal();
    return;
  }
  resetCanvas();
});

btnReelPaste.addEventListener("click", () => void pasteFromClipboard());
btnReelBatch.addEventListener("click", () => void loadBatchFromDaemon());
btnReelFile.addEventListener("click", () => fileInputEl.click());
btnReelChat.addEventListener("click", () => void toggleChatPopover());

btnZoomIn.addEventListener("click", () => {
  const r = stageEl.getBoundingClientRect();
  setZoomAround(zoom * 1.25, r.width / 2, r.height / 2);
});
btnZoomOut.addEventListener("click", () => {
  const r = stageEl.getBoundingClientRect();
  setZoomAround(zoom / 1.25, r.width / 2, r.height / 2);
});
btnZoomFit.addEventListener("click", fitToView);

btnPopupDone.addEventListener("click", () => void finishPopupDone());
btnPopupDiscard.addEventListener("click", () => void discardAndInsertOriginals());
btnPopupCancel.addEventListener("click", () => void cancelPopup());
btnAttach.addEventListener("click", () => void attachToNextMessage());
btnClearAttach.addEventListener("click", () => void clearAttachment());
btnSend.addEventListener("click", () => void sendNowToChat());
btnCopy.addEventListener("click", () => void copyAnnotatedPng());
btnDownload.addEventListener("click", downloadPng);

const ro = new ResizeObserver(() => resizeCanvas());
ro.observe(stageEl);
resizeCanvas();

// MCP App instance (only connected when NOT in popup mode)
const app = new App({ name: "AgyQuickSketch", version: "0.3.0" }, {});
let pendingInitialPath: string | null = null;
let pendingFromClipboard = false;

app.ontoolinput = ({ arguments: args }) => {
  const path = typeof args?.imagePath === "string" ? args.imagePath : null;
  if (path) pendingInitialPath = path;
  if (args?.fromClipboard === true) pendingFromClipboard = true;
};

app.ontoolresult = (result) => {
  const sc = result?.structuredContent as {
    initialPath?: string | null;
    fromClipboard?: boolean;
    settings?: SketchSettings;
  } | undefined;
  if (sc?.settings) {
    settings = sc.settings;
    syncSettingsUi();
  }
  const path = sc?.initialPath || pendingInitialPath;
  const fromClip = Boolean(sc?.fromClipboard || pendingFromClipboard);
  pendingInitialPath = null;
  pendingFromClipboard = false;
  if (path) {
    void loadImageFromServerPath(path);
  } else if (fromClip) {
    void pasteFromClipboard();
  }
};

app.onhostcontextchanged = (hostCtx) => {
  if (hostCtx.theme) applyDocumentTheme(hostCtx.theme);
  if (hostCtx.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);
};

function countUnsavedMarks(): number {
  syncCurrentSlideState(false);
  let marks = 0;
  for (const s of slides) {
    marks += s.shapes.length;
  }
  return marks;
}

function hasUnsavedSketches(): boolean {
  return countUnsavedMarks() > 0 || noteInputEl.value.trim().length > 0;
}

async function commitIncomingDecision(launchId: string, accepted: boolean): Promise<void> {
  try {
    await fetch("/api/incoming-commit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ launchId, accepted }),
    });
  } catch {
    // Ignore
  }
}

async function replaceSessionWithIncoming(launch: IncomingLaunchEvent): Promise<void> {
  confirmModalMode = "none";
  confirmModalEl.classList.add("hidden");
  closeChatPopover();
  cancelTextInput();
  popupAutoPaste = Boolean(launch.autoPaste);
  noteInputEl.value = "";
  resetCanvas();
  const list = launch.initialSlides || [];
  initialOriginals = list.map((it) => ({
    dataUrl: it.dataUrl,
    alreadyPasted: it.alreadyPasted,
  }));
  if (list.length > 0) {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      await appendDataUrlSlide(item.dataUrl, item.fileName, {
        select: false,
        isStarting: true,
        alreadyPasted: item.alreadyPasted,
        silent: true,
      });
    }
    activateSlide(slides.length - 1);
    showToast(
      slides.length > 1
        ? `Replaced with ${slides.length} images`
        : `Replaced with ${slides[0].fileName} (${slides[0].imgW}×${slides[0].imgH})`
    );
  } else {
    renderReel();
    updateButtons();
    showToast("Replaced with new blank session");
  }
}

function dismissPendingIncomingLaunch(): void {
  const launch = pendingIncomingLaunch;
  pendingIncomingLaunch = null;
  if (launch) void commitIncomingDecision(launch.launchId, false);
}

function unsavedSummaryText(): string {
  const marks = countUnsavedMarks();
  return marks > 0
    ? `${marks} unsaved mark${marks === 1 ? "" : "s"}`
    : "an unsaved note";
}

function openExitConfirmModal(): void {
  dismissPendingIncomingLaunch();
  confirmModalMode = "exit";
  confirmModalTitleEl.textContent = "Exit without saving?";
  confirmModalMsgEl.textContent = `You have ${unsavedSummaryText()} in this window. Closing now will discard them.`;
  chkConfirmNeverEl.checked = false;
  confirmNeverWrapEl.classList.remove("hidden");
  btnConfirmKeep.textContent = "Keep Editing";
  btnConfirmReplace.textContent = "Exit Without Saving";
  confirmModalEl.classList.remove("hidden");
  window.setTimeout(() => btnConfirmKeep.focus(), 0);
}

function openResetConfirmModal(): void {
  dismissPendingIncomingLaunch();
  confirmModalMode = "reset";
  confirmModalTitleEl.textContent = "Discard unsaved edits?";
  confirmModalMsgEl.textContent = `You have ${unsavedSummaryText()}. Clearing the canvas will remove your edits.`;
  chkConfirmNeverEl.checked = false;
  confirmNeverWrapEl.classList.remove("hidden");
  btnConfirmKeep.textContent = "Keep Editing";
  btnConfirmReplace.textContent = "Discard & Clear";
  confirmModalEl.classList.remove("hidden");
  window.setTimeout(() => btnConfirmKeep.focus(), 0);
}

function handleIncomingLaunchEvent(launch: IncomingLaunchEvent): void {
  if (!hasUnsavedSketches()) {
    pendingIncomingLaunch = null;
    confirmModalMode = "none";
    void commitIncomingDecision(launch.launchId, true);
    void replaceSessionWithIncoming(launch);
    return;
  }
  pendingIncomingLaunch = launch;
  confirmModalMode = "incoming";
  confirmModalTitleEl.textContent = "Unsaved sketches in this window";
  const marks = countUnsavedMarks();
  confirmModalMsgEl.textContent =
    marks > 0
      ? `This window already has ${marks} unsaved mark${marks === 1 ? "" : "s"}. Discard edits and replace with the new sketch, or keep editing?`
      : "This window has an unsaved note. Discard it and open the new sketch, or keep editing?";
  confirmNeverWrapEl.classList.add("hidden");
  chkConfirmNeverEl.checked = false;
  btnConfirmKeep.textContent = "Keep Editing";
  btnConfirmReplace.textContent = "Discard & Open New";
  confirmModalEl.classList.remove("hidden");
  window.setTimeout(() => btnConfirmKeep.focus(), 0);
}

btnConfirmKeep.addEventListener("click", () => {
  const mode = confirmModalMode;
  confirmModalMode = "none";
  confirmModalEl.classList.add("hidden");
  if (mode === "incoming") {
    dismissPendingIncomingLaunch();
  }
});

confirmModalEl.addEventListener("click", (e) => {
  if (e.target === confirmModalEl) {
    btnConfirmKeep.click();
  }
});

btnConfirmReplace.addEventListener("click", async () => {
  const mode = confirmModalMode;
  const neverAgain = chkConfirmNeverEl.checked;
  const launch = pendingIncomingLaunch;
  pendingIncomingLaunch = null;
  confirmModalMode = "none";
  confirmModalEl.classList.add("hidden");

  if ((mode === "exit" || mode === "reset") && neverAgain) {
    settings.warnOnUnsavedExit = false;
    try {
      await apiUpdateSettings({ warnOnUnsavedExit: false });
    } catch {
      // Ignore persistence failure so exit still succeeds
    }
  }

  if (mode === "exit") {
    await cancelPopup(true);
    return;
  }
  if (mode === "reset") {
    resetCanvas();
    return;
  }
  if (mode === "incoming" && launch) {
    void commitIncomingDecision(launch.launchId, true);
    void replaceSessionWithIncoming(launch);
  }
});

window.addEventListener("beforeunload", (e) => {
  if (
    isPopupMode &&
    !allowCloseWithoutPrompt &&
    settings.warnOnUnsavedExit !== false &&
    hasUnsavedSketches()
  ) {
    e.preventDefault();
    e.returnValue = "";
  }
});

async function init(): Promise<void> {
  if (isPopupMode) {
    try {
      const es = new EventSource("/api/events");
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as { type?: string } & Partial<IncomingLaunchEvent>;
          if (msg.type === "incoming-launch" && msg.launchId) {
            handleIncomingLaunchEvent({
              launchId: msg.launchId,
              autoPaste: Boolean(msg.autoPaste),
              initialSlides: Array.isArray(msg.initialSlides) ? msg.initialSlides : [],
            });
          } else if (msg.type === "confirm-exit") {
            if (settings.warnOnUnsavedExit === false || !hasUnsavedSketches()) {
              void cancelPopup(true);
            } else {
              openExitConfirmModal();
            }
          }
        } catch {
          // Ignore malformed event
        }
      };
    } catch {
      // Ignore SSE errors
    }
    try {
      const r = await fetch("/api/init");
      const j = (await r.json()) as {
        titleMarker?: string;
        autoPaste?: boolean;
        initialDataUrl?: string | null;
        initialFileName?: string | null;
        initialSlides?: InitialSlideInit[];
        batchCount?: number;
        settings?: SketchSettings;
      };
      if (j.titleMarker) document.title = j.titleMarker;
      popupAutoPaste = Boolean(j.autoPaste);
      if (j.settings) settings = j.settings;
      const list =
        j.initialSlides && j.initialSlides.length > 0
          ? j.initialSlides
          : j.initialDataUrl
            ? [
                {
                  id: "init-0",
                  fileName: j.initialFileName || "image.png",
                  dataUrl: j.initialDataUrl,
                  alreadyPasted: false,
                },
              ]
            : [];
      availableBatchCount =
        typeof j.batchCount === "number" && list.length <= 1 && j.batchCount > list.length
          ? j.batchCount
          : 0;
      initialOriginals = list.map((it) => ({
        dataUrl: it.dataUrl,
        alreadyPasted: it.alreadyPasted,
      }));
      renderReel();
      updateButtons();

      if (list.length > 0) {
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          await appendDataUrlSlide(item.dataUrl, item.fileName, {
            select: false,
            isStarting: true,
            alreadyPasted: item.alreadyPasted,
            silent: true,
          });
        }
        activateSlide(slides.length - 1);
        showToast(
          slides.length > 1
            ? `Loaded ${slides.length} images into reel`
            : `Loaded ${slides[0].fileName} (${slides[0].imgW}×${slides[0].imgH})`
        );
      } else {
        await refreshRecentSketches();
      }
    } catch {
      renderReel();
      updateButtons();
    }
    return;
  }

  try {
    await app.connect();
    hostConnected = true;
    const hostCtx = app.getHostContext();
    if (hostCtx?.theme) applyDocumentTheme(hostCtx.theme);
    if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);

    const caps = app.getHostCapabilities();
    canServerTools = Boolean(caps?.serverTools);
    canUpdateContext = Boolean(caps?.updateModelContext);
    canSendMessage = Boolean(caps?.message);

    if (canServerTools) {
      try {
        const res = await app.callServerTool({ name: "configure_sketch", arguments: {} });
        const sc = res.structuredContent as { settings?: SketchSettings } | undefined;
        if (sc?.settings) settings = sc.settings;
      } catch {
        // Use defaults
      }
    }

    updateButtons();
    if (pendingInitialPath) {
      const p = pendingInitialPath;
      pendingInitialPath = null;
      await loadImageFromServerPath(p);
    } else if (pendingFromClipboard) {
      pendingFromClipboard = false;
      await pasteFromClipboard();
    } else {
      await refreshRecentSketches();
    }
  } catch {
    hostConnected = false;
    updateButtons();
  }
}

void init();
