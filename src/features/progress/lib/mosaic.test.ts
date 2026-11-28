import { describe, expect, it } from 'vitest';
import { BOOKS, TOTAL_CHAPTERS } from '@/lib/canon';
import { bookCells, fitMosaic, flicker, hitTest, layoutMosaic, lightDelay, MOSAIC_SIZES, type MosaicOptions } from './mosaic';

const PHONE: MosaicOptions = { width: 323, cell: 7, gap: 2, groupGap: 8, labelHeight: 24, testamentGap: 14 };
const DESK: MosaicOptions = { width: 880, cell: 10, gap: 3, groupGap: 10, labelHeight: 0, testamentGap: 28 };

describe('layoutMosaic', () => {
  for (const [name, opts] of [
    ['phone', PHONE],
    ['desktop', DESK],
    ['tiny', { ...PHONE, width: 120 }],
  ] as const) {
    describe(name, () => {
      const layout = layoutMosaic(BOOKS, opts);

      it('places every chapter exactly once, in canonical order', () => {
        expect(layout.cells).toHaveLength(TOTAL_CHAPTERS);
        layout.cells.forEach((c, i) => expect(c.ord).toBe(i));
        const seen = new Set(layout.cells.map((c) => `${c.row}:${c.col}`));
        expect(seen.size).toBe(TOTAL_CHAPTERS);
        BOOKS.forEach((b, i) => {
          const { from, to } = bookCells(layout, i);
          expect(to - from + 1).toBe(b.chapterCount);
          expect(layout.cells[from]).toMatchObject({ book: i, chapter: 1 });
          expect(layout.cells[to]).toMatchObject({ book: i, chapter: b.chapterCount });
        });
      });

      it('reads left to right, top to bottom', () => {
        for (let i = 1; i < layout.cells.length; i++) {
          const a = layout.cells[i - 1];
          const b = layout.cells[i];
          expect(b.row > a.row || (b.row === a.row && b.col > a.col)).toBe(true);
          expect(b.y).toBeGreaterThanOrEqual(a.y);
        }
      });

      it('keeps every cell inside the width and height', () => {
        expect(layout.width).toBeLessThanOrEqual(opts.width);
        for (const c of layout.cells) {
          expect(c.col).toBeLessThan(layout.cols);
          expect(c.x).toBe(c.col * layout.pitch);
          expect(c.x + layout.cell).toBeLessThanOrEqual(layout.width + 1e-9);
          expect(c.y).toBe(layout.rowY[c.row]);
          expect(c.y + layout.cell).toBeLessThanOrEqual(layout.height + 1e-9);
        }
      });

      it('separates books with a gap but never starts a row with one', () => {
        for (let b = 1; b < BOOKS.length; b++) {
          const first = layout.cells[layout.bookStart[b]];
          const last = layout.cells[layout.bookStart[b] - 1];
          if (first.row === last.row) expect(first.col - last.col).toBe(2);
          else expect(first.col).toBe(0);
        }
        // the first cell of every row sits in column 0
        const firstInRow = new Map<number, number>();
        for (const c of layout.cells) if (!firstInRow.has(c.row)) firstInRow.set(c.row, c.col);
        expect([...firstInRow.values()].every((col) => col === 0)).toBe(true);
        expect(firstInRow.size).toBe(layout.rows);
      });

      it('gives each group its own band and sets the testaments apart', () => {
        expect(layout.bands.map((b) => b.group)).toEqual([
          'law',
          'history',
          'wisdom',
          'major-prophets',
          'minor-prophets',
          'gospels',
          'acts',
          'paul',
          'general-letters',
          'revelation',
        ]);
        expect(layout.bands.reduce((a, b) => a + b.rows, 0)).toBe(layout.rows);
        expect(layout.testaments.map((t) => t.id)).toEqual(['OT', 'NT']);
        for (let i = 1; i < layout.bands.length; i++) {
          const prev = layout.bands[i - 1];
          const band = layout.bands[i];
          const space = band.y - (prev.y + prev.height);
          const expected = prev.testament === band.testament ? opts.groupGap : opts.testamentGap + opts.labelHeight;
          expect(space).toBeCloseTo(expected);
          expect(layout.cells[layout.bookStart[band.firstBook]]).toMatchObject({ col: 0, row: band.firstRow, y: band.y });
        }
        const [ot, nt] = layout.testaments;
        expect(ot.y).toBe(0);
        expect(ot.top).toBe(opts.labelHeight);
        expect(nt.y - ot.bottom).toBeCloseTo(opts.testamentGap);
        expect(nt.bottom).toBeCloseTo(layout.height);
        const last = layout.bands[layout.bands.length - 1];
        expect(last.y + last.height).toBeCloseTo(layout.height);
      });

      it('indexes cells by position', () => {
        expect(layout.grid).toHaveLength(layout.rows * layout.cols);
        let filled = 0;
        layout.grid.forEach((v) => {
          if (v >= 0) filled++;
        });
        expect(filled).toBe(TOTAL_CHAPTERS);
        layout.cells.forEach((c, i) => expect(layout.grid[c.row * layout.cols + c.col]).toBe(i));
      });
    });
  }

  it('fits the phone field in a comfortable height', () => {
    const layout = layoutMosaic(BOOKS, PHONE);
    expect(layout.cols).toBe(36);
    expect(layout.height).toBeLessThan(520);
  });

  it('copes with no books and with a single column', () => {
    const none = layoutMosaic([], PHONE);
    expect(none).toMatchObject({ rows: 0, height: 0 });
    expect(none.cells).toEqual([]);
    expect(hitTest(none, 5, 5)).toBe(-1);
    const narrow = layoutMosaic(BOOKS.slice(0, 2), { ...PHONE, width: 4 });
    expect(narrow.cols).toBe(1);
    expect(narrow.cells).toHaveLength(BOOKS[0].chapterCount + BOOKS[1].chapterCount);
    expect(narrow.cells.every((c) => c.col === 0)).toBe(true);
  });
});

