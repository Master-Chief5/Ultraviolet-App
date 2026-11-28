#!/usr/bin/env python3
"""Build public/data/bible/kjv.json and public/data/bible/web.json in the exact shape and
versification of public/data/bible/bsb.json (src/data/verse-counts.json).

Sources (both public domain, both from eBible.org "verse per line" archives):

  KJV  https://ebible.org/Scriptures/eng-kjv2006_vpl.zip
       King James Version (1769 Oxford text as edited by eBible.org, 2006).
       eng-kjv2006_about.htm: "Public Domain" (outside the UK, where the Crown's letters
       patent only govern printing/import).
  WEB  https://ebible.org/Scriptures/engwebp_vpl.zip
       World English Bible, Protestant 66-book edition.
       engwebp_about.htm: "The World English Bible is in the Public Domain."

Each archive contains <id>_vpl.txt with lines "GEN 1:1 text" using eBible's book codes
(SOL, EZE, JOE, NAM, MAT, MAR, JOH, ...) in canonical order. Both use the KJV
versification, which is the versification of the BSB file too.

Cleaning:
  KJV  [translator-supplied words] keep the words, drop the brackets; pilcrows (¶) removed.
  both no-break spaces -> spaces, whitespace collapsed and trimmed. Quotes are already
       typographic in both sources (no straight quotes); they are kept as-is.
  Psalm superscriptions are already at the start of verse 1 in both sources (same as BSB).

Versification adjustments (all listed in the printed summary):
  WEB  Romans 14:24-26 hold the doxology that the BSB/KJV print as Romans 16:25-27 (WEB
       leaves 16:25 empty and has no 16:26-27). The three verses are moved to 16:25-27.
  Generic fallbacks (not triggered by the current sources, kept for robustness): verses
  beyond the BSB count of a chapter are appended to that chapter's last BSB verse, and
  missing verses become "".

Usage: python3 scripts/build-translations.py [cache_dir]
   cache_dir defaults to a temp directory; downloaded zips there are reused if present.
"""
import hashlib
import io
import json
import os
import re
import sys
import tempfile
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# eBible.org VPL book codes in canonical (Protestant) order -> book index 0..65
CODES = (
    "GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SOL "
    "ISA JER LAM EZE DAN HOS JOE AMO OBA JON MIC NAH HAB ZEP HAG ZEC MAL "
    "MAT MAR LUK JOH ACT ROM 1CO 2CO GAL EPH PHI COL 1TH 2TH 1TI 2TI TIT PHM HEB JAM "
    "1PE 2PE 1JO 2JO 3JO JUD REV"
).split()
# Also accept the USFM spellings in case eBible ever switches.
ALIASES = {"SNG": "SOL", "EZK": "EZE", "JOL": "JOE", "NAM": "NAH", "MRK": "MAR", "JHN": "JOH",
           "PHP": "PHI", "JAS": "JAM", "1JN": "1JO", "2JN": "2JO", "3JN": "3JO"}
INDEX = {c: i for i, c in enumerate(CODES)}
ROM = INDEX["ROM"]

SOURCES = {
    "kjv": {
        "url": "https://ebible.org/Scriptures/eng-kjv2006_vpl.zip",
        "member": "eng-kjv2006_vpl.txt",
        "abbr": "KJV",
        "name": "King James Version",
    },
    "web": {
        "url": "https://ebible.org/Scriptures/engwebp_vpl.zip",
        "member": "engwebp_vpl.txt",
        "abbr": "WEB",
        "name": "World English Bible",
    },
}

LINE = re.compile(r"^(\S+) (\d+):(\d+)(?: (.*))?$")


def fetch(url: str, cache: str) -> bytes:
    path = os.path.join(cache, os.path.basename(url))
    if not os.path.exists(path):
        print(f"downloading {url}")
        req = urllib.request.Request(url, headers={"User-Agent": "bible-data-builder"})
        with urllib.request.urlopen(req, timeout=120) as r, open(path + ".part", "wb") as f:
            f.write(r.read())
        os.replace(path + ".part", path)
    with open(path, "rb") as f:
        data = f.read()
    print(f"  {os.path.basename(path)} sha256 {hashlib.sha256(data).hexdigest()}")
    return data


