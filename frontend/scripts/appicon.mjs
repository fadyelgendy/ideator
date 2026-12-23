// Draws the Ideator app icon and writes every size the desktop platforms need:
// build/appicon.png, build/darwin/icon.icns, build/windows/icon.ico and the
// Linux icons under build/linux/icons. `npm run appicon -- --preview` adds a
// contact sheet at bin/appicon-preview.png instead.
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";

const build = join(import.meta.dirname, "..", "..", "build");
const SIZE = 1024;
const K = 0.5522847498; // quarter circle as one cubic
const n = (v) => +v.toFixed(2);

// Apple's macOS icon plate, measured from the system icon mask: a corner leaves
// the edge 214.2 from the corner point, passes (50.4, 50.4), and its handles sit
// 70 along the edge and 61.7 on the diagonal. Windows and Linux icons fill more
// of the canvas with a plainer corner.
const plates = {
  mac: { inset: 102.5, side: 819, path: (L, S) => {
    const k = S / 818.9, leave = 214.2 * k, mid = 50.4 * k, a = 70 * k, b = 61.7 * k;
    const R = L + S, B = L + S;
    return `M${n(L + S / 2)} ${L}H${n(L + leave)}C${n(L + a)} ${L} ${n(L + b)} ${n(L + b)} ${n(L + mid)} ${n(L + mid)}` +
      `C${n(L + b)} ${n(L + b)} ${L} ${n(L + a)} ${L} ${n(L + leave)}V${n(B - leave)}` +
      `C${L} ${n(B - a)} ${n(L + b)} ${n(B - b)} ${n(L + mid)} ${n(B - mid)}C${n(L + b)} ${n(B - b)} ${n(L + a)} ${B} ${n(L + leave)} ${B}` +
      `H${n(R - leave)}C${n(R - a)} ${B} ${n(R - b)} ${n(B - b)} ${n(R - mid)} ${n(B - mid)}` +
      `C${n(R - b)} ${n(B - b)} ${R} ${n(B - a)} ${R} ${n(B - leave)}V${n(L + leave)}` +
      `C${R} ${n(L + a)} ${n(R - b)} ${n(L + b)} ${n(R - mid)} ${n(L + mid)}C${n(R - b)} ${n(L + b)} ${n(R - a)} ${L} ${n(R - leave)} ${L}Z`;
  } },
  desktop: { inset: 48, side: 928, path: (L, S) => {
    const r = 0.16 * S, k = r * K, R = L + S, B = L + S;
    return `M${n(L + r)} ${L}H${n(R - r)}C${n(R - r + k)} ${L} ${R} ${n(L + r - k)} ${R} ${n(L + r)}V${n(B - r)}` +
      `C${R} ${n(B - r + k)} ${n(R - r + k)} ${B} ${n(R - r)} ${B}H${n(L + r)}C${n(L + r - k)} ${B} ${L} ${n(B - r + k)} ${L} ${n(B - r)}` +
      `V${n(L + r)}C${L} ${n(L + r - k)} ${n(L + r - k)} ${L} ${n(L + r)} ${L}Z`;
  } },
};

// The mark is "<i>": code brackets around a cursor whose dot is the idea, in the
// app's own palette of slate with one ochre accent. In plate units: full from
// 100px, bold at 48 and 64px, small at 32px, where the gradients turn to mud.
const full = { height: 0.5, width: 0.085, dot: 2.15, gap: 0.4, shift: 0.012, glow: 0.3, bracket: { y: 0.59, h: 0.235, d: 0.15, t: 0.05, x: 0.19 } };
const bold = { height: 0.55, width: 0.1, dot: 2.1, gap: 0.55, shift: 0.012, glow: 0.26, bracket: { y: 0.6, h: 0.26, d: 0.165, t: 0.062, x: 0.205 } };
const small = { plain: true, height: 0.74, width: 0.133, dot: 2.06, gap: 0.59, glow: 0.18, bracket: { y: 0.56, h: 0.39, d: 0.234, t: 0.086, x: 0.305 } };
// [height, dot, gap, stem width] in pixels for 16 to 24px, too small for brackets.
const tiny = { 16: [10, 4, 1, 2], 20: [12.5, 5, 1.5, 2.5], 22: [13, 5, 1.5, 2.6], 24: [14, 5.5, 1.5, 2.8] };

