"use client";

import { memo, useRef, type CSSProperties } from "react";

// Simple data table for the "table" slide layout. Read-only in thumbnails /
// present / export; in the editor (onChange provided) every cell is an
// inline-editable contentEditable that commits on blur, plus grid keyboard
// navigation (Tab/Enter/arrows), TSV paste, and a control bar to add/remove
// rows and columns. Cells are PLAIN text (no inline markers).

type TableT = { header?: string[]; rows?: string[][] };

// Grid ceiling. sanitizeSlides (backend decks.go) truncates a saved table to 8
// columns and 12 rows, so the editor refuses to grow past that — otherwise the
// user types into cells the server silently drops, and only finds out on reload.
const MAX_COLS = 8;
const MAX_ROWS = 12;

// Per-cell rune cap, mirrored from the server's per-cell bound (decks.go:
// capRow(header/row, 8, 120) on both the header and body path). Cells here are
// contentEditable spans, so the maxLength attribute that bounds notes/imagePrompt/
// alt (PresentationStudio.tsx) has nothing to attach to — without a client-side
// cap, a cell typed past 120 runes autosaves, then the server shears it mid-word;
// slidesShrank only compares row/column counts, so a same-shape truncation is
// never caught and no toast fires. Array.from (not .slice/.length, which walk
// UTF-16 code units) so a surrogate pair can't be cut in half, matching Go's
// []rune walk in capStr.
const CELL_MAX = 120;
const capCell = (s: string) => {
  const chars = Array.from(s);
  return chars.length > CELL_MAX ? chars.slice(0, CELL_MAX).join("") : s;
};

// Visually-hidden caption. Gives the table an accessible name (the slide title)
// without painting anything. Inline rather than a utility class because
// presentation.css has no sr-only helper to lean on.
const SR_ONLY: CSSProperties = {
  position: "absolute", width: 1, height: 1, margin: -1, padding: 0,
  overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap", border: 0,
};

// Per-cell bidi lives in the stylesheet now, next to the `text-align: start` it
// corrects: `unicode-bidi: plaintext` is declared on `.dk-table th, .dk-table td`
// and again on `.dk-tcell` (presentation.css). The inline BIDI_PLAINTEXT copy
// that carried it here until that rule shipped is gone — see the CSS comment for
// why it is stated twice (unicode-bidi does not inherit, and .dk-tcell is a
// display:block child, i.e. its own bidi paragraph).

// Which way a keypress moves the caret through the grid. "next"/"prev" are the
// Tab directions (they wrap across rows); "up"/"down" stay in the column.
type NavDir = "up" | "down" | "next" | "prev";

// True when `s` reads as a number/currency/percent: optional leading/trailing
// $ € £ % and +/- sign, thousands separators (, or space or Arabic comma ٬),
// decimals (. or Arabic ٫), Western (0-9) or Arabic-Indic (٠-٩) digits, and an
// optional magnitude suffix (4.2M, 1.3bn, 3x) — a deck table is mostly business
// magnitudes, and without the suffix "$4.2M" scored as text and left-aligned,
// i.e. the feature missed its primary case.
// Used only to decide column alignment — never to alter the stored cell text.
// Exported because the PPTX table branch (deckExport.ts) runs the same
// per-column majority vote to right-align numeric columns: one definition of
// "numeric", or screen and export drift apart on the same deck.
export function isNumericCell(s: string): boolean {
  let t = s.trim();
  if (!t) return false;
  // Accounting negative: "(1,240)" is how a finance table writes a minus, so
  // judge what is inside the parens. The stored cell text is untouched.
  if (t.length > 2 && t.startsWith("(") && t.endsWith(")")) t = t.slice(1, -1).trim();
  return /^[+\-−]?\s*[$€£]?\s*[\d٠-٩]+(?:[,.٫٬  \s][\d٠-٩]+)*\s*(?:bn|mn|tn|[KMBTkmbt]|[xX])?\s*[%٪]?\s*[$€£]?$/.test(t);
}

