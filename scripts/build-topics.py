#!/usr/bin/env python3
"""Build public/data/topics.json from the OpenBible.info Topical Bible.

Source:  OpenBible.info topical data ("topic-scores.txt"),
         https://a.openbible.info/data/topic-scores.zip  (see https://www.openbible.info/topics/)
Licence: Creative Commons Attribution (CC-BY), OpenBible.info.

Usage:   python3 scripts/build-topics.py [path/to/topic-scores.txt]
         (without a path the zip is downloaded from the origin URL into a temp dir)

Output (compact JSON):
  { version: 1, source, license, url, names: string[], refs: number[][] }
  refs[i] is a flat list of triples [startOrd, endOrd, score, ...] sorted by score desc, then startOrd.
  Ordinals are global verse ordinals 0..31101 in BSB versification, computed from
  src/data/verse-counts.json exactly like src/lib/canon.ts (verseOrd).
"""
import io
import json
import os
import re
import sys
import tempfile
import urllib.request
import zipfile
from collections import Counter, defaultdict

ORIGIN = "https://a.openbible.info/data/topic-scores.zip"
MAX_SPAN = 40  # a passage covers at most this many verses
MIN_PASSAGES = 2

OSIS_BOOKS = [
    "Gen", "Exod", "Lev", "Num", "Deut", "Josh", "Judg", "Ruth", "1Sam", "2Sam", "1Kgs", "2Kgs",
    "1Chr", "2Chr", "Ezra", "Neh", "Esth", "Job", "Ps", "Prov", "Eccl", "Song", "Isa", "Jer",
    "Lam", "Ezek", "Dan", "Hos", "Joel", "Amos", "Obad", "Jonah", "Mic", "Nah", "Hab", "Zeph",
    "Hag", "Zech", "Mal", "Matt", "Mark", "Luke", "John", "Acts", "Rom", "1Cor", "2Cor", "Gal",
    "Eph", "Phil", "Col", "1Thess", "2Thess", "1Tim", "2Tim", "Titus", "Phlm", "Heb", "Jas",
    "1Pet", "2Pet", "1John", "2John", "3John", "Jude", "Rev",
]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Canon:
    """Verse ordinals in BSB versification (mirror of src/lib/canon.ts)."""

    def __init__(self):
        with open(os.path.join(ROOT, "src", "data", "verse-counts.json"), encoding="utf-8") as f:
            self.counts = json.load(f)
        assert len(self.counts) == 66
        self.book_idx = {b: i for i, b in enumerate(OSIS_BOOKS)}
        self.chap_first = []  # chap_first[b][c-1] = ord of verse 1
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
        """Ordinal or None when outside BSB versification."""
        if c < 1 or c > len(self.counts[b]) or v < 1 or v > self.counts[b][c - 1]:
            return None
        return self.chap_first[b][c - 1] + v - 1

    def last_ord_of_book(self, b):
        return self.chap_first[b][-1] + self.counts[b][-1] - 1

    def clamp_end(self, b, c, v):
        """Latest valid ordinal at or before (b, c, v) within book b."""
        nch = len(self.counts[b])
        if c > nch:
            return self.last_ord_of_book(b)
        if c < 1:
            return None
        return self.chap_first[b][c - 1] + min(max(v, 1), self.counts[b][c - 1]) - 1


POINT = re.compile(r"^([1-3]?[A-Za-z]+)\.(\d+)(?:\.(\d+))?$")


def parse_point(s, canon):
    m = POINT.match(s.strip())
    if not m or m.group(1) not in canon.book_idx:
        return None
    b = canon.book_idx[m.group(1)]
    c = int(m.group(2))
    v = int(m.group(3)) if m.group(3) else None
    return b, c, v


def parse_range(ref, canon, stats):
    """OSIS ref or range -> (startOrd, endOrd) or None. Counts clamps/drops in stats."""
    parts = ref.strip().split("-")
    if len(parts) > 2:
        stats["bad_syntax"] += 1
        return None
    a = parse_point(parts[0], canon)
    if not a:
        stats["bad_syntax"] += 1
        return None
    b, c, v = a
    start = canon.ord(b, c, v if v is not None else 1)
    if start is None:
        stats["start_outside_bsb"] += 1
        return None
    if len(parts) == 1:
        end = start if v is not None else canon.clamp_end(b, c, 10**6)
        return start, end
    z = parse_point(parts[1], canon)
    if not z:
        stats["bad_syntax"] += 1
        return None
    eb, ec, ev = z
    if eb != b:
        stats["cross_book_clamped"] += 1
        end = canon.last_ord_of_book(b) if eb > b else start
    else:
        end = canon.ord(eb, ec, ev if ev is not None else 10**6)
        if end is None:
            end = canon.clamp_end(eb, ec, ev if ev is not None else 10**6)
            stats["end_clamped_to_bsb"] += 1
    if end is None or end < start:
        stats["reversed_or_invalid_end"] += 1
        end = start
    return start, end


