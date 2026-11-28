/**
 * Layout maths for the mosaic — all 1,189 chapters as small lights, one per chapter.
 *
 * The chapters flow like words in a paragraph: each book is a run of cells, books are separated
 * by one empty cell, each group of books (Law, History …) starts a new "paragraph" (a band), and
 * the two testaments are set apart with room for a label. Every cell is the same size so the
 * picture stays legible; nothing here touches the DOM, so the whole thing is unit-tested.
 */

export interface MosaicBook {
  /** Chapters in the book */
  chapterCount: number;
  /** Books sharing a group flow together in one band */
  group: string;
  testament: string;
}

export interface MosaicOptions {
  /** Width available for cells, in px */
  width: number;
  /** Side of one cell, px */
  cell: number;
  /** Space between cells, px */
  gap: number;
  /** Extra space between two bands of the same testament, px */
  groupGap: number;
  /** Space reserved above each testament for its label, px */
  labelHeight: number;
  /** Extra space between the two testaments (on top of labelHeight), px */
  testamentGap: number;
  /** Empty cells between two books (default 1) */
  bookGap?: number;
}

export interface MosaicCell {
  /** Global chapter ordinal 0..n-1 (canonical order) */
  ord: number;
  /** Index into the `books` array */
  book: number;
  /** 1-based chapter */
  chapter: number;
  col: number;
  row: number;
  /** Top-left corner, px */
  x: number;
  y: number;
}

export interface MosaicBand {
  group: string;
  testament: string;
  /** Top of the band's first row, px */
  y: number;
  height: number;
  firstRow: number;
  rows: number;
  /** Index of the first / last book in the band */
  firstBook: number;
  lastBook: number;
}

export interface MosaicTestament {
  id: string;
  /** Top of the label area, px */
  y: number;
  /** Top of the first row of cells, px */
  top: number;
  /** Bottom of the last row of cells, px */
  bottom: number;
}

export interface MosaicLayout {
  cols: number;
  rows: number;
  cell: number;
  gap: number;
  pitch: number;
  /** Width actually covered by cells, px */
  width: number;
  height: number;
  cells: MosaicCell[];
  bands: MosaicBand[];
  testaments: MosaicTestament[];
  /** Top of each row, px */
  rowY: number[];
  /** Per book: index of its first cell in `cells` */
  bookStart: number[];
  /** rows × cols lookup: cell index, or -1 for an empty position */
  grid: Int16Array;
}

/** Lay every chapter out. Deterministic for a given book list and options. */
export function layoutMosaic(books: readonly MosaicBook[], opts: MosaicOptions): MosaicLayout {
  const cell = Math.max(1, opts.cell);
  const gap = Math.max(0, opts.gap);
  const pitch = cell + gap;
  const bookGap = Math.max(0, Math.floor(opts.bookGap ?? 1));
  const cols = Math.max(1, Math.floor((opts.width + gap) / pitch));

  const cells: MosaicCell[] = [];
  const bands: MosaicBand[] = [];
  const testaments: MosaicTestament[] = [];
  const rowY: number[] = [];
  const bookStart: number[] = [];

  let row = -1;
  let col = 0;
  let y = 0;
  let ord = 0;
  let band: MosaicBand | undefined;
  let testament: MosaicTestament | undefined;

  const closeBand = () => {
    if (!band) return;
    band.rows = row - band.firstRow + 1;
    band.height = band.rows * pitch - gap;
    y = band.y + band.height;
    if (testament) testament.bottom = y;
  };
  const newRow = () => {
    row++;
    col = 0;
    rowY[row] = band ? band.y + (row - band.firstRow) * pitch : y;
  };

  books.forEach((book, b) => {
    const prev = books[b - 1];
    const startsTestament = !prev || prev.testament !== book.testament;
    const startsBand = startsTestament || prev.group !== book.group;

    if (startsBand) {
      closeBand();
      if (startsTestament) {
        if (testament) y += opts.testamentGap;
        testament = { id: book.testament, y, top: y + opts.labelHeight, bottom: y + opts.labelHeight };
        testaments.push(testament);
        y += opts.labelHeight;
      } else {
        y += opts.groupGap;
      }
      band = { group: book.group, testament: book.testament, y, height: 0, firstRow: row + 1, rows: 0, firstBook: b, lastBook: b };
      bands.push(band);
      newRow();
    } else if (col > 0) {
      // the breath between two books — never carried onto the start of a new row
      col += bookGap;
      if (col >= cols) newRow();
    }
    if (band) band.lastBook = b;

    bookStart[b] = cells.length;
    for (let chapter = 1; chapter <= book.chapterCount; chapter++) {
      if (col >= cols) newRow();
      cells.push({ ord, book: b, chapter, col, row, x: col * pitch, y: rowY[row] });
      ord++;
      col++;
    }
  });
  closeBand();

  const rows = row + 1;
  const grid = new Int16Array(Math.max(0, rows * cols)).fill(-1);
  cells.forEach((c, i) => {
    grid[c.row * cols + c.col] = i;
  });

  return {
    cols,
    rows,
    cell,
    gap,
    pitch,
    width: cols * pitch - gap,
    height: y,
    cells,
    bands,
    testaments,
    rowY,
    bookStart,
    grid,
  };
}

