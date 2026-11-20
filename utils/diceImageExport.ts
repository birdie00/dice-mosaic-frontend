// Client-side PNG export for admin build mode.
// Renders the current grid (with manual edits) and its orientations to a
// canvas in the browser, so nothing is sent to the backend.

export type DiceColors = Record<number, { bg: string; text: string }>;

// Browsers start failing on canvases well before Chrome's ~268M-pixel cap
// (Safari/mobile far sooner), so warn above this.
export const MAX_SAFE_PIXELS = 100_000_000;

const CELL_BG = "#1a1a1a";          // matches the on-screen dice view cell background
const GRID_LINE = "#e8193c";        // every-10-cells guide lines on the dice map
const LABEL_BG = "#ffffff";
const LABEL_TEXT = "#111111";

/** Label gutter width for the dice map (fits 3-digit row/col numbers). */
function labelGutter(ppd: number) {
  return Math.ceil(ppd * 1.6);
}

export function mosaicImageSize(rows: number, cols: number, ppd: number) {
  return { width: cols * ppd, height: rows * ppd };
}

export function diceMapImageSize(rows: number, cols: number, ppd: number) {
  const g = labelGutter(ppd);
  return { width: cols * ppd + 2 * g, height: rows * ppd + 2 * g };
}

const yieldToBrowser = () => new Promise<void>((r) => setTimeout(r, 0));

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${src}`));
    img.src = src;
  });
}

/** Downscale by halving steps so a 1657px die PNG stays crisp at 20–30px. */
function downscale(img: HTMLImageElement, target: number): HTMLCanvasElement {
  let src: CanvasImageSource = img;
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  let canvas = document.createElement("canvas");
  do {
    w = Math.max(target, Math.floor(w / 2));
    h = Math.max(target, Math.floor(h / 2));
    const next = document.createElement("canvas");
    next.width = w;
    next.height = h;
    const ctx = next.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, 0, 0, w, h);
    src = canvas = next;
  } while (w > target || h > target);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Browser could not encode PNG (image too large?)"))),
      "image/png",
    );
  });
}

function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(`Browser could not allocate a ${width}×${height} canvas`);
  return { canvas, ctx };
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Dice view: each cell is /dice/dice_N.png at 95% on a #1a1a1a cell,
 * rotated by its orientation, exactly like the on-screen dice view.
 */
export async function renderMosaicPng(
  grid: number[][],
  orientations: number[][] | null,
  ppd: number,
  onProgress?: (fraction: number) => void,
): Promise<Blob> {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;

  // One pre-rendered sprite per value × rotation
  const faces = await Promise.all([0, 1, 2, 3, 4, 5, 6].map((v) => loadImage(`/dice/dice_${v}.png`)));
  const inner = Math.round(ppd * 0.95);
  const scaled = faces.map((img) => downscale(img, inner));
  const sprites = new Map<string, HTMLCanvasElement>();
  for (let v = 0; v <= 6; v++) {
    for (const rot of [0, 90, 180, 270]) {
      const { canvas, ctx } = newCanvas(ppd, ppd);
      ctx.fillStyle = CELL_BG;
      ctx.fillRect(0, 0, ppd, ppd);
      ctx.translate(ppd / 2, ppd / 2);
      ctx.rotate((rot * Math.PI) / 180);
      ctx.drawImage(scaled[v], -inner / 2, -inner / 2, inner, inner);
      sprites.set(`${v}_${rot}`, canvas);
    }
  }

  const { width, height } = mosaicImageSize(rows, cols, ppd);
  const { canvas, ctx } = newCanvas(width, height);
  ctx.fillStyle = CELL_BG;
  ctx.fillRect(0, 0, width, height);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = grid[r][c];
      const rot = ((((orientations?.[r]?.[c] ?? 0) % 360) + 360) % 360);
      const sprite = sprites.get(`${v}_${rot}`) ?? sprites.get(`${v}_0`);
      if (sprite) ctx.drawImage(sprite, c * ppd, r * ppd);
    }
    if (r % 20 === 19) {
      onProgress?.((r + 1) / rows);
      await yieldToBrowser();
    }
  }
  onProgress?.(1);
  const blob = await canvasToBlob(canvas);
  canvas.width = canvas.height = 0; // release memory
  return blob;
}

/**
 * Number view: each cell shows its value on its dice color with contrasting
 * text, guide lines every 10 cells, and 1-based row/column labels on all edges.
 */
export async function renderDiceMapPng(
  grid: number[][],
  colors: DiceColors,
  ppd: number,
  onProgress?: (fraction: number) => void,
): Promise<Blob> {
  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const g = labelGutter(ppd);
  const { width, height } = diceMapImageSize(rows, cols, ppd);
  const { canvas, ctx } = newCanvas(width, height);

  ctx.fillStyle = LABEL_BG;
  ctx.fillRect(0, 0, width, height);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Cells
  const cellFont = `bold ${Math.floor(ppd * 0.62)}px Arial, sans-serif`;
  ctx.font = cellFont;
  for (let r = 0; r < rows; r++) {
    const y = g + r * ppd;
    for (let c = 0; c < cols; c++) {
      const v = grid[r][c];
      const color = colors[v] ?? colors[0];
      const x = g + c * ppd;
      ctx.fillStyle = color.bg;
      ctx.fillRect(x, y, ppd, ppd);
      ctx.fillStyle = color.text;
      ctx.fillText(String(v), x + ppd / 2, y + ppd / 2 + 1);
    }
    if (r % 20 === 19) {
      onProgress?.((r + 1) / rows);
      await yieldToBrowser();
    }
  }

  // Guide lines every 10 cells (plus the outer border)
  ctx.fillStyle = GRID_LINE;
  const lw = 2;
  for (let c = 0; c <= cols; c += 10) {
    ctx.fillRect(g + c * ppd - lw / 2, g, lw, rows * ppd);
  }
  if (cols % 10) ctx.fillRect(g + cols * ppd - lw / 2, g, lw, rows * ppd);
  for (let r = 0; r <= rows; r += 10) {
    ctx.fillRect(g, g + r * ppd - lw / 2, cols * ppd, lw);
  }
  if (rows % 10) ctx.fillRect(g, g + rows * ppd - lw / 2, cols * ppd, lw);

  // Row/column labels on all four edges; every 10th is bold and red
  const labelSize = Math.floor(ppd * 0.45);
  const drawLabel = (n: number, x: number, y: number) => {
    const major = n % 10 === 0;
    ctx.font = `${major ? "bold " : ""}${labelSize}px Arial, sans-serif`;
    ctx.fillStyle = major ? GRID_LINE : LABEL_TEXT;
    ctx.fillText(String(n), x, y);
  };
  for (let c = 0; c < cols; c++) {
    const x = g + c * ppd + ppd / 2;
    drawLabel(c + 1, x, g / 2);
    drawLabel(c + 1, x, height - g / 2);
  }
  for (let r = 0; r < rows; r++) {
    const y = g + r * ppd + ppd / 2;
    drawLabel(r + 1, g / 2, y);
    drawLabel(r + 1, width - g / 2, y);
  }

  onProgress?.(1);
  const blob = await canvasToBlob(canvas);
  canvas.width = canvas.height = 0;
  return blob;
}