def normalize(name):
    s = name.lower().replace("-", " ").replace("_", " ")
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^[^\w]+|[^\w]+$", "", s)
    return s


def clean(name):
    return re.sub(r"\s+", " ", name).strip()


def read_input(argv):
    if len(argv) > 1:
        with open(argv[1], encoding="utf-8-sig") as f:
            return f.read()
    with tempfile.TemporaryDirectory() as tmp:
        zpath = os.path.join(tmp, "topic-scores.zip")
        print(f"Downloading {ORIGIN} ...", file=sys.stderr)
        urllib.request.urlretrieve(ORIGIN, zpath)
        with zipfile.ZipFile(zpath) as z:
            member = next(n for n in z.namelist() if n.endswith(".txt"))
            return io.TextIOWrapper(z.open(member), encoding="utf-8-sig").read()


def main():
    canon = Canon()
    text = read_input(sys.argv)
    stats = Counter()
    spellings = defaultdict(Counter)  # key -> Counter(clean spelling)
    passages = defaultdict(dict)  # key -> {(start, end): best score}
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if i == 0 and line.startswith("Topic"):
            continue
        if not line.strip():
            continue
        cols = line.split("\t")
        if len(cols) < 3:
            stats["bad_row"] += 1
            continue
        stats["rows"] += 1
        raw, ref, score_s = cols[0], cols[1], cols[2]
        try:
            score = int(score_s.strip())
        except ValueError:
            stats["bad_score"] += 1
            continue
        if score <= 0:
            stats["non_positive_score"] += 1
            continue
        key = normalize(raw)
        if not key:
            stats["empty_name"] += 1
            continue
        rng = parse_range(ref, canon, stats)
        if rng is None:
            stats["passage_dropped"] += 1
            continue
        start, end = rng
        if end - start + 1 > MAX_SPAN:
            stats["span_capped"] += 1
            end = start + MAX_SPAN - 1
        spellings[key][clean(raw).lower()] += 1
        cur = passages[key].get((start, end))
        if cur is None or score > cur:
            passages[key][(start, end)] = score

    raw_topics = len({clean(l.split("\t")[0]) for l in lines[1:] if l.strip()})
    merged_keys = len(passages)
    out = []
    dropped_small = 0
    for key, ps in passages.items():
        if len(ps) < MIN_PASSAGES:
            dropped_small += 1
            continue
        # most common spelling; ties -> the one equal to the normalised key, then shortest, then alpha
        sp = spellings[key]
        name = sorted(sp, key=lambda s: (-sp[s], s != key, len(s), s))[0]
        items = sorted(ps.items(), key=lambda kv: (-kv[1], kv[0][0], kv[0][1]))
        flat = []
        for (s, e), sc in items:
            flat += [s, e, sc]
        out.append((name, flat))
    out.sort(key=lambda t: t[0])
    names = [n for n, _ in out]
    assert len(set(names)) == len(names)
    data = {
        "version": 1,
        "source": "OpenBible.info Topical Bible",
        "license": "CC-BY",
        "url": "https://www.openbible.info/topics/",
        "names": names,
        "refs": [r for _, r in out],
    }
    dst = os.path.join(ROOT, "public", "data", "topics.json")
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    kept_passages = sum(len(r) // 3 for r in data["refs"])
    print(f"rows read:               {stats['rows']}")
    print(f"distinct raw topics:     {raw_topics}")
    print(f"topics after merging:    {merged_keys}")
    print(f"topics kept:             {len(names)}")
    print(f"topics dropped (<{MIN_PASSAGES} p.): {dropped_small}")
    print(f"passages kept:           {kept_passages}")
    for k in ("non_positive_score", "empty_name", "bad_score", "bad_row", "bad_syntax",
              "start_outside_bsb", "end_clamped_to_bsb", "cross_book_clamped",
              "reversed_or_invalid_end", "passage_dropped", "span_capped"):
        print(f"{k + ':':25}{stats[k]}")
    print(f"wrote {dst} ({os.path.getsize(dst)} bytes)")


if __name__ == "__main__":
    main()
