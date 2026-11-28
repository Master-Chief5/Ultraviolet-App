#!/usr/bin/env python3
"""Build the semantic ("search by meaning") pack in public/data/semantic/.

Model:   minishlab/potion-base-8M (model2vec static embeddings, MIT licence)
         https://huggingface.co/minishlab/potion-base-8M
         A text embedding is the mean of its WordPiece token vectors, L2-normalised, so the
         whole "model" is one [29528 x 256] matrix plus a BERT-uncased WordPiece vocabulary.

What ships (chosen empirically, see the evaluation notes at the bottom of this docstring):
  1. keep the first 148 of the 256 columns (the potion family is nested: potion-base-4M and
     potion-base-2M are the first 128 / 64 columns of 8M, to within 0.003 per value);
  2. soft-whiten in the principal axes of the Berean Standard Bible verse vectors: every axis j
     is scaled by (s_j / s_1) ** -0.75, where s are the singular values of the unit verse
     matrix. Both steps are linear, so they are baked into the token matrix and the runtime
     needs no projection;
  3. int8 quantisation with one global scale per matrix.

Writes:
  meta.json   model facts, dims, scales (float = int8 * scale), tokenizer settings, byte sizes
  vocab.json  JSON array of the 29,528 token strings, index = token id
  tokens.bin  Int8 [vocabSize x dims] row-major: transformed token vectors (relative norms kept)
  verses.bin  Int8 [31102 x dims] row-major: unit vector of every BSB verse in canonical order
              (book -> chapter -> verse, i.e. the app's global verse ordinal); zero rows for the
              16 verses the BSB leaves empty

Usage:
  python3 scripts/build-semantic.py                 # downloads the model from Hugging Face
  python3 scripts/build-semantic.py --model DIR     # DIR holds model.safetensors + tokenizer.json
  python3 scripts/build-semantic.py --fixtures      # also refresh the vitest parity fixtures
                                                    # (expected ids and vectors; needed after any
                                                    # change to the constants below)
  python3 scripts/build-semantic.py --eval topic-scores.txt   # recall@50 / nDCG@20 of the pack
Requires: numpy, tokenizers, safetensors  (pip install numpy tokenizers safetensors)

Evaluation that picked the configuration (query = openbible.info topic name, relevant = every
verse inside any of that topic's passages, cosine retrieval over all 31,102 verses with the int8
matrices exactly as shipped; 1,000 random topics with >= 8 passages, seed 20261128; recall@50):
  potion-base-8M as published, 256 dims, 15.5 MB   .1160
  potion-base-4M as published, 128 dims,  7.8 MB   .1051
  potion-base-2M as published,  64 dims,  3.9 MB   .0816
  8M all 256 columns, soft-whitened,     15.5 MB   .1272   (best; exponent 0.5, .1269 at 0.75)
  8M first 192 columns, soft-whitened,   11.6 MB   .1252   (-1.6%)
  8M first 148 columns, soft-whitened,    9.0 MB   .1215   (-4.5%)   <- shipped
  8M first 144 columns, soft-whitened,    8.7 MB   .1207   (-5.1%)
  8M first 128 columns, soft-whitened,    7.8 MB   .1183   (-7.0%)
148 is the smallest size within 5% of the best. Whitening is the one "quality lever" kept: it adds
about 10% recall at every size, removing the top principal components only about 1%.
"""
import argparse
import base64
import json
import os
import random
import subprocess
import sys
import tempfile
import urllib.request

import numpy as np

MODEL = "minishlab/potion-base-8M"
REVISION = "bf8b056651a2c21b8d2565580b8569da283cab23"
URL = "https://huggingface.co/" + MODEL
LICENSE = "MIT"
DIMS = 148
WHITEN_ALPHA = 0.75
TOKEN_CLIP_PERCENTILE = 99.97
SPECIAL_TOKENS = ["[PAD]", "[UNK]", "[CLS]", "[SEP]", "[MASK]"]
VERSE_COUNT = 31102
EMBED_FIXTURE_QUERIES = 50

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OSIS = ("Gen Exod Lev Num Deut Josh Judg Ruth 1Sam 2Sam 1Kgs 2Kgs 1Chr 2Chr Ezra Neh Esth Job Ps Prov Eccl Song "
        "Isa Jer Lam Ezek Dan Hos Joel Amos Obad Jonah Mic Nah Hab Zeph Hag Zech Mal Matt Mark Luke John Acts Rom "
        "1Cor 2Cor Gal Eph Phil Col 1Thess 2Thess 1Tim 2Tim Titus Phlm Heb Jas 1Pet 2Pet 1John 2John 3John Jude Rev").split()


# ───────────────────────────── inputs ─────────────────────────────