function mark(px) {
  const t = tiny[px];
  if (t) return { plain: true, pixels: true, height: t[0], width: t[3], dot: t[1] / t[3], gap: t[2] / t[3], glow: 0 };
  return px < 40 ? small : px < 100 ? bold : full;
}

function svg(px, shape, g) {
  const { inset, side, path } = plates[shape];
  const plate = path(inset, side);
  const unit = g.pixels ? SIZE / px : side;
  const w = g.width * unit, dot = g.dot * w, height = g.height * unit, gap = g.gap * w;
  const top = inset + (side - height) / 2 + (g.shift ?? 0) * side;
  const x = SIZE / 2, dotY = top + dot / 2, stemY = top + dot + gap, stemH = top + height - stemY;
  const plain = g.plain, glow = g.glow, reach = 0.62 * side, core = dot / 2 / reach;
  const accent = "#e3ac48";
  let brackets = "";
  if (g.bracket) {
    const b = g.bracket, cy = inset + b.y * side, h = b.h * side, stroke = b.t * side;
    const arm = (s) => `M${n(x + s * (b.x - b.d / 2) * side)} ${n(cy - h / 2)}L${n(x + s * (b.x + b.d / 2) * side)} ${n(cy)}L${n(x + s * (b.x - b.d / 2) * side)} ${n(cy + h / 2)}`;
    brackets = `<path d="${arm(-1)}${arm(1)}" fill="none" stroke="${plain ? "#8b96ac" : "url(#bracket)"}" stroke-width="${n(stroke)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  const bulb = plain ? accent : "url(#bulb)", stem = plain ? accent : "url(#stem)";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${SIZE} ${SIZE}">
<defs>
<linearGradient id="plate" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#222a3b"/><stop offset="1" stop-color="#171c28"/></linearGradient>
<radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${x}" cy="${n(dotY)}" r="${n(reach)}">
<stop offset="0" stop-color="${accent}" stop-opacity="${glow}"/><stop offset="${n(core)}" stop-color="${accent}" stop-opacity="${n(glow * 0.86)}"/>
<stop offset="${n(core + 0.14)}" stop-color="${accent}" stop-opacity="${n(glow * 0.36)}"/><stop offset="0.42" stop-color="${accent}" stop-opacity="${n(glow * 0.1)}"/>
<stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
<linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.16"/><stop offset="0.4" stop-color="#fff" stop-opacity="0"/></linearGradient>
<linearGradient id="bracket" gradientUnits="userSpaceOnUse" x1="0" y1="${n(top)}" x2="0" y2="${n(top + height)}"><stop offset="0" stop-color="#b3a58c"/><stop offset="1" stop-color="#6b768f"/></linearGradient>
<radialGradient id="bulb" gradientUnits="userSpaceOnUse" cx="${n(x - 0.1 * dot)}" cy="${n(dotY - 0.14 * dot)}" r="${n(1.02 * dot)}"><stop offset="0" stop-color="#fbe0a0"/><stop offset="0.5" stop-color="#f1c15e"/><stop offset="1" stop-color="#e0a83f"/></radialGradient>
<linearGradient id="stem" gradientUnits="userSpaceOnUse" x1="0" y1="${n(stemY)}" x2="0" y2="${n(stemY + stemH)}"><stop offset="0" stop-color="#eebc59"/><stop offset="1" stop-color="#d9a13c"/></linearGradient>
<clipPath id="clip"><path d="${plate}"/></clipPath>
</defs>
<path d="${plate}" fill="url(#plate)"/>
<g clip-path="url(#clip)">
${glow ? `<rect width="${SIZE}" height="${SIZE}" fill="url(#glow)"/>` : ""}
${plain ? "" : `<path d="${plate}" fill="none" stroke="url(#rim)" stroke-width="${n(side / 410)}"/>`}
</g>
${brackets}
<circle cx="${x}" cy="${n(dotY)}" r="${n(dot / 2)}" fill="${bulb}"/>
<rect x="${n(x - w / 2)}" y="${n(stemY)}" width="${n(w)}" height="${n(stemH)}" rx="${n(w / 2)}" fill="${stem}"/>
</svg>`;
}

function raster(px, shape) {
  return new Resvg(svg(px, shape, mark(px))).render();
}
const png = (px, shape) => raster(px, shape).asPng();

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 4, "ascii");
  head.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([head, data]);
}

