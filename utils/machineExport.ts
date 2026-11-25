// Pick-and-place machine export for admin build mode.
// Splits the current grid (with edits + orientations) into tiles and packages
// one JSON job per tile, the whole-piece JSON, a counts CSV and a layout PNG
// into a single .zip — all in the browser, nothing is sent to the backend.
//
// File format "pipcasso-tile-v1" is what the CR-10 placer (placer.py) reads.

export type TileMode = "fixed" | "even";

export interface TilePlanTile {
  label: string;
  tile_row: number;
  tile_col: number;
  origin_col: number;
  origin_row: number;
  cols: number;
  rows: number;
}

export interface TilePlan {
  tiles: TilePlanTile[];
  widths: number[];
  heights: number[];
  partial: boolean; // true if any edge tile is smaller than the fixed tile size
}

export interface MachineExportOptions {
  grid: number[][];
  rotations: number[][] | null;
  name: string;
  styleId: number | null;
  pitchMm: number;
  tileSize: number;
  mode: TileMode;
  colors: Record<number, { bg: string; text: string }>;
}

export const FORMAT = "pipcasso-tile-v1";

export const ORIENTATION_NOTE =
  "row 0 = top edge of the artwork, col 0 = left edge. rot = degrees clockwise (seen from above) " +
  "relative to the /dice/dice_N.png artwork: 2 and 3 diagonal bottom-left -> top-right at 0, 6 = two vertical " +
  "columns at 0. Only 2, 3 and 6 can need 90; every other value is always 0 (it looks the same at any rotation).";

// ── Tile planning ────────────────────────────────────────────────────────────

function splitFixed(n: number, size: number): number[] {
  const out: number[] = [];
  for (let left = n; left > 0; left -= size) out.push(Math.min(size, left));
  return out;
}

function splitEven(n: number, maxSize: number): number[] {
  const k = Math.ceil(n / maxSize);
  const base = Math.floor(n / k);
  const extra = n % k;
  return Array.from({ length: k }, (_, i) => (i < extra ? base + 1 : base));
}

export function tileLabel(r: number, c: number): string {
  let letters = "";
  let n = r + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return `${letters}${c + 1}`;
}

export function planTiles(rows: number, cols: number, tileSize: number, mode: TileMode): TilePlan {
  const size = Math.max(1, Math.floor(tileSize));
  const widths = mode === "fixed" ? splitFixed(cols, size) : splitEven(cols, size);
  const heights = mode === "fixed" ? splitFixed(rows, size) : splitEven(rows, size);
  const tiles: TilePlanTile[] = [];
  let y = 0;
  heights.forEach((h, r) => {
    let x = 0;
    widths.forEach((w, c) => {
      tiles.push({ label: tileLabel(r, c), tile_row: r, tile_col: c, origin_col: x, origin_row: y, cols: w, rows: h });
      x += w;
    });
    y += h;
  });
  const partial = mode === "fixed" && (cols % size !== 0 || rows % size !== 0);
  return { tiles, widths, heights, partial };
}

// ── Grid helpers ─────────────────────────────────────────────────────────────

/** Only 2, 3 and 6 have a direction; 180° looks identical to 0°, so reduce to 0 / 90. */
export function machineRotation(value: number, rot: number | undefined): number {
  if (value !== 2 && value !== 3 && value !== 6) return 0;
  const r = (((rot ?? 0) % 360) + 360) % 360;
  return r % 180 === 90 ? 90 : 0;
}

export function countValues(grid: number[][]): Record<string, number> {
  const counts: Record<string, number> = { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0, "5": 0, "6": 0 };
  for (const row of grid) for (const v of row) counts[String(v)] = (counts[String(v)] ?? 0) + 1;
  return counts;
}

function subGrid<T>(grid: T[][], t: TilePlanTile): T[][] {
  return grid.slice(t.origin_row, t.origin_row + t.rows).map((row) => row.slice(t.origin_col, t.origin_col + t.cols));
}

const mm = (n: number) => Math.round(n * 10) / 10;
const inches = (n: number) => Math.round((n / 25.4) * 100) / 100;

// ── Layout PNG ───────────────────────────────────────────────────────────────

async function renderTileLayoutPng(
  grid: number[][],
  plan: TilePlan,
  colors: Record<number, { bg: string; text: string }>,
): Promise<Blob> {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const ppd = Math.max(3, Math.min(14, Math.floor(2400 / Math.max(rows, cols))));
  const canvas = document.createElement("canvas");
  canvas.width = cols * ppd;
  canvas.height = rows * ppd;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser could not allocate the layout canvas");
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (colors[grid[r][c]] ?? colors[0]).bg;
      ctx.fillRect(c * ppd, r * ppd, ppd, ppd);
    }
  }
  const line = Math.max(2, Math.floor(ppd / 3));
  ctx.lineWidth = line;
  ctx.strokeStyle = "#e8193c";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const t of plan.tiles) {
    const x = t.origin_col * ppd, y = t.origin_row * ppd, w = t.cols * ppd, h = t.rows * ppd;
    ctx.strokeRect(x + line / 2, y + line / 2, w - line, h - line);
    const fs = Math.max(12, Math.floor(Math.min(w, h) / 4));
    ctx.font = `bold ${fs}px Arial, sans-serif`;
    ctx.lineWidth = Math.max(2, fs / 8);
    ctx.strokeStyle = "#000";
    ctx.strokeText(t.label, x + w / 2, y + h / 2);
    ctx.fillStyle = "#fff";
    ctx.fillText(t.label, x + w / 2, y + h / 2);
    ctx.lineWidth = line;
    ctx.strokeStyle = "#e8193c";
  }
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not encode layout PNG"))), "image/png"),
  );
  canvas.width = canvas.height = 0;
  return blob;
}

