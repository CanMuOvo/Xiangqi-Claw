"""Import whole modern books (games + commentary) into the library.

Reads XQF from backend/scripts/xqp-source/布局/<book>, validates every game with
the backend rules (quarantining illegal ones), adds the valid games to xqp.json
under 布局, and writes their commentary to the gitignored annotation overlay.

Games are numbered 第NNN局 in source order so the book learns in sequence.
Source XQF and the annotation overlay are copyrighted/modern material kept out
of git (see .gitignore) for local study only.

Run:  .venv/bin/python backend/scripts/import_xqp_books.py
"""
from __future__ import annotations
import hashlib, importlib.util, json, os, re
import cchess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "frontend", "public", "data", "xqp.json")
ANN = os.path.join(ROOT, "frontend", "public", "data", "xqp-annotations.json")
SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xqp-source")
QUARANTINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xqp-quarantine.json")

spec = importlib.util.spec_from_file_location("rules", os.path.join(ROOT, "backend", "services", "rules.py"))
rules = importlib.util.module_from_spec(spec); spec.loader.exec_module(rules)

BOOKS = [
    ("布局/现代布局精要", "现代布局精要"),
    ("布局/特级大师布局精华", "特级大师布局精华"),
    ("布局/象棋布局基本战术", "象棋布局基本战术"),
    ("布局/象棋布局陷阱100局", "象棋布局陷阱100局"),
]
VALID_RESULT = {"1-0", "0-1", "1/2-1/2", "*"}


def game_id(fen2, moves):
    return hashlib.sha1((fen2 + "|" + ",".join(moves)).encode("utf-8")).hexdigest()[:16]


def legal(fen, moves):
    cur = fen
    for m in moves:
        nxt = rules.apply_uci(cur, m)
        if nxt is None:
            return False
        cur = nxt
    return True


def clean_name(s):
    s = re.sub(r"^\d+\s*", "", s)          # 去掉文件名前导编号
    s = re.sub(r"-{2,}", " · ", s)         # 分隔符美化
    return s.strip()


def main():
    data = json.load(open(DATA, encoding="utf-8"))
    ann_doc = json.load(open(ANN, encoding="utf-8")) if os.path.exists(ANN) else {"version": 1, "annotations": {}}
    annotations = ann_doc.setdefault("annotations", {})
    quarantine = json.load(open(QUARANTINE, encoding="utf-8")) if os.path.exists(QUARANTINE) else []

    # 定位 布局 顶层分类
    bu = next((c for c in data["categories"] if c["name"] == "布局"), None)
    if bu is None:
        bu = {"name": "布局", "subs": []}
        data["categories"].append(bu)
    bu.setdefault("subs", [])

    stats = {"imported": 0, "quarantined": 0, "parse_err": 0, "with_comment": 0, "with_move_notes": 0}
    for rel, name in BOOKS:
        paths = []
        for dp, _dn, fn in os.walk(os.path.join(SOURCE, rel)):
            for f in fn:
                if f.lower().endswith(".xqf"):
                    paths.append(os.path.join(dp, f))
        paths.sort(key=lambda p: os.path.relpath(p, os.path.join(SOURCE, rel)))
        books = []
        for i, path in enumerate(paths, 1):
            try:
                g = cchess.read_from_xqf(path, read_annotation=True)
            except Exception:
                stats["parse_err"] += 1
                continue
            info = dict(g.info) if hasattr(g.info, "keys") else {}
            fen = g.init_board.to_full_fen()
            moves = [m.to_iccs() for m in g.iter_moves()]
            stem = os.path.splitext(os.path.basename(path))[0]
            title = f"第{i:03d}局 {clean_name(info.get('title') or stem)}"
            result = info.get("result") or "*"
            if result not in VALID_RESULT:
                result = "*"
            if not moves or not legal(fen, moves):
                quarantine.append({"path": ["布局", name], "book": {"title": title, "result": result, "fen": fen, "moves": moves}, "reason": "illegal move"})
                stats["quarantined"] += 1
                continue
            f2 = " ".join(fen.split()[:2])
            bid = game_id(f2, moves)
            books.append({"id": bid, "title": title, "result": result, "fen": fen, "moves": moves, "source": name})
            stats["imported"] += 1
            entry = {"source": name}
            note = (g.annote or "").strip()
            if note:
                entry["comment"] = note
                stats["with_comment"] += 1
            move_notes = [(m.annote or "").strip() for m in g.iter_moves()]
            if any(move_notes):
                entry["comments"] = move_notes
                stats["with_move_notes"] += 1
            for k in ("red", "black", "event"):
                if info.get(k):
                    entry[k] = info[k]
            annotations[bid] = entry
        # 替换或新增该书节点
        existing = next((s for s in bu["subs"] if s["name"] == name), None)
        if existing is not None:
            existing["books"] = books
            existing.pop("subs", None)
        else:
            bu["subs"].append({"name": name, "books": books})
        print(f"  {name}: {len(books)} 局导入")

    data["version"] = 3
    json.dump(data, open(DATA, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(ann_doc, open(ANN, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    json.dump(quarantine, open(QUARANTINE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("stats:", stats)
    print("total library books now:", sum(1 for _ in _iter_books(data)))


def _iter_books(data):
    def walk(c):
        for b in c.get("books") or []:
            yield b
        for s in c.get("subs") or []:
            yield from walk(s)
    for c in data["categories"]:
        yield from walk(c)


if __name__ == "__main__":
    main()
