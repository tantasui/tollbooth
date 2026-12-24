/**
 * Halftone dot art, drawn on the server as SVG. A picture is a function from a point to an
 * intensity in [0, 1]; each cell of a square grid gets one dot whose area follows the
 * average intensity over the cell (sampled 4×4), so edges taper the way printed halftone
 * does. Dots are grouped by size into a few <path>s with round caps, which keeps the markup
 * small: one "M x y h0" per dot.
 */

export type Field = (x: number, y: number) => number;

export interface Dots {
  width: number;
  height: number;
  /** One entry per dot size: stroke width (the diameter) and the path data. */
  layers: { d: number; path: string }[];
  count: number;
}

const LEVELS = 6;
const SUB = 4;

export function halftone(field: Field, cols: number, rows: number, pitch: number): Dots {
  const paths: string[][] = Array.from({ length: LEVELS }, () => []);
  let count = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      for (let i = 0; i < SUB; i++)
        for (let j = 0; j < SUB; j++) sum += clamp(field(c + (i + 0.5) / SUB, r + (j + 0.5) / SUB));
      const v = sum / (SUB * SUB);
      if (v < 0.04) continue;
      // Area follows intensity, so the radius follows its square root; rounded up to a level.
      const level = Math.min(LEVELS - 1, Math.ceil(Math.sqrt(v) * LEVELS) - 1);
      const x = (c + 0.5) * pitch;
      const y = (r + 0.5) * pitch;
      paths[level]!.push(`M${round(x)} ${round(y)}h0`);
      count++;
    }
  }
  return {
    width: cols * pitch,
    height: rows * pitch,
    layers: paths
      .map((p, i) => ({ d: round(((i + 1) / LEVELS) * pitch * 0.92), path: p.join("") }))
      .filter((l) => l.path.length > 0),
    count,
  };
}

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const round = (n: number) => Math.round(n * 10) / 10;

/**
 * A toll barrier, gate raised: a housing on the ground with the arm pivoting from its top,
 * striped and lifting to the right. Grid units; the bottom row stands on whatever rule
 * follows the picture.
 */
export const BARRIER = { cols: 120, rows: 24 };

export const barrierField: Field = (x, y) => {
  const ground = BARRIER.rows;
  // Housing: a box with rounded top corners, lit from the left, with a dark slot (the
  // pivot) near the top.
  let housing = 0;
  if (x >= 5 && x <= 17 && y >= 9 && y <= ground) {
    const corner = (x < 6.5 && y < 10.5 && Math.hypot(x - 6.5, y - 10.5) > 1.5) || (x > 15.5 && y < 10.5 && Math.hypot(x - 15.5, y - 10.5) > 1.5);
    const slot = x >= 9 && x <= 13 && y >= 11.5 && y <= 13.5;
    housing = corner ? 0 : slot ? 0.15 : 0.95 - ((x - 5) / 12) * 0.35;
  }
  // Arm: a band from the pivot rising at a gentle angle; striped every 9 units, lit from above.
  let arm = 0;
  if (x >= 17 && x <= 116) {
    const centre = 12.5 - (x - 17) * 0.1;
    const half = 2.1;
    const t = (y - (centre - half)) / (2 * half);
    if (t >= 0 && t <= 1) {
      const stripe = Math.floor((x - 17) / 9) % 2 === 0 ? 1 : 0.3;
      const end = x > 114 ? Math.max(0, 1 - (x - 114) / 2) : 1;
      arm = stripe * (1 - t * 0.3) * end;
    }
  }
  // Its shadow on the ground, under the housing.
  const shadow = y > ground - 1.2 && x > 2 && x < 24 ? 0.25 : 0;
  return Math.max(housing, arm, shadow);
};

/** TOLLBOOTH in a 5×7 pixel face, each pixel split into 3×3 dots, shaded left to right. */
const GLYPHS: Record<string, string[]> = {
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
};
const WORD = "TOLLBOOTH";
const SPLIT = 3;
export const WORDMARK = { cols: (WORD.length * 6 - 1) * SPLIT, rows: 7 * SPLIT };

export const wordmarkField: Field = (x, y) => {
  const px = Math.floor(x / SPLIT);
  const py = Math.floor(y / SPLIT);
  const letter = WORD[Math.floor(px / 6)];
  const col = px % 6;
  if (!letter || col === 5 || py < 0 || py > 6) return 0;
  if (GLYPHS[letter]![py]![col] !== "1") return 0;
  return 1 - (x / WORDMARK.cols) * 0.55;
};