// ── Minimal ZIP writer (stored, no compression — no extra npm dependency) ───

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function makeZip(files: { path: string; data: Uint8Array }[]): Blob {
  const enc = new TextEncoder();
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const name = enc.encode(f.path);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true);      // stored
    local.setUint16(10, dosTime, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, dosTime, true);
    cd.setUint16(14, dosDate, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }

  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: "application/zip" });
}

// ── Package builder ──────────────────────────────────────────────────────────

export function safeName(name: string): string {
  return (name.trim() || "pipcasso_piece").replace(/[^\w\-]+/g, "_").slice(0, 60);
}

export async function buildMachinePackage(opts: MachineExportOptions): Promise<{ blob: Blob; filename: string; plan: TilePlan }> {
  const { grid, rotations, name, styleId, pitchMm, tileSize, mode, colors } = opts;
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  if (!rows || !cols) throw new Error("No grid to export");

  const rot = grid.map((row, r) => row.map((v, c) => machineRotation(v, rotations?.[r]?.[c])));
  const plan = planTiles(rows, cols, tileSize, mode);
  const enc = new TextEncoder();
  const files: { path: string; data: Uint8Array }[] = [];
  const base = safeName(name);
  const created = new Date().toISOString();
  const counts = countValues(grid);

  const csv: string[] = [["tile", "cols", "rows", "size_mm", "dice", "value_0", "value_1", "value_2", "value_3", "value_4", "value_5", "value_6", "rot90_needed"].join(",")];
  let rotTotal = 0;

  for (const t of plan.tiles) {
    const g = subGrid(grid, t);
    const rr = subGrid(rot, t);
    const tc = countValues(g);
    const rot90 = rr.reduce((s, row) => s + row.filter((x) => x === 90).length, 0);
    rotTotal += rot90;
    const job = {
      format: FORMAT,
      piece: name,
      tile: t.label,
      tile_row: t.tile_row,
      tile_col: t.tile_col,
      tiles_across: plan.widths.length,
      tiles_down: plan.heights.length,
      origin_in_piece: { col: t.origin_col, row: t.origin_row },
      cols: t.cols,
      rows: t.rows,
      pitch_mm: pitchMm,
      size_mm: [mm(t.cols * pitchMm), mm(t.rows * pitchMm)],
      counts: tc,
      rot90_needed: rot90,
      orientation: ORIENTATION_NOTE,
      created,
      grid: g,
      rot: rr,
    };
    files.push({ path: `${base}/tiles/${t.label}.json`, data: enc.encode(JSON.stringify(job)) });
    csv.push([t.label, t.cols, t.rows, `${Math.round(t.cols * pitchMm)} x ${Math.round(t.rows * pitchMm)}`, t.cols * t.rows,
      ...[0, 1, 2, 3, 4, 5, 6].map((v) => tc[String(v)]), rot90].join(","));
  }
  csv.push(["TOTAL", cols, rows, `${Math.round(cols * pitchMm)} x ${Math.round(rows * pitchMm)}`, rows * cols,
    ...[0, 1, 2, 3, 4, 5, 6].map((v) => counts[String(v)]), rotTotal].join(","));

  const piece = {
    format: FORMAT,
    name,
    style: styleId,
    pitch_mm: pitchMm,
    cols,
    rows,
    size_mm: [mm(cols * pitchMm), mm(rows * pitchMm)],
    size_in: [inches(cols * pitchMm), inches(rows * pitchMm)],
    tiling: mode === "fixed" ? `fixed ${tileSize}x${tileSize}` : `even split, max ${tileSize}x${tileSize}`,
    tile_cols: plan.widths,
    tile_rows: plan.heights,
    tile_count: plan.tiles.length,
    dice_total: rows * cols,
    counts,
    rot90_needed: rotTotal,
    orientation: ORIENTATION_NOTE,
    created,
    tiles: plan.tiles,
    grid,
    rot,
  };
  files.push({ path: `${base}/piece.json`, data: enc.encode(JSON.stringify(piece)) });
  files.push({ path: `${base}/counts.csv`, data: enc.encode(csv.join("\r\n") + "\r\n") });

  const layout = await renderTileLayoutPng(grid, plan, colors);
  files.push({ path: `${base}/tile_layout.png`, data: new Uint8Array(await layout.arrayBuffer()) });

  const readme = [
    `Pipcasso machine files: ${name}`,
    `Created ${created}`,
    ``,
    `${cols} x ${rows} dice at ${pitchMm} mm = ${mm(cols * pitchMm)} x ${mm(rows * pitchMm)} mm (${inches(cols * pitchMm)}" x ${inches(rows * pitchMm)}")`,
    `${plan.tiles.length} tiles (${plan.widths.length} across x ${plan.heights.length} down), ${piece.tiling}`,
    ``,
    `tiles/<label>.json  one job per tile for the pick-and-place machine (grid + rot + counts)`,
    `piece.json          the whole piece: grid, rot, tile list, counts`,
    `counts.csv          dice needed per tile and in total (value 0 = blank die)`,
    `tile_layout.png     where each tile goes when assembling the piece`,
    ``,
    `Tile labels: rows are letters (A = top), columns are numbers (1 = left).`,
    ORIENTATION_NOTE,
  ].join("\r\n");
  files.push({ path: `${base}/README.txt`, data: enc.encode(readme + "\r\n") });

  return { blob: makeZip(files), filename: `${base}_machine_files.zip`, plan };
}
