import { memo, useMemo, useState } from "react";
import { buildMachinePackage, countValues, planTiles, type TileMode } from "@/utils/machineExport";
import { downloadBlob } from "@/utils/diceImageExport";

// Admin build mode → "Pick & place machine files" panel.
// Memoized like PngDownloadPanel so typing here never re-renders the big grid.

const inputStyle = {
  padding: "0.3rem", backgroundColor: "#333", color: "#eee",
  border: "1px solid #555", borderRadius: 4,
} as const;

const MachineExportPanel = memo(function MachineExportPanel({ grid, orientations, styleId, colors }: {
  grid: number[][];
  orientations: number[][] | null;
  styleId: number | null;
  colors: Record<number, { bg: string; text: string; label?: string }>;
}) {
  const [name, setName] = useState("");
  const [pitchMm, setPitchMm] = useState(10);
  const [tileSize, setTileSize] = useState(30);
  const [mode, setMode] = useState<TileMode>("fixed");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");

  const rows = grid.length;
  const cols = grid[0]?.length ?? 0;
  const plan = useMemo(() => planTiles(rows, cols, tileSize, mode), [rows, cols, tileSize, mode]);
  const counts = useMemo(() => countValues(grid), [grid]);

  const pitchOk = pitchMm > 0 && pitchMm < 100;
  const tileOk = tileSize >= 1 && tileSize <= 500;
  const inch = (d: number) => ((d * pitchMm) / 25.4).toFixed(1);
  const snapCols = Math.max(tileSize, Math.round(cols / tileSize) * tileSize);
  const snapRows = Math.max(tileSize, Math.round(rows / tileSize) * tileSize);

  const handleDownload = async () => {
    if (busy || !pitchOk || !tileOk) return;
    setBusy(true);
    setResult("");
    try {
      const pieceName = name.trim() || `Pipcasso ${cols}x${rows}`;
      const { blob, filename } = await buildMachinePackage({
        grid, rotations: orientations, name: pieceName, styleId,
        pitchMm, tileSize, mode, colors,
      });
      downloadBlob(blob, filename);
      setResult(`✓ ${filename} — ${plan.tiles.length} tiles, ${(blob.size / 1024).toFixed(0)} KB`);
    } catch (err) {
      console.error("[admin-build] machine export failed:", err);
      setResult(`✗ Export failed: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{
      marginTop: "1.5rem", padding: "0.75rem 1rem",
      backgroundColor: "#222", border: "1px solid #444", borderRadius: 8,
      display: "flex", flexDirection: "column", gap: "0.6rem",
    }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "center" }}>
        <span style={{ fontSize: "0.75rem", color: "#666", letterSpacing: 1, textTransform: "uppercase" }}>
          Pick &amp; place machine files
        </span>
        <label style={{ fontSize: "0.8rem", color: "#aaa" }}>
          Piece name{" "}
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Pipcasso ${cols}x${rows}`}
            style={{ ...inputStyle, width: 180 }} />
        </label>
        <label style={{ fontSize: "0.8rem", color: "#aaa" }}>
          Die size (mm){" "}
          <input type="number" step={0.01} min={1} value={pitchMm}
            onChange={(e) => setPitchMm(Number(e.target.value))} style={{ ...inputStyle, width: 70 }} />
        </label>
        <label style={{ fontSize: "0.8rem", color: "#aaa" }}>
          Tile size (dice){" "}
          <input type="number" min={1} max={500} value={tileSize}
            onChange={(e) => setTileSize(Number(e.target.value))} style={{ ...inputStyle, width: 60 }} />
        </label>
        <label style={{ fontSize: "0.8rem", color: "#aaa" }}>
          Tiling{" "}
          <select value={mode} onChange={(e) => setMode(e.target.value as TileMode)} style={inputStyle}>
            <option value="fixed">Fixed size (standard tiles)</option>
            <option value="even">Even split (max size)</option>
          </select>
        </label>
        <button
          onClick={handleDownload}
          disabled={busy || !pitchOk || !tileOk}
          style={{
            padding: "0.5rem 1.25rem", backgroundColor: "#d35400", color: "#fff",
            border: "none", borderRadius: 6, cursor: busy ? "not-allowed" : "pointer",
            opacity: busy || !pitchOk || !tileOk ? 0.5 : 1, fontWeight: "bold", fontSize: "0.9rem",
          }}
        >
          {busy ? "Packaging…" : "Download machine files (.zip)"}
        </button>
      </div>

      <div style={{ fontSize: "0.75rem", color: "#888" }}>
        {cols} × {rows} dice = {(rows * cols).toLocaleString()} dice
        {" · "}{(cols * pitchMm).toFixed(0)} × {(rows * pitchMm).toFixed(0)} mm ({inch(cols)}″ × {inch(rows)}″)
        {" · "}{plan.tiles.length} tiles: {plan.widths.length} across [{plan.widths.join(", ")}] × {plan.heights.length} down [{plan.heights.join(", ")}]
        {" · "}tile {tileSize} dice = {(tileSize * pitchMm).toFixed(0)} mm ({inch(tileSize)}″)
      </div>

      <div style={{ fontSize: "0.75rem", color: "#888" }}>
        Dice needed: {[0, 1, 2, 3, 4, 5, 6].map((v) => `${v === 0 ? "blank" : v}: ${counts[String(v)].toLocaleString()}`).join(" · ")}
      </div>

      {plan.partial && (
        <div style={{ fontSize: "0.78rem", color: "#e07830" }}>
          ⚠ {cols} × {rows} isn’t a whole number of {tileSize}-dice tiles, so the right/bottom edge tiles will be smaller.
          For whole tiles set Width {snapCols} and Height {snapRows} above, re-crop and regenerate.
        </div>
      )}

      {result && (
        <div style={{ fontSize: "0.8rem", color: result.startsWith("✓") ? "#27ae60" : "#e74c3c" }}>
          {result}
        </div>
      )}
    </div>
  );
});

export default MachineExportPanel;