def fetch_model(dest):
    """Download the pinned revision of the model into dest (skips files that are already there)."""
    os.makedirs(dest, exist_ok=True)
    for name in ("model.safetensors", "tokenizer.json"):
        path = os.path.join(dest, name)
        if os.path.exists(path) and os.path.getsize(path) > 0:
            continue
        url = f"{URL}/resolve/{REVISION}/{name}"
        print("downloading", url, file=sys.stderr)
        with urllib.request.urlopen(url, timeout=120) as r, open(path + ".part", "wb") as f:
            while True:
                chunk = r.read(1 << 20)
                if not chunk:
                    break
                f.write(chunk)
        os.replace(path + ".part", path)
    return dest


def load_model(model_dir):
    from safetensors.numpy import load_file
    from tokenizers import Tokenizer

    tensors = load_file(os.path.join(model_dir, "model.safetensors"))
    emb = tensors["embeddings"].astype(np.float32)
    tok = Tokenizer.from_file(os.path.join(model_dir, "tokenizer.json"))
    tok.no_padding()
    tok.no_truncation()
    spec = json.load(open(os.path.join(model_dir, "tokenizer.json"), encoding="utf-8"))
    vocab_map = spec["model"]["vocab"]
    vocab = [None] * len(vocab_map)
    for token, idx in vocab_map.items():
        vocab[idx] = token
    assert all(t is not None for t in vocab) and len(vocab) == emb.shape[0], "vocab ids must be dense"
    norm, model = spec["normalizer"], spec["model"]
    assert norm["type"] == "BertNormalizer" and spec["pre_tokenizer"]["type"] == "BertPreTokenizer"
    assert model["type"] == "WordPiece"
    strip = norm["strip_accents"] if norm["strip_accents"] is not None else norm["lowercase"]
    settings = {
        "lowercase": bool(norm["lowercase"]),
        "stripAccents": bool(strip),
        "cleanText": bool(norm["clean_text"]),
        "handleChineseChars": bool(norm["handle_chinese_chars"]),
        "unkToken": model["unk_token"],
        "continuingPrefix": model["continuing_subword_prefix"],
        "maxInputCharsPerWord": int(model["max_input_chars_per_word"]),
        "specialTokens": [t["content"] for t in spec["added_tokens"] if t["special"] and not t["normalized"]],
    }
    assert settings["specialTokens"] == SPECIAL_TOKENS, settings["specialTokens"]
    return emb, tok, vocab, settings


def load_bsb():
    data = json.load(open(os.path.join(ROOT, "public/data/bible/bsb.json"), encoding="utf-8"))
    verses = [v for book in data["books"] for chapter in book for v in chapter]
    assert len(verses) == VERSE_COUNT, len(verses)
    return verses, [[len(c) for c in book] for book in data["books"]]


# ───────────────────────────── embedding maths ─────────────────────────────

def encode(tok, texts, unk_id):
    """model2vec tokenisation: no special tokens added, [UNK] ids dropped."""
    return [[i for i in e.ids if i != unk_id] for e in tok.encode_batch(texts, add_special_tokens=False)]


def pool(matrix, id_lists, mean):
    """Sum (or mean) of the matrix rows of every id list -> float64 [n, d]; zero rows for empty lists."""
    out = np.zeros((len(id_lists), matrix.shape[1]), dtype=np.float64)
    for i, ids in enumerate(id_lists):
        if ids:
            rows = matrix[ids].astype(np.float64)
            out[i] = rows.mean(axis=0) if mean else rows.sum(axis=0)
    return out


def unit(x):
    n = np.linalg.norm(x, axis=1, keepdims=True)
    n[n == 0] = 1
    return x / n


def whitening_transform(verse_means, alpha):
    """[d, d] matrix: rotate into the principal axes of the unit verse vectors and scale axis j by
    (s_j / s_1) ** -alpha. Uncentred SVD on purpose: it has to commute with mean pooling."""
    v = unit(verse_means)
    v = v[np.linalg.norm(v, axis=1) > 0]
    _, s, wt = np.linalg.svd(v, full_matrices=False)
    axes = wt.T
    # deterministic signs: the largest component of every axis is positive
    axes = axes * np.sign(axes[np.abs(axes).argmax(axis=0), np.arange(axes.shape[1])])[None, :]
    return axes * ((s / s[0]) ** -alpha)[None, :], s


def quantise(x, clip_percentile=None):
    """Symmetric int8 with one global scale; float ~= int8 * scale."""
    a = np.abs(x)
    top = float(a.max()) if clip_percentile is None else float(np.percentile(a, clip_percentile))
    scale = top / 127.0
    return np.clip(np.rint(x / scale), -127, 127).astype(np.int8), scale


def embed_int8(tokens_q, id_lists):
    """What the TypeScript runtime computes: unit(sum of int8 token rows)."""
    return unit(pool(tokens_q, id_lists, mean=False)).astype(np.float32)