/**
 * The cell under a point, forgiving of the gaps between cells: the nearest cell within `slop`
 * px wins (tiny single-chapter books stay easy to hit). Returns -1 when nothing is close.
 */
export function hitTest(layout: MosaicLayout, x: number, y: number, slop = layout.pitch): number {
  const { cols, rows, pitch, cell, grid, rowY } = layout;
  if (!rows || x < -slop || x > layout.width + slop || y < -slop || y > layout.height + slop) return -1;

  // nearest row by vertical centre (rows are not evenly spaced because of the band gaps)
  let lo = 0;
  let hi = rows - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rowY[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  const candidates = [lo - 1, lo, lo + 1].filter((r) => r >= 0 && r < rows);
  const centreCol = Math.max(0, Math.min(cols - 1, Math.floor(x / pitch)));

  let best = -1;
  let bestDist = Infinity;
  for (const r of candidates) {
    for (let c = Math.max(0, centreCol - 2); c <= Math.min(cols - 1, centreCol + 2); c++) {
      const index = grid[r * cols + c];
      if (index < 0) continue;
      const cx = c * pitch;
      const cy = rowY[r];
      // distance from the point to the cell's rectangle (0 when inside)
      const dx = Math.max(cx - x, 0, x - (cx + cell));
      const dy = Math.max(cy - y, 0, y - (cy + cell));
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        best = index;
      }
    }
  }
  return bestDist <= slop ? best : -1;
}

/** The inclusive index range of a book's cells. */
export function bookCells(layout: MosaicLayout, book: number): { from: number; to: number } {
  const from = layout.bookStart[book] ?? 0;
  const next = layout.bookStart[book + 1];
  return { from, to: (next ?? layout.cells.length) - 1 };
}

/** Cell and gap sizes offered, largest first. Whole pixels keep every light crisp. */
export const MOSAIC_SIZES: ReadonlyArray<{ cell: number; gap: number }> = [
  { cell: 11, gap: 3 },
  { cell: 10, gap: 3 },
  { cell: 9, gap: 3 },
  { cell: 8, gap: 3 },
  { cell: 8, gap: 2 },
  { cell: 7, gap: 2 },
  { cell: 6, gap: 2 },
  { cell: 5, gap: 2 },
];

export interface FitOptions extends Omit<MosaicOptions, 'cell' | 'gap'> {
  /** The tallest the mosaic may be, px */
  maxHeight: number;
}

/** The largest lights that still fit the whole Bible inside `maxHeight` at this width. */
export function fitMosaic(books: readonly MosaicBook[], opts: FitOptions): MosaicLayout {
  let layout: MosaicLayout | undefined;
  for (const size of MOSAIC_SIZES) {
    layout = layoutMosaic(books, { ...opts, ...size });
    if (layout.height <= opts.maxHeight) return layout;
  }
  return layout ?? layoutMosaic(books, { ...opts, cell: 5, gap: 2 });
}

/**
 * How long (0..1 of the whole entrance) each light waits before it is lit: a wave that travels
 * through the canon with a little per-cell scatter, so the field fills like candles catching.
 */
export function lightDelay(ord: number, total: number, scatter = 0.18): number {
  if (total <= 1) return 0;
  const base = ord / (total - 1);
  // cheap deterministic hash → 0..1
  const h = Math.sin((ord + 1) * 12.9898) * 43758.5453;
  const noise = h - Math.floor(h);
  return Math.max(0, Math.min(1, base * (1 - scatter) + noise * scatter));
}

/** A stable 0..1 value per chapter, used to vary the warmth of each light a little. */
export function flicker(ord: number): number {
  const h = Math.sin((ord + 1) * 78.233) * 12543.137;
  return h - Math.floor(h);
}