def clean(text: str, tid: str) -> str:
    t = text.replace(" ", " ").replace("¶", " ")
    if tid == "kjv":
        t = t.replace("[", "").replace("]", "")
    t = re.sub(r"\s+", " ", t).strip()
    # tidy spaces that bracket removal / pilcrows could leave before punctuation
    t = re.sub(r" +([,.;:!?])", r"\1", t)
    return t


def parse(raw: str, tid: str) -> dict:
    """-> {(bookIndex, chapter): {verse: text}}"""
    out: dict = {}
    for line in raw.splitlines():
        line = line.lstrip("﻿").rstrip()
        if not line:
            continue
        m = LINE.match(line)
        if not m:
            raise ValueError(f"{tid}: unparsable line {line[:80]!r}")
        code = ALIASES.get(m.group(1), m.group(1))
        if code not in INDEX:
            raise ValueError(f"{tid}: unknown book {code}")
        key = (INDEX[code], int(m.group(2)))
        out.setdefault(key, {})[int(m.group(3))] = clean(m.group(4) or "", tid)
    return out


def adjust(tid: str, src: dict, notes: list) -> None:
    """Known versification differences, fixed in the source map before shaping."""
    if tid == "web":
        r14 = src.get((ROM, 14), {})
        r16 = src.setdefault((ROM, 16), {})
        if len(r14) == 26 and not r16.get(25) and 26 not in r16:
            for i, v in enumerate((24, 25, 26)):
                r16[25 + i] = r14.pop(v)
            notes.append("Romans 14:24-26 (doxology) moved to Romans 16:25-27")


def shape(tid: str, src: dict, counts: list, notes: list) -> list:
    books = []
    for bi, chapters in enumerate(counts):
        book = []
        extra_ch = sorted(c for (b, c) in src if b == bi and c > len(chapters))
        if extra_ch:
            raise ValueError(f"{tid}: {CODES[bi]} has chapters beyond BSB: {extra_ch}")
        for ci, n in enumerate(chapters):
            vs = src.get((bi, ci + 1), {})
            ch = [vs.get(v, "") for v in range(1, n + 1)]
            overflow = sorted(v for v in vs if v > n)
            if overflow:
                tail = " ".join(vs[v] for v in overflow if vs[v])
                if tail:
                    ch[-1] = (ch[-1] + " " + tail).strip()
                notes.append(f"{CODES[bi]} {ci + 1}:{overflow[0]}-{overflow[-1]} appended to verse {n}")
            missing = [v for v in range(1, n + 1) if v not in vs]
            if missing:
                notes.append(f"{CODES[bi]} {ci + 1}: verses {missing} absent in source -> \"\"")
            book.append(ch)
        books.append(book)
    return books


def main() -> None:
    cache = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), "bible-translation-cache")
    os.makedirs(cache, exist_ok=True)
    with open(os.path.join(ROOT, "src/data/verse-counts.json")) as f:
        counts = json.load(f)
    expected = sum(sum(b) for b in counts)
    for tid, meta in SOURCES.items():
        print(f"[{tid}]")
        with zipfile.ZipFile(io.BytesIO(fetch(meta["url"], cache))) as z:
            raw = z.read(meta["member"]).decode("utf-8-sig")
        src = parse(raw, tid)
        notes: list = []
        adjust(tid, src, notes)
        books = shape(tid, src, counts, notes)
        flat = [v for b in books for c in b for v in c]
        assert len(flat) == expected
        bad = [v for v in flat if re.search(r"[\[\]{}<>\\¶]|  ", v)]
        assert not bad, bad[:3]
        empties = [
            f"{CODES[bi]} {ci + 1}:{vi + 1}"
            for bi, b in enumerate(books) for ci, c in enumerate(b) for vi, v in enumerate(c) if not v
        ]
        out = os.path.join(ROOT, "public/data/bible", f"{tid}.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"id": tid, "abbr": meta["abbr"], "name": meta["name"], "books": books},
                      f, ensure_ascii=False, separators=(",", ":"))
        print(f"  verses {len(flat)}  non-empty {len(flat) - len(empties)}  empty {len(empties)}: {', '.join(empties)}")
        print(f"  adjustments: {'; '.join(n for n in notes if 'absent' not in n) or 'none'}")
        print(f"  wrote {os.path.relpath(out, ROOT)} ({os.path.getsize(out):,} bytes)")


if __name__ == "__main__":
    main()