function icns(images) {
  // Standard and @2x representations, smallest first.
  const reps = [[16, "ic04"], [32, "ic11"], [32, "ic05"], [64, "ic12"], [128, "ic07"], [512, "ic13"], [256, "ic08"], [1024, "ic14"], [512, "ic09"], [1024, "ic10"]];
  return chunk("icns", Buffer.concat(reps.map(([px, type]) => chunk(type, images[px]))));
}

function ico(sizes, images) {
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const at = 6 + 16 * i, data = images[size];
    header[at] = header[at + 1] = size % 256;
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...sizes.map((size) => images[size])]);
}

function write(file, data) {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, data);
  return data.length;
}

if (process.argv.includes("--preview")) {
  // Nearest-neighbour zooms on dark and light, so the small sizes can be judged.
  const sizes = [16, 20, 24, 32, 48, 64, 128, 256], cell = 128, gap = 12, band = 300 + gap;
  const zoom = (px) => Math.max(1, Math.floor(cell / px));
  const left = sizes.map((_, c) => gap + sizes.slice(0, c).reduce((sum, px) => sum + px * zoom(px) + gap, 0));
  const width = left.at(-1) + sizes.at(-1) * zoom(256) + gap, height = 4 * band + gap;
  const sheet = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) sheet.set(Math.floor(i / width / band) % 2 ? [236, 236, 239] : [58, 58, 62], i * 4);
  sizes.forEach((px, c) => {
    ["mac", "desktop"].forEach((shape, r) => {
      const pixels = raster(px, shape).pixels, k = zoom(px);
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
        const a = pixels[(y * px + x) * 4 + 3] / 255;
        if (a === 0) continue;
        for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
          for (const base of [gap, gap + band]) {
            const at = ((base + r * 2 * band + 300 - px * k + y * k + dy) * width + left[c] + x * k + dx) * 4;
            for (let channel = 0; channel < 3; channel++) sheet[at + channel] = Math.round(pixels[(y * px + x) * 4 + channel] * a + sheet[at + channel] * (1 - a));
          }
        }
      }
    });
  });
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) sheet.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const crc = (buf) => { let c = ~0; for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } return ~c >>> 0; };
  const part = (type, data) => {
    const len = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]), sum = Buffer.alloc(4);
    len.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const file = join(build, "..", "bin", "appicon-preview.png");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", ihdr), part("IDAT", deflateSync(raw)), part("IEND", Buffer.alloc(0))]));
  console.log(file);
} else {
  const mac = Object.fromEntries([16, 32, 64, 128, 256, 512, 1024].map((px) => [px, png(px, "mac")]));
  const sizes = [256, 128, 64, 48, 32, 24, 20, 16];
  const desktop = Object.fromEntries([...new Set([...sizes, 22, 512])].map((px) => [px, png(px, "desktop")]));
  rmSync(join(build, "linux", "icons"), { recursive: true, force: true });
  write(join(build, "appicon.png"), mac[1024]);
  write(join(build, "darwin", "icon.icns"), icns(mac));
  write(join(build, "windows", "icon.ico"), ico(sizes, desktop));
  for (const px of [512, 256, 128, 64, 48, 32, 24, 22, 16]) {
    write(join(build, "linux", "icons", "hicolor", `${px}x${px}`, "apps", "ideator.png"), desktop[px]);
  }
  console.log("appicon: wrote build/appicon.png, darwin/icon.icns, windows/icon.ico and 9 linux icons");
}
