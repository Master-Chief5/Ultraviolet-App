#!/usr/bin/env python3
"""Convert the public-domain Berean Standard Bible text (bereanbible.com/bsb.txt)
into public/data/bible/bsb.json and src/data/verse-counts.json.

Usage: python3 scripts/build-bsb.py path/to/bsb.txt
"""
import json, re, sys, os

NAMES = ["Genesis","Exodus","Leviticus","Numbers","Deuteronomy","Joshua","Judges","Ruth","1 Samuel","2 Samuel","1 Kings","2 Kings","1 Chronicles","2 Chronicles","Ezra","Nehemiah","Esther","Job","Psalm","Proverbs","Ecclesiastes","Song of Solomon","Isaiah","Jeremiah","Lamentations","Ezekiel","Daniel","Hosea","Joel","Amos","Obadiah","Jonah","Micah","Nahum","Habakkuk","Zephaniah","Haggai","Zechariah","Malachi","Matthew","Mark","Luke","John","Acts","Romans","1 Corinthians","2 Corinthians","Galatians","Ephesians","Philippians","Colossians","1 Thessalonians","2 Thessalonians","1 Timothy","2 Timothy","Titus","Philemon","Hebrews","James","1 Peter","2 Peter","1 John","2 John","3 John","Jude","Revelation"]
idx = {n: i for i, n in enumerate(NAMES)}
src = sys.argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
books = [[] for _ in NAMES]
n = 0
for line in open(src, encoding="utf-8-sig"):
    line = line.rstrip("\n")
    m = re.match(r"^(.+?) (\d+):(\d+)\t(.*)$", line)
    if not m:
        continue
    b, c, v, t = idx[m.group(1)], int(m.group(2)), int(m.group(3)), m.group(4).strip()
    t = re.sub(r"\s+", " ", t)
    ch = books[b]
    while len(ch) < c:
        ch.append([])
    vs = ch[c - 1]
    while len(vs) < v - 1:
        vs.append("")
    vs.append(t)
    n += 1
assert n == 31102, n
os.makedirs(os.path.join(root, "public/data/bible"), exist_ok=True)
with open(os.path.join(root, "public/data/bible/bsb.json"), "w", encoding="utf-8") as f:
    json.dump({"id": "bsb", "abbr": "BSB", "name": "Berean Standard Bible", "books": books}, f, ensure_ascii=False, separators=(",", ":"))
with open(os.path.join(root, "src/data/verse-counts.json"), "w") as f:
    json.dump([[len(c) for c in b] for b in books], f, separators=(",", ":"))
print("verses", n, "chapters", sum(len(b) for b in books), "empty", sum(1 for b in books for c in b for v in c if not v))
