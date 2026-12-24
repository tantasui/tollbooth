// The Tollbooth logo: the site's halftone toll barrier (apps/web/lib/dots.ts), gate raised,
// paper dots on ink, drawn square. Writes an SVG; no dependencies.
//
//   node docs/assets/make-logo.mjs 28 docs/assets/logo.svg      full logo
//   node docs/assets/make-logo.mjs 12 apps/web/app/icon.svg     favicon (coarser grid, legible at 16 px)
//
// logo-1024.png and apps/web/app/apple-icon.png (180 px) are logo.svg rasterised in a browser.
import { writeFileSync } from "node:fs";

const LEVELS = 6, SUB = 4, N = Number(process.argv[2] ?? 28); // grid cells per side
const K = 28 / N; // the shape is drawn on a 28-cell grid
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const r1 = (n) => Math.round(n * 10) / 10;
const OUT = process.argv[3] ?? "logo.svg";

// Grid units, 0..N. Housing bottom-left, arm pivots at its top and rises to the right.
const ground = 23;
const pivot = { x: 8.6, y: 15.2 };
const ang = (-28 * Math.PI) / 180, len = 19.5, half = 2.0;
const field = (gx, gy) => {
  const x = gx * K, y = gy * K;
  let housing = 0;
  if (x >= 3.5 && x <= 9.5 && y >= 13.4 && y <= ground) {
    const cl = x < 4.8 && y < 14.7 && Math.hypot(x - 4.8, y - 14.7) > 1.3;
    const cr = x > 8.2 && y < 14.7 && Math.hypot(x - 8.2, y - 14.7) > 1.3;
    housing = cl || cr ? 0 : 1 - ((x - 3.5) / 6) * 0.3;
  }
  // Arm, in its own coordinates: u along it, v across it.
  const dx = x - pivot.x, dy = y - pivot.y;
  const u = dx * Math.cos(ang) + dy * Math.sin(ang);
  const v = -dx * Math.sin(ang) + dy * Math.cos(ang);
  let arm = 0;
  if (u >= 1.2 && u <= len && Math.abs(v) <= half) {
    const stripe = Math.floor((u - 1.2) / 3.4) % 2 === 0 ? 1 : 0.3;
    const t = (v + half) / (2 * half);
    const end = u > len - 1 ? Math.max(0, len - u) : 1;
    arm = stripe * (1 - t * 0.2) * end;
  }
  const rule = y > ground + 0.4 && y < ground + 1.4 && x > 1.5 && x < 26.5 ? 0.45 : 0;
  return Math.max(housing, arm, rule);
};

// The favicon (small N) fills more of the square and uses fuller dots, so it stays legible at 16 px.
const TIGHT = N <= 16;
const size = 1024, pitch = size * (TIGHT ? 0.96 : 0.84) / N, off = size * (TIGHT ? 0.02 : 0.08);
const DOT = TIGHT ? 1.08 : 0.92;
const paths = Array.from({ length: LEVELS }, () => []);
for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
  let sum = 0;
  for (let i = 0; i < SUB; i++) for (let j = 0; j < SUB; j++) sum += clamp(field(c + (i + 0.5) / SUB, r + (j + 0.5) / SUB));
  const val = sum / (SUB * SUB);
  if (val < 0.04) continue;
  const level = Math.min(LEVELS - 1, Math.ceil(Math.sqrt(val) * LEVELS) - 1);
  paths[level].push(`M${r1(off + (c + 0.5) * pitch)} ${r1(off + (r + 0.5) * pitch - size * (TIGHT ? 0.03 : 0.035))}h0`);
}
const layers = paths.map((p, i) => p.length ? `<path d="${p.join("")}" stroke-width="${r1(((i + 1) / LEVELS) * pitch * DOT)}" stroke="#f2efe6" stroke-linecap="round" fill="none"/>` : "").join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="#1b1a17"/>${layers}</svg>`;
writeFileSync(OUT, svg);
console.log(`${OUT}: ${N}x${N} grid`);
