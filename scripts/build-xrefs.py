#!/usr/bin/env python3
"""Build public/data/xrefs.bin from OpenBible.info cross references.

Source:  OpenBible.info cross references (derived from the Treasury of Scripture Knowledge),
         https://a.openbible.info/data/cross-references.zip
Licence: Creative Commons Attribution (CC-BY), OpenBible.info.

Usage:   python3 scripts/build-xrefs.py [path/to/cross_references.txt]
         (without a path the zip is downloaded from the origin URL into a temp dir)

Binary layout (little-endian):
  bytes 0..3  ASCII "XREF"
  u16 version (1), u16 maxPerVerse K, u32 verseCount N (31102), u32 entryCount M
  u32 offsets[N + 1]   -- entries of verse ord i are entries[offsets[i] .. offsets[i+1])
  M entries of (u16 startOrd, u16 endOrd), inclusive, sorted by votes desc then canonical order.
Ordinals are global verse ordinals in BSB versification (src/data/verse-counts.json,
same maths as src/lib/canon.ts verseOrd).
"""
import io
import json
import os
import re
import struct
import sys
import tempfile
import urllib.request
import zipfile
from collections import Counter

ORIGIN = "https://a.openbible.info/data/cross-references.zip"
K = 12
VERSION = 1

OSIS_BOOKS = [
    "Gen", "Exod", "Lev", "Num", "Deut", "Josh", "Judg", "Ruth", "1Sam", "2Sam", "1Kgs", "2Kgs",
    "1Chr", "2Chr", "Ezra", "Neh", "Esth", "Job", "Ps", "Prov", "Eccl", "Song", "Isa", "Jer",
    "Lam", "Ezek", "Dan", "Hos", "Joel", "Amos", "Obad", "Jonah", "Mic", "Nah", "Hab", "Zeph",
    "Hag", "Zech", "Mal", "Matt", "Mark", "Luke", "John", "Acts", "Rom", "1Cor", "2Cor", "Gal",
    "Eph", "Phil", "Col", "1Thess", "2Thess", "1Tim", "2Tim", "Titus", "Phlm", "Heb", "Jas",
    "1Pet", "2Pet", "1John", "2John", "3John", "Jude", "Rev",
]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POINT = re.compile(r"^([1-3]?[A-Za-z]+)\.(\d+)(?:\.(\d+))?$")


class Canon:
    """Verse ordinals in BSB versification (mirror of src/lib/canon.ts)."""

    def __init__(self):
        with open(os.path.join(ROOT, "src", "data", "verse-counts.json"), encoding="utf-8") as f:
            self.counts = json.load(f)
        assert len(self.counts) == 66
        self.book_idx = {b: i for i, b in enumerate(OSIS_BOOKS)}
        self.chap_first = []
        o = 0
        for chapters in self.counts:
            firsts = []
            for n in chapters:
                firsts.append(o)
                o += n
            self.chap_first.append(firsts)
        self.total = o
        assert self.total == 31102, self.total

    def ord(self, b, c, v):
        if c < 1 or c > len(self.counts[b]) or v < 1 or v > self.counts[b][c - 1]:
            return None
        return self.chap_first[b][c - 1] + v - 1

    def last_ord_of_book(self, b):
        return self.chap_first[b][-1] + self.counts[b][-1] - 1

    def clamp_end(self, b, c, v):
        if c > len(self.counts[b]):
            return self.last_ord_of_book(b)
        if c < 1:
            return None
        return self.chap_first[b][c - 1] + min(max(v, 1), self.counts[b][c - 1]) - 1


def parse_point(s, canon):
    m = POINT.match(s.strip())
    if not m or m.group(1) not in canon.book_idx:
        return None
    return canon.book_idx[m.group(1)], int(m.group(2)), int(m.group(3)) if m.group(3) else None