def build(emb, tok, verses, unk_id, dims=DIMS, alpha=WHITEN_ALPHA):
    verse_ids = encode(tok, verses, unk_id)
    base = emb[:, :dims]
    verse_means = pool(base, verse_ids, mean=True)
    transform, s = whitening_transform(verse_means, alpha)
    tokens_f = (base.astype(np.float64) @ transform).astype(np.float32)
    verses_f = unit(verse_means @ transform).astype(np.float32)
    tokens_q, token_scale = quantise(tokens_f, TOKEN_CLIP_PERCENTILE)
    verses_q, verse_scale = quantise(verses_f)
    return {
        "tokens_f": tokens_f, "verses_f": verses_f, "tokens_q": tokens_q, "verses_q": verses_q,
        "token_scale": token_scale, "verse_scale": verse_scale, "verse_ids": verse_ids, "singular": s,
    }


# ───────────────────────────── outputs ─────────────────────────────

def write_pack(out_dir, pack, vocab, settings):
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "vocab.json"), "w", encoding="utf-8") as f:
        json.dump(vocab, f, ensure_ascii=False, separators=(",", ":"))
    pack["tokens_q"].tofile(os.path.join(out_dir, "tokens.bin"))
    pack["verses_q"].tofile(os.path.join(out_dir, "verses.bin"))
    files = {"vocab": "vocab.json", "tokens": "tokens.bin", "verses": "verses.bin"}
    meta = {
        "version": 1,
        "model": MODEL,
        "revision": REVISION,
        "license": LICENSE,
        "url": URL,
        "dims": int(pack["tokens_q"].shape[1]),
        "vocabSize": int(pack["tokens_q"].shape[0]),
        "verseCount": int(pack["verses_q"].shape[0]),
        "tokenScale": pack["token_scale"],
        "verseScale": pack["verse_scale"],
        "lowercase": settings["lowercase"],
        "stripAccents": settings["stripAccents"],
        "cleanText": settings["cleanText"],
        "handleChineseChars": settings["handleChineseChars"],
        "unkToken": settings["unkToken"],
        "continuingPrefix": settings["continuingPrefix"],
        "maxInputCharsPerWord": settings["maxInputCharsPerWord"],
        "specialTokens": settings["specialTokens"],
        "files": files,
        "bytes": {k: os.path.getsize(os.path.join(out_dir, v)) for k, v in files.items()},
        "projection": None,
        "transform": {
            "sourceDims": 256,
            "keptDims": int(pack["tokens_q"].shape[1]),
            "whitenAlpha": WHITEN_ALPHA,
            "whitenFit": "principal axes of the unit BSB verse vectors (uncentred), baked into both matrices",
            "tokenClipPercentile": TOKEN_CLIP_PERCENTILE,
        },
    }
    with open(os.path.join(out_dir, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
        f.write("\n")
    return meta


def b64(a):
    return base64.b64encode(np.ascontiguousarray(a, dtype="<f4").tobytes()).decode("ascii")


def refresh_fixtures(fixture_dir, pack, tok, unk_id, verses):
    """Re-derive the expected values of the vitest fixtures with the reference implementation.
    tokenizer-parity.json owns its strings (edge cases + search queries, hand-written); the verse
    sample and every expected id / vector is recomputed here."""
    path = os.path.join(fixture_dir, "tokenizer-parity.json")
    old = json.load(open(path, encoding="utf-8"))
    rnd = random.Random(316)
    filled = [v for v in verses if v]
    groups = {
        "edge": [c[0] for c in old["groups"]["edge"]],
        "queries": [c[0] for c in old["groups"]["queries"]],
        "verses": rnd.sample(filled, 300),
    }
    out = {"reference": f"tokenizers.Tokenizer({MODEL}).encode(text, add_special_tokens=False), [UNK] dropped",
           "groups": {name: [[t, ids] for t, ids in zip(texts, encode(tok, texts, unk_id))]
                      for name, texts in groups.items()}}
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=True, separators=(",", ":"))
        f.write("\n")
    queries = groups["queries"][:EMBED_FIXTURE_QUERIES]
    ids = encode(tok, queries, unk_id)
    emb = {
        "reference": "int8 = unit(sum of shipped int8 token rows); float32 = unit(mean of the float32 token "
                     "rows before quantisation). Vectors are base64 little-endian float32 [n x dims].",
        "dims": int(pack["tokens_q"].shape[1]),
        "queries": queries,
        "int8": b64(embed_int8(pack["tokens_q"], ids)),
        "float32": b64(unit(pool(pack["tokens_f"], ids, mean=True))),
    }
    with open(os.path.join(fixture_dir, "embedding-parity.json"), "w", encoding="utf-8") as f:
        json.dump(emb, f, ensure_ascii=True, separators=(",", ":"))
        f.write("\n")
    n = sum(len(g) for g in out["groups"].values())
    print(f"fixtures: {n} tokenizer cases, {len(queries)} embedding cases -> {fixture_dir}")
    try:  # one case per line, like the rest of the repo
        subprocess.run(["npx", "--no-install", "prettier", "--write", "--log-level", "warn",
                        path, os.path.join(fixture_dir, "embedding-parity.json")], cwd=ROOT, check=True)
    except (OSError, subprocess.CalledProcessError):
        print("note: prettier is not available; the fixtures were left as compact JSON")


# ───────────────────────────── evaluation ─────────────────────────────

def evaluate(path, pack, tok, unk_id, counts, sample=1000, min_passages=8, seed=20261128):
    """recall@50 and nDCG@20 of topic name -> verses, scored exactly like the runtime."""
    first, n = [], 0
    for book in counts:
        row = []
        for c in book:
            row.append(n)
            n += c
        first.append(row)

    def ordinal(ref):
        b, c, v = ref.split(".")
        b, c, v = OSIS.index(b), int(c), int(v)
        return first[b][c - 1] + min(v, counts[b][c - 1]) - 1

    topics, passages = {}, {}
    for line in open(path, encoding="utf-8-sig").read().split("\n")[1:]:
        p = line.split("\t")
        if len(p) >= 3:
            a, _, b = p[1].partition("-")
            topics.setdefault(p[0], set()).update(range(ordinal(a), ordinal(b or a) + 1))
            passages[p[0]] = passages.get(p[0], 0) + 1
    names = [t for t in topics if passages[t] >= min_passages]
    random.Random(seed).shuffle(names)
    names = names[:sample]
    q = embed_int8(pack["tokens_q"], encode(tok, names, unk_id))
    vq = pack["verses_q"].astype(np.float32)
    norms = np.linalg.norm(vq, axis=1)
    norms[norms == 0] = 1
    scores = (q @ vq.T) / norms[None, :]
    top = np.argsort(-scores, axis=1, kind="stable")[:, :50]
    disc = 1.0 / np.log2(np.arange(2, 22))
    recall, ndcg = [], []
    for i, name in enumerate(names):
        rel = topics[name]
        hits = np.array([o in rel for o in top[i]], dtype=np.float64)
        recall.append(hits.sum() / len(rel))
        ndcg.append((hits[:20] * disc).sum() / disc[: min(len(rel), 20)].sum())
    print(f"eval: {len(names)} topics  recall@50 {np.mean(recall):.4f}  nDCG@20 {np.mean(ndcg):.4f}")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--model", help="directory with model.safetensors and tokenizer.json (default: download)")
    ap.add_argument("--out", default=os.path.join(ROOT, "public/data/semantic"))
    ap.add_argument("--fixtures", action="store_true", help="refresh src/search/semantic/__fixtures__/*.json")
    ap.add_argument("--eval", metavar="TOPIC_SCORES_TSV", help="openbible.info topic-scores.txt to evaluate against")
    args = ap.parse_args()

    model_dir = args.model or fetch_model(os.path.join(tempfile.gettempdir(), "selah-" + MODEL.split("/")[1]))
    emb, tok, vocab, settings = load_model(model_dir)
    unk_id = vocab.index(settings["unkToken"])
    verses, counts = load_bsb()
    pack = build(emb, tok, verses, unk_id)
    meta = write_pack(args.out, pack, vocab, settings)

    empty = sum(1 for ids in pack["verse_ids"] if not ids)
    total = meta["bytes"]["tokens"] + meta["bytes"]["verses"]
    print(f"model {MODEL}@{REVISION[:8]}  {emb.shape[0]} tokens x {emb.shape[1]} dims -> {meta['dims']} dims")
    print(f"tokens.bin {meta['bytes']['tokens']:,} B  verses.bin {meta['bytes']['verses']:,} B  "
          f"vocab.json {meta['bytes']['vocab']:,} B  (bins {total / 1e6:.2f} MB)")
    print(f"tokenScale {meta['tokenScale']:.6f}  verseScale {meta['verseScale']:.6f}  empty verses {empty}")
    probe = embed_int8(pack["tokens_q"], encode(tok, ["anxiety and worry"], unk_id))[0]
    vq = pack["verses_q"].astype(np.float32)
    best = int(np.argmax(vq @ probe / np.maximum(np.linalg.norm(vq, axis=1), 1e-9)))
    print(f'sanity: "anxiety and worry" -> verse ordinal {best}: {verses[best][:90]}')
    if args.fixtures:
        refresh_fixtures(os.path.join(ROOT, "src/search/semantic/__fixtures__"), pack, tok, unk_id, verses)
    if args.eval:
        evaluate(args.eval, pack, tok, unk_id, counts)


if __name__ == "__main__":
    main()
