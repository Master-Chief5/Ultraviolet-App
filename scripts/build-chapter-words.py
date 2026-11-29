#!/usr/bin/env python3
"""Count the words in each chapter of the Berean Standard Bible
(public/data/bible/bsb.json) into src/data/chapter-words.json — same shape as
src/data/verse-counts.json, counted exactly like chapterWordCount in src/lib/bible.ts.

Usage: python3 scripts/build-chapter-words.py
"""
import json, os, re

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(root, "public/data/bible/bsb.json"), encoding="utf-8") as f:
    books = json.load(f)["books"]
words = [[sum(len(re.split(r"\s+", v)) for v in c if v) for c in b] for b in books]
with open(os.path.join(root, "src/data/chapter-words.json"), "w") as f:
    json.dump(words, f, separators=(",", ":"))
flat = sorted(w for b in words for w in b)
print("chapters", len(flat), "words", sum(flat), "terciles", flat[len(flat) // 3], flat[2 * len(flat) // 3])