describe('hitTest', () => {
  const layout = layoutMosaic(BOOKS, PHONE);

  it('finds the cell under its centre', () => {
    for (let i = 0; i < layout.cells.length; i += 7) {
      const c = layout.cells[i];
      expect(hitTest(layout, c.x + layout.cell / 2, c.y + layout.cell / 2)).toBe(i);
    }
  });

  it('forgives the gaps between cells', () => {
    const c = layout.cells[40];
    const hit = hitTest(layout, c.x + layout.cell + 0.5, c.y + 2);
    expect([40, 41]).toContain(hit);
    // just below a row, in the gap before the next one
    const below = hitTest(layout, c.x + 2, c.y + layout.cell + 0.6);
    expect(below).toBe(40);
  });

  it('snaps to a single-chapter book from just beside it', () => {
    const obadiah = BOOKS.findIndex((b) => b.id === 'OBA');
    const cell = layout.cells[layout.bookStart[obadiah]];
    expect(hitTest(layout, cell.x - 1, cell.y - 1)).toBe(layout.bookStart[obadiah]);
  });

  it('returns -1 far from any light', () => {
    expect(hitTest(layout, -50, 10)).toBe(-1);
    expect(hitTest(layout, 10, layout.height + 60)).toBe(-1);
    expect(hitTest(layout, layout.width + 60, 10)).toBe(-1);
    // the empty tail of the last (short) row
    const last = layout.cells[layout.cells.length - 1];
    if (last.col < layout.cols - 6) {
      expect(hitTest(layout, (last.col + 5) * layout.pitch, last.y + 2, 4)).toBe(-1);
    }
  });

  it('prefers the row the pointer is actually in across a band gap', () => {
    const band = layout.bands[1];
    const firstOfBand = layout.bookStart[band.firstBook];
    const cell = layout.cells[firstOfBand];
    expect(hitTest(layout, cell.x + 3, cell.y + 1)).toBe(firstOfBand);
    // one pixel above the band, inside the gap: still the nearest row
    expect(hitTest(layout, cell.x + 3, cell.y - 1)).toBe(firstOfBand);
  });
});

describe('fitMosaic', () => {
  it('picks the largest lights that fit', () => {
    const base = { groupGap: 8, labelHeight: 24, testamentGap: 14 };
    const phone = fitMosaic(BOOKS, { ...base, width: 323, maxHeight: 520 });
    expect(phone.height).toBeLessThanOrEqual(520);
    expect(phone.cell).toBeGreaterThanOrEqual(7);
    const index = MOSAIC_SIZES.findIndex((s) => s.cell === phone.cell && s.gap === phone.gap);
    if (index > 0) {
      const bigger = layoutMosaic(BOOKS, { ...base, width: 323, ...MOSAIC_SIZES[index - 1] });
      expect(bigger.height).toBeGreaterThan(520);
    }
    const desk = fitMosaic(BOOKS, { ...base, width: 900, maxHeight: 460 });
    expect(desk.cell).toBeGreaterThanOrEqual(9);
    expect(desk.height).toBeLessThanOrEqual(460);
  });

  it('falls back to the smallest size when nothing fits', () => {
    const tiny = fitMosaic(BOOKS, { width: 200, maxHeight: 50, groupGap: 8, labelHeight: 24, testamentGap: 14 });
    expect(tiny.cell).toBe(MOSAIC_SIZES[MOSAIC_SIZES.length - 1].cell);
    expect(tiny.cells).toHaveLength(TOTAL_CHAPTERS);
  });
});

describe('lightDelay / flicker', () => {
  it('stays in 0..1 and travels through the canon', () => {
    const delays = Array.from({ length: TOTAL_CHAPTERS }, (_, i) => lightDelay(i, TOTAL_CHAPTERS));
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...delays)).toBeLessThanOrEqual(1);
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    expect(mean(delays.slice(0, 200))).toBeLessThan(mean(delays.slice(-200)));
    expect(lightDelay(0, 1)).toBe(0);
  });
  it('is deterministic', () => {
    expect(flicker(41)).toBe(flicker(41));
    const values = Array.from({ length: 300 }, (_, i) => flicker(i));
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(new Set(values.map((v) => v.toFixed(3))).size).toBeGreaterThan(200);
  });
});