// One editable cell. `r`/`c` are its grid coordinates (r = -1 is the header
// row) and are mirrored onto data-r/data-c so the wrap div can find any cell by
// address when a keypress or a pasted block has to move focus there.
function TCell({ value, r, c, label, onNav, onCommit, onPasteGrid }: {
  value: string;
  r: number;
  c: number;
  label: string;
  onNav: (r: number, c: number, to: NavDir) => boolean;
  onCommit: (v: string) => void;
  onPasteGrid: (r: number, c: number, text: string) => boolean;
}) {
  return (
    <span
      className="dk-tcell"
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      // Same treatment every other editable field in the studio gets: without a
      // role + name a 5x8 table is 40 anonymous edit fields to a screen reader.
      role="textbox"
      aria-label={label}
      aria-multiline={false}
      data-r={r}
      data-c={c}
      onBlur={(e) => {
        const v = (e.currentTarget.textContent || "").trim();
        if (v !== value) onCommit(v);
      }}
      onKeyDown={(e) => {
        // Ignore keys that belong to an in-flight IME candidate so composed
        // input (Arabic/CJK/Indic) isn't dropped and the cell isn't ejected.
        if ((e.nativeEvent as any).isComposing || (e.nativeEvent as any).keyCode === 229) return;
        // Enter walks down the column (spreadsheet habit); on the last row there
        // is nowhere to go, so it falls back to the old behaviour and blurs.
        if (e.key === "Enter") {
          e.preventDefault();
          if (!onNav(r, c, "down")) (e.currentTarget as HTMLElement).blur();
          return;
        }
        // Tab walks the row and wraps. When there is no cell that way we do NOT
        // preventDefault, so Tab still leaves the table — a grid that eats every
        // Tab is a keyboard trap.
        if (e.key === "Tab") {
          if (onNav(r, c, e.shiftKey ? "prev" : "next")) e.preventDefault();
          return;
        }
        // Escape is the direct way out mid-grid (the edit commits, as on any blur).
        if (e.key === "Escape") { e.preventDefault(); (e.currentTarget as HTMLElement).blur(); return; }
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          // Only jump rows from the edge of the cell, so the caret can still
          // walk the visual lines of a cell whose text wrapped.
          const sel = window.getSelection();
          if (!sel || !sel.isCollapsed) return;
          const atEdge = e.key === "ArrowUp"
            ? sel.anchorOffset === 0
            : sel.anchorOffset === (e.currentTarget.textContent || "").length;
          if (atEdge && onNav(r, c, e.key === "ArrowUp" ? "up" : "down")) e.preventDefault();
        }
      }}
      onPaste={(e) => {
        e.preventDefault();
        const txt = e.clipboardData.getData("text/plain");
        // A spreadsheet range arrives as TSV. Spread it across the grid from
        // this cell instead of flattening a whole block into one cell.
        if (/[\t\r\n]/.test(txt) && onPasteGrid(r, c, txt)) return;
        document.execCommand("insertText", false, txt.replace(/\s*[\r\n]+\s*/g, " "));
      }}
    >
      {value}
    </span>
  );
}

