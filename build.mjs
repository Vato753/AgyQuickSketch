import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = dirname(fileURLToPath(import.meta.url));
const distDir = join(rootDir, "dist");
mkdirSync(distDir, { recursive: true });

const nodeBanner = {
  js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
};

// 1. Bundle MCP server into a single self-contained ESM file
await build({
  entryPoints: [join(rootDir, "src", "server.ts")],
  outfile: join(distDir, "server.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  sourcemap: false,
  banner: nodeBanner,
});

// 2. Bundle floating popup server into a single self-contained ESM file
await build({
  entryPoints: [join(rootDir, "src", "popup.ts")],
  outfile: join(distDir, "popup.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  sourcemap: false,
  banner: nodeBanner,
});

// 3. Bundle frontend MCP App + Popup UI into a single self-contained HTML file
const appResult = await build({
  entryPoints: [join(rootDir, "src", "app", "main.ts")],
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  target: "es2022",
  minify: true,
});

const bundledJs = appResult.outputFiles[0].text;
const css = readFileSync(join(rootDir, "src", "app", "styles.css"), "utf8");
const template = readFileSync(join(rootDir, "src", "app", "template.html"), "utf8");

const html = template
  .replace("/*__APP_CSS__*/", () => css)
  .replace("/*__APP_JS__*/", () => bundledJs);

writeFileSync(join(distDir, "app.html"), html, "utf8");

console.log(
  `Built AgyQuickSketch: dist/server.mjs, dist/popup.mjs, dist/app.html (${(
    Buffer.byteLength(html, "utf8") / 1024
  ).toFixed(1)} KiB)`
);