def parse_range(ref, canon, stats, label):
    parts = ref.strip().split("-")
    if len(parts) > 2:
        stats[label + "_bad_syntax"] += 1
        return None
    a = parse_point(parts[0], canon)
    if not a:
        stats[label + "_bad_syntax"] += 1
        return None
    b, c, v = a
    start = canon.ord(b, c, v if v is not None else 1)
    if start is None:
        stats[label + "_outside_bsb"] += 1
        return None
    if len(parts) == 1:
        return start, (start if v is not None else canon.clamp_end(b, c, 10**6))
    z = parse_point(parts[1], canon)
    if not z:
        stats[label + "_bad_syntax"] += 1
        return None
    eb, ec, ev = z
    if eb != b:
        stats[label + "_cross_book_clamped"] += 1
        end = canon.last_ord_of_book(b) if eb > b else start
    else:
        end = canon.ord(eb, ec, ev if ev is not None else 10**6)
        if end is None:
            end = canon.clamp_end(eb, ec, ev if ev is not None else 10**6)
            stats[label + "_end_clamped_to_bsb"] += 1
    if end is None or end < start:
        stats[label + "_reversed_end"] += 1
        end = start
    return start, end


def read_input(argv):
    if len(argv) > 1:
        with open(argv[1], encoding="utf-8-sig") as f:
            return f.read()
    with tempfile.TemporaryDirectory() as tmp:
        zpath = os.path.join(tmp, "cross-references.zip")
        print(f"Downloading {ORIGIN} ...", file=sys.stderr)
        urllib.request.urlretrieve(ORIGIN, zpath)
        with zipfile.ZipFile(zpath) as z:
            member = next(n for n in z.namelist() if n.endswith(".txt"))
            return io.TextIOWrapper(z.open(member), encoding="utf-8-sig").read()


def main():
    canon = Canon()
    n = canon.total
    text = read_input(sys.argv)
    stats = Counter()
    per = [dict() for _ in range(n)]  # src ord -> {(start, end): votes}
    for i, line in enumerate(text.splitlines()):
        if i == 0 and line.startswith("From"):
            continue
        if not line.strip():
            continue
        cols = line.split("\t")
        if len(cols) < 3:
            stats["bad_row"] += 1
            continue
        stats["rows"] += 1
        try:
            votes = int(cols[2].strip())
        except ValueError:
            stats["bad_votes"] += 1
            continue
        if votes <= 0:
            stats["non_positive_votes"] += 1
            continue
        src = parse_range(cols[0], canon, stats, "from")
        dst = parse_range(cols[1], canon, stats, "to")
        if src is None or dst is None:
            stats["row_dropped_outside_bsb"] += 1
            continue
        s = src[0]  # a "From" range is attributed to its first verse
        if dst[0] == s and dst[1] == s:
            stats["self_reference"] += 1
            continue
        d = per[s]
        if votes > d.get(dst, 0):
            d[dst] = votes

    offsets = [0]
    entries = []
    covered = 0
    truncated = 0
    for s in range(n):
        items = sorted(per[s].items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1]))
        if len(items) > K:
            truncated += 1
        items = items[:K]
        if items:
            covered += 1
        for (a, b), _ in items:
            entries.append((a, b))
        offsets.append(len(entries))
    m = len(entries)
    buf = bytearray()
    buf += b"XREF"
    buf += struct.pack("<HHII", VERSION, K, n, m)
    buf += struct.pack(f"<{n + 1}I", *offsets)
    flat = [x for e in entries for x in e]
    assert all(0 <= x < 65536 for x in flat)
    buf += struct.pack(f"<{2 * m}H", *flat)
    dst = os.path.join(ROOT, "public", "data", "xrefs.bin")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as f:
        f.write(buf)
    print(f"rows read:              {stats['rows']}")
    for k in sorted(stats):
        if k != "rows":
            print(f"{k + ':':40}{stats[k]}")
    print(f"verses with >=1 ref:    {covered} / {n} ({100 * covered / n:.1f}%)")
    print(f"verses truncated to K:  {truncated}")
    print(f"entries:                {m}")
    print(f"wrote {dst} ({len(buf)} bytes)")


if __name__ == "__main__":
    main()
