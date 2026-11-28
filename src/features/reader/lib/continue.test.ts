import { describe, expect, it } from 'vitest';
import { continuePoint, firstUnread } from './continue';

const ev = (key: string, at: string) => ({ key, at, day: at.slice(0, 10) });

describe('continuePoint', () => {
  it('is undefined with no history', () => {
    expect(continuePoint([])).toBeUndefined();
  });

  it('continues after the most recent chapter, whatever the log order', () => {
    const point = continuePoint([
      ev('ROM.8', '2026-11-27T07:00:00.000Z'),
      ev('PSA.27', '2026-11-20T07:00:00.000Z'),
      ev('GEN.1', '2026-11-25T07:00:00.000Z'),
    ])!;
    expect(point.last.book.id).toBe('ROM');
    expect(point.last.chapter).toBe(8);
    expect(point.next.book.id).toBe('ROM');
    expect(point.next.chapter).toBe(9);
    expect(point.day).toBe('2026-11-27');
  });

  it('crosses into the next book', () => {
    const point = continuePoint([ev('MAL.4', '2026-11-27T07:00:00.000Z')])!;
    expect(point.next.book.id).toBe('MAT');
    expect(point.next.chapter).toBe(1);
  });

  it('stops after Revelation 22', () => {
    expect(continuePoint([ev('REV.22', '2026-11-27T07:00:00.000Z')])).toBeUndefined();
  });

  it('ignores log entries with unknown chapters', () => {
    const point = continuePoint([ev('JHN.3', '2026-11-01T07:00:00.000Z'), ev('XXX.9', '2026-11-27T07:00:00.000Z')])!;
    expect(point.last.book.id).toBe('JHN');
    expect(point.next.chapter).toBe(4);
  });

  it('prefers the later of two events with the same timestamp', () => {
    const at = '2026-11-27T07:00:00.000Z';
    expect(continuePoint([ev('JHN.3', at), ev('JHN.4', at)])!.next.chapter).toBe(5);
  });
});

describe('firstUnread', () => {
  it('finds the first gap', () => {
    expect(firstUnread([true, true, false, true])).toBe(3);
    expect(firstUnread([false])).toBe(1);
  });
  it('is undefined for a finished book', () => {
    expect(firstUnread([true, true])).toBeUndefined();
    expect(firstUnread([])).toBeUndefined();
  });
});
