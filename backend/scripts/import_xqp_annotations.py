"""Import book commentary from the source XQF collection into a local,
gitignored annotation overlay for the game library.

Source: weiyinfu/xqp (XQF). The classical games are public domain, but the
modern annotations (徐家亮诠注 / 狼牙山人注 etc.) are copyrighted: the generated
overlay and the raw XQF are kept OUT of git (see .gitignore) for local study only.

The overlay is keyed by each book's stable `id` (added to xqp.json here) so the
frontend can merge it at runtime without committing any copyrighted text.

Run:  .venv/bin/python backend/scripts/import_xqp_annotations.py
"""
from __future__ import annotations
import hashlib, json, os
import cchess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "frontend", "public", "data", "xqp.json")
OUT = os.path.join(ROOT, "frontend", "public", "data", "xqp-annotations.json")
SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xqp-source")

# source book dir -> provenance label
BOOKS = {
    "残局/适情雅趣/适情雅趣550局全本[徐家亮诠注本]/卷一": "适情雅趣·卷一（徐家亮诠注本）",
    "残局/中国象棋中局妙手300": "中国象棋中局妙手300",
    "残局/《象棋实用残局》第一集": "象棋实用残局·第一集",
    "残局/四大名局": "四大名局",
}


def game_id(fen2, moves):
    return hashlib.sha1((fen2 + "|" + ",".join(moves)).encode("utf-8")).hexdigest()[:16]


def fen2_of(fen):
    return " ".join(fen.split()[:2])


def main():
    data = json.load(open(DATA, encoding="utf-8"))
    by_fen = {}
    total = 0

    def walk(c):
        nonlocal total
        for b in c.get("books") or []:
            f2 = fen2_of(b["fen"])
            b["id"] = game_id(f2, b["moves"])
            by_fen.setdefault(f2, []).append(b)
            total += 1
        for s in c.get("subs") or []:
            walk(s)

    for c in data["categories"]:
        walk(c)
    with open(DATA, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    annotations = {}
    stats = {"source": 0, "matched": 0, "with_comment": 0, "with_move_notes": 0, "unmatched": 0, "parse_err": 0}
    unmatched = []

    for rel, label in BOOKS.items():
        paths = []
        for dp, _dn, fn in os.walk(os.path.join(SOURCE, rel)):
            for f in fn:
                if f.lower().endswith(".xqf"):
                    paths.append(os.path.join(dp, f))
        for path in sorted(paths):
            stats["source"] += 1
            try:
                g = cchess.read_from_xqf(path, read_annotation=True)
            except Exception:
                stats["parse_err"] += 1
                continue
            f2 = g.init_board.to_fen()
            main_moves = list(g.iter_moves())
            src_moves = [m.to_iccs() for m in main_moves]
            # match: same start position and one move list is a prefix of the other
            book = None
            for cand in by_fen.get(f2, []):
                bm = cand["moves"]
                if bm == src_moves[:len(bm)] or src_moves == bm[:len(src_moves)]:
                    if book is None or len(cand["moves"]) > len(book["moves"]):
                        book = cand
            if book is None:
                stats["unmatched"] += 1
                unmatched.append(os.path.relpath(path, SOURCE))
                continue
            stats["matched"] += 1
            info = dict(g.info) if hasattr(g.info, "keys") else {}
            entry = {"source": label}
            game_note = (g.annote or "").strip()
            if game_note:
                entry["comment"] = game_note
                stats["with_comment"] += 1
            move_notes = [(m.annote or "").strip() for m in main_moves][:len(book["moves"])]
            if any(move_notes):
                entry["comments"] = move_notes
                stats["with_move_notes"] += 1
            for k_src, k_dst in (("red", "red"), ("black", "black"), ("event", "event")):
                if info.get(k_src):
                    entry[k_dst] = info[k_src]
            annotations[book["id"]] = entry

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"version": 1, "annotations": annotations}, f, ensure_ascii=False, indent=1)

    print("library books:", total)
    print("stats:", stats)
    print("annotation entries:", len(annotations))
    if unmatched:
        print("unmatched source files (first 15):")
        for u in unmatched[:15]:
            print("   ", u)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