function DeckTableImpl({ table, dir, onChange, ar, caption, style, "data-density": density, "data-overflow": overflow }: {
  table?: TableT;
  dir: "rtl" | "ltr";
  onChange?: (t: TableT) => void;
  ar?: boolean;
  // Slide title, rendered as a visually-hidden <caption>. Optional: a table
  // without one still renders, it just has no accessible name.
  caption?: string;
  // Adaptive sizing, computed by the studio (densityProps) and spread straight
  // onto the wrap — the same bundle every other list family gets: `style`
  // carries the --dk-fs multiplier presentation.css scales cell type/padding by,
  // and the data-attrs pick the spacing bucket. The table cannot compute it
  // itself: the budget depends on the stage the slide is drawn at, which only the
  // caller knows. All three are optional, so the read-only/thumbnail callers that
  // pass none render exactly as before.
  style?: CSSProperties;
  "data-density"?: string;
  "data-overflow"?: "2";
}) {
  // Defensive shape coercion: header/rows may come from raw model output, a
  // from-text import, or a hand-edited saved deck. A non-array (e.g. rows:{}
  // or a row that is a string) would crash .map / .length and white-screen the
  // whole studio — so normalise to arrays here and never trust the type.
  const header = (Array.isArray(table?.header) ? (table!.header as unknown[]) : []).map(
    (c) => (c == null ? "" : String(c)),
  );
  const rows = (Array.isArray(table?.rows) ? (table!.rows as unknown[]) : [])
    .filter((r): r is unknown[] => Array.isArray(r))
    .map((r) => r.map((c) => (c == null ? "" : String(c))));
  // True column count. The grid renders and edits EVERY column — there is no
  // render cap, or columns past the cap would be invisible and uneditable while
  // structural ops (which act on the real grid) silently dropped them.
  const cols = Math.max(header.length, ...rows.map((r) => r.length), 1);
  const realCols = cols;
  const editable = !!onChange;

  // Per-column numeric detection drives right-alignment (the CSS targets
  // [data-num] with `text-align: end`, RTL-safe). A column is numeric when MOST
  // of its non-empty body cells parse as a number/currency/percent. Column 0 is
  // never numeric — it is the row-label anchor (data-rowlabel) and takes
  // precedence even when its values look numeric.
  const numericCol = Array.from({ length: cols }, (_, c) => {
    if (c === 0) return false;
    let total = 0;
    let numeric = 0;
    for (const row of rows) {
      const cell = String(row[c] ?? "").trim();
      if (!cell) continue;
      total++;
      if (isNumericCell(cell)) numeric++;
    }
    return total > 0 && numeric / total > 0.5;
  });

  // Scope for the data-r/data-c cell lookup that keyboard navigation uses, so
  // one table on a slide can never pull focus into another.
  const wrapRef = useRef<HTMLDivElement>(null);

  // `latest` mirrors the committed table and is updated SYNCHRONOUSLY on every
  // commit (before the async setState flush). So when a cell blur commits its
  // edit and the same click then runs a structural op (add/remove row/col), the
  // structural patch is built from the just-committed value instead of a stale
  // render snapshot — otherwise the second patch would clobber the cell edit.
  const latest = useRef<{ header: string[]; rows: string[][] }>({ header, rows });
  latest.current = { header, rows };
  const commit = (next: { header: string[]; rows: string[][] }) => { latest.current = next; onChange?.(next); };

  const setHeaderCell = (c: number, v: string) => {
    const h = latest.current.header.slice(); h[c] = capCell(v);
    commit({ header: h, rows: latest.current.rows });
  };
  const setBodyCell = (r: number, c: number, v: string) =>
    commit({ header: latest.current.header, rows: latest.current.rows.map((row, ri) => (ri === r ? Array.from({ length: Math.max(cols, row.length) }, (_, ci) => (ci === c ? capCell(v) : String(row[ci] ?? ""))) : row)) });
  const addRow = () => latest.current.rows.length < MAX_ROWS && commit({ header: latest.current.header, rows: [...latest.current.rows, Array.from({ length: cols }, () => "")] });
  // The header is padded to the REAL grid width before the new cell is appended:
  // with a short header over wider rows (capRow truncates but never pads) it
  // would otherwise grow one step behind the body forever and the new header
  // cell would land over the wrong column.
  const addCol = () => realCols < MAX_COLS && commit({ header: [...Array.from({ length: realCols }, (_, i) => latest.current.header[i] || ""), ""], rows: latest.current.rows.map((r) => { const w = Math.max(realCols, r.length); return [...Array.from({ length: w }, (_, i) => r[i] || ""), ""]; }) });
  // Index-addressed so a future per-row/per-column handle can delete in place;
  // the control bar passes no index and so still removes the last row/column.
  const delRow = (i = latest.current.rows.length - 1) => latest.current.rows.length > 1 && commit({ header: latest.current.header, rows: latest.current.rows.filter((_, ri) => ri !== i) });
  const delCol = (i = realCols - 1) => realCols > 1 && commit({ header: latest.current.header.filter((_, ci) => ci !== i), rows: latest.current.rows.map((r) => r.filter((_, ci) => ci !== i)) });

  // Move focus to a cell by address (r = -1 is the header row). Returns false
  // when no such cell is rendered, which is how callers decide whether to fall
  // through to the browser's own key handling.
  const focusCell = (r: number, c: number): boolean => {
    const el = wrapRef.current?.querySelector<HTMLElement>(`.dk-tcell[data-r="${r}"][data-c="${c}"]`);
    if (!el) return false;
    el.focus();
    // Select the whole cell on arrival so typing replaces it, as it does in a
    // spreadsheet — that is what makes tabbing through a blank grid fast.
    const sel = window.getSelection();
    if (sel) { const rg = document.createRange(); rg.selectNodeContents(el); sel.removeAllRanges(); sel.addRange(rg); }
    return true;
  };

  const topRow = header.length > 0 ? -1 : 0;
  const nav = (r: number, c: number, to: NavDir): boolean => {
    const lastRow = rows.length - 1;
    if (to === "up") return r > topRow && focusCell(r - 1, c);
    if (to === "down") return r < lastRow && focusCell(r + 1, c);
    if (to === "prev") return c > 0 ? focusCell(r, c - 1) : r > topRow && focusCell(r - 1, cols - 1);
    if (c < cols - 1) return focusCell(r, c + 1);
    if (r < lastRow) return focusCell(r + 1, 0);
    // Tab off the last cell grows the table, but only from a row that has
    // something in it — otherwise a keyboard user tabbing through the page
    // spawns empty rows instead of moving on. The cap is the server's.
    if (rows.length >= MAX_ROWS || !(rows[lastRow] || []).some((cell) => cell.trim())) return false;
    addRow();
    // The new row exists only after the parent's setState commits, so reach for
    // it next frame rather than querying a DOM that has no such row yet.
    requestAnimationFrame(() => focusCell(lastRow + 1, 0));
    return true;
  };

  // Paste a TSV block (a copied spreadsheet range) across the grid starting at
  // (r0,c0), growing rows/columns up to the server's cap and dropping the
  // overflow. Returns false for anything that isn't really a block, so the cell
  // can fall back to inserting it as text.
  const pasteGrid = (r0: number, c0: number, text: string): boolean => {
    const grid = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n").map((line) => line.split("\t").map((s) => s.trim()));
    if (grid.length <= 1 && grid[0].length <= 1) return false;
    const width = Math.min(MAX_COLS, Math.max(realCols, c0 + Math.max(...grid.map((g) => g.length))));
    // Pad to a rectangle: a block written into ragged rows would otherwise put
    // cells at indices the other rows don't have, and the columns would shear.
    const pad = (row: string[]) => Array.from({ length: width }, (_, i) => row[i] ?? "");
    const nextHeader = latest.current.header.length > 0 ? pad(latest.current.header) : [];
    const nextRows = latest.current.rows.map(pad);
    const needRows = Math.min(MAX_ROWS, Math.max(nextRows.length, r0 + grid.length));
    while (nextRows.length < needRows) nextRows.push(Array.from({ length: width }, () => ""));
    grid.forEach((line, i) => {
      const target = r0 + i < 0 ? nextHeader : nextRows[r0 + i];
      if (!target) return; // past the row cap — dropped, as sanitizeSlides would
      line.forEach((cell, j) => { if (c0 + j < width) target[c0 + j] = capCell(cell); });
    });
    commit({ header: nextHeader, rows: nextRows });
    return true;
  };

  // Accessible names mirror what a sighted user reads off the grid: the row
  // label (column 0) plus the column header, e.g. "Revenue, Q3". Falls back to
  // coordinates when the table has neither to borrow from.
  const cellLabel = (r: number, c: number) => {
    if (r < 0) return `${ar ? "عنوان العمود" : "Column header"} ${c + 1}`;
    const parts = [c > 0 ? (rows[r]?.[0] || "").trim() : "", (header[c] || "").trim()].filter(Boolean);
    return parts.length ? parts.join(", ") : `${ar ? "صف" : "Row"} ${r + 1}, ${ar ? "عمود" : "column"} ${c + 1}`;
  };

  return (
    <div className="dk-table-wrap" dir={dir} ref={wrapRef} style={style} data-density={density} data-overflow={overflow}>
      {/* Real column count on the element, because CSS still cannot count them.
          It no longer carries the type step-down: densityProps folds tableCols
          into listDensity's per-column char budget (46 / cols) and .dk-table
          spends the resulting --dk-fs, so a wide grid now steps down
          CONTINUOUSLY rather than at a `[data-cols="8"]` threshold — no such
          selector exists, and none is needed. Kept because --dk-fs blends the
          count with cell length and cannot be read back: this is the only place
          the raw count is exposed, so devtools says WHY a grid typeset small,
          and a rule that needs the count alone still has a hook. Read by no
          selector today. */}
      <table className="dk-table" data-cols={cols}>
        {!!caption && <caption style={SR_ONLY}>{caption}</caption>}
        {header.length > 0 && (
          <thead>
            <tr>
              {/* No inline bidi style: `.dk-table th, .dk-table td` in
                  presentation.css carries `unicode-bidi: plaintext` for the cell
                  itself, and `.dk-tcell` restates it for the editable wrapper —
                  that cell is its own bidi paragraph, which is why a mixed-script
                  cell used to resolve its direction one way in the editor and
                  another in thumbnails/present, where the text is a bare child of
                  the cell.
                  Numeric columns are unaffected — they align physically right. */}
              {Array.from({ length: cols }, (_, c) => (
                <th key={c} scope="col" data-num={numericCol[c] ? "true" : undefined}>{editable ? <TCell value={header[c] || ""} r={-1} c={c} label={cellLabel(-1, c)} onNav={nav} onCommit={(v) => setHeaderCell(c, v)} onPasteGrid={pasteGrid} /> : (header[c] || "")}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {/* Column 0 is the row-label anchor, so it announces as the row's
                  header. Kept a <td role="rowheader"> rather than a real <th>:
                  the .dk-table th rules (uppercase, small caps-y tracking, heavy
                  underline) are the column-header look and would repaint every
                  row label. */}
              {Array.from({ length: cols }, (_, c) => (
                <td key={c} role={c === 0 ? "rowheader" : undefined} data-num={numericCol[c] ? "true" : undefined} data-rowlabel={c === 0 ? "true" : undefined}>{editable ? <TCell value={row[c] || ""} r={r} c={c} label={cellLabel(r, c)} onNav={nav} onCommit={(v) => setBodyCell(r, c, v)} onPasteGrid={pasteGrid} /> : (row[c] || "")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {editable && (
        <div className="dk-table-ctrl" contentEditable={false}>
          {/* Commit the focused cell (blur → onCommit) BEFORE the structural op
              reads latest.current, so an in-progress cell edit isn't lost.
              The upper bounds are the server's (MAX_ROWS/MAX_COLS): disabled
              here beats letting the user fill cells sanitizeSlides then drops. */}
          <button type="button" onClick={() => { (document.activeElement as HTMLElement)?.blur?.(); addRow(); }} disabled={rows.length >= MAX_ROWS}>+ {ar ? "صف" : "Row"}</button>
          <button type="button" onClick={() => { (document.activeElement as HTMLElement)?.blur?.(); addCol(); }} disabled={cols >= MAX_COLS}>+ {ar ? "عمود" : "Col"}</button>
          <button type="button" onClick={() => { (document.activeElement as HTMLElement)?.blur?.(); delRow(); }} disabled={rows.length <= 1}>− {ar ? "صف" : "Row"}</button>
          <button type="button" onClick={() => { (document.activeElement as HTMLElement)?.blur?.(); delCol(); }} disabled={cols <= 1}>− {ar ? "عمود" : "Col"}</button>
        </div>
      )}
    </div>
  );
}

// Memoized so the table grid isn't rebuilt on unrelated parent re-renders. In the
// read-only paths onChange is undefined (stable) — though a caller that builds
// the density `style` inline hands over a fresh object each render, which no-ops
// memo there too; in the editor the onChange closure changes per render, so memo
// no-ops anyway — no regression either way.
export const DeckTable = memo(DeckTableImpl);
