"""One-time repair + enrichment migration for the static game library (xqp.json).

Fixes (verified against backend/services/rules.py):
  * 76 middlegame games whose FEN side-to-move field is inverted -> flip w/b.
  * 6 truncated mate puzzles with a forced, unique mate-in-2 finish -> append it.
  * Result '*' on games that actually reach a terminal position -> real result.
Quarantines (preserved, not shipped) games that cannot load or decisive mate
puzzles that never reach a terminal position and have no forced finish.
Enriches metadata: source collection, factual note + difficulty for mate puzzles,
deduplicated opening titles, meaningful middlegame titles, real category names.

Run:  python3 backend/scripts/repair_xqp.py
"""
from __future__ import annotations
import json, os, sys, importlib.util

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "frontend", "public", "data", "xqp.json")
QUARANTINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xqp-quarantine.json")

spec = importlib.util.spec_from_file_location("rules", os.path.join(ROOT, "backend", "services", "rules.py"))
rules = importlib.util.module_from_spec(spec); spec.loader.exec_module(rules)

CN_NUM = ["一","二","三","四","五","六","七","八","九","十","十一","十二","十三","十四","十五","十六","十七","十八","十九","二十"]

def replay(fen, moves):
    cur = fen
    for i, m in enumerate(moves):
        nxt = rules.apply_uci(cur, m)
        if nxt is None:
            return cur, i, m
        cur = nxt
    return cur, None, None

def flip_turn(fen):
    p = fen.split()
    p[1] = "b" if p[1] == "w" else "w"
    return " ".join(p)

def terminal_winner(fen):
    """Return '1-0'/'0-1' if checkmate/stalemate, else None. Stalemate loses for side to move."""
    if rules.is_checkmate(fen) or rules.is_stalemate(fen):
        return "0-1" if fen.split()[1] == "w" else "1-0"
    return None

def forced_unique_finish(fen):
    """If side to move is in check with exactly one reply, and that reply allows
    exactly one immediate mate, return the two forced moves; else None."""
    pos = rules.parse_fen(fen)
    if not rules.position_in_check(pos):
        return None
    legal = rules.get_legal_moves_uci(fen)
    if len(legal) != 1:
        return None
    after = rules.apply_uci(fen, legal[0])
    if not after:
        return None
    mates = [rules.move_to_uci(mv) for mv in rules.generate_legal_moves(rules.parse_fen(after))
             if rules.is_checkmate(rules.apply_uci(after, rules.move_to_uci(mv)))]
    return [legal[0], mates[0]] if len(mates) == 1 else None

def is_consecutive_check(fen, moves, winner):
    """Every move by the winning side gives check (连将杀)."""
    cur = fen
    for m in moves:
        mover = cur.split()[1]
        nxt = rules.apply_uci(cur, m)
        if nxt is None:
            return False
        if mover == winner and not rules.is_in_check(nxt):
            return False
        cur = nxt
    return True

def source_of(path):
    joined = "/".join(path)
    if "适情雅趣" in joined: return "适情雅趣·卷一"
    if "象棋实用残局" in joined: return "象棋实用残局·第一集"
    if "四大名局" in joined: return "四大名局"
    return None

def main():
    data = json.load(open(DATA, encoding="utf-8"))
    quarantine = []
    stats = {"flip": 0, "mate_finish": 0, "result_fixed": 0, "quarantined": 0, "kept": 0}

    def process_book(path, b):
        cat = path[0]
        cur, i, m = replay(b["fen"], b["moves"])
        if i is not None:
            flipped = flip_turn(b["fen"])
            c2, i2, _ = replay(flipped, b["moves"])
            if i2 is None:
                b["fen"] = flipped
                stats["flip"] += 1
                cur = c2
            else:
                quarantine.append({"path": path, "book": b, "reason": f"illegal move #{i+1} {m}"})
                stats["quarantined"] += 1
                return None
        # decisive mate puzzle must reach a terminal position
        if cat == "杀法" and b["result"] in ("1-0", "0-1"):
            if terminal_winner(cur) is None:
                fin = forced_unique_finish(cur)
                if fin:
                    b["moves"] = b["moves"] + fin
                    cur = replay(b["fen"], b["moves"])[0]
                    stats["mate_finish"] += 1
                else:
                    quarantine.append({"path": path, "book": b, "reason": "decisive mate puzzle ends without mate"})
                    stats["quarantined"] += 1
                    return None
        # fix '*' result when a terminal position is actually reached
        if b["result"] == "*":
            w = terminal_winner(cur)
            if w:
                b["result"] = w
                stats["result_fixed"] += 1
        # metadata
        src = source_of(path)
        if src:
            b["source"] = src
        if cat == "杀法":
            n = len(b["moves"])
            if b["result"] in ("1-0", "0-1"):
                winner = "w" if b["result"] == "1-0" else "b"
                lian = is_consecutive_check(b["fen"], b["moves"], winner)
                b["note"] = f"{n}步{'连将杀' if lian else '攻杀'}"
                b["difficulty"] = ("入门" if n <= 12 else "进阶") if lian else "挑战"
            else:
                b["note"] = "经典和局排局"
        stats["kept"] += 1
        return b

    def walk(cat, path):
        p = path + [cat["name"]]
        if cat.get("books"):
            new = []
            for b in cat["books"]:
                r = process_book(p, b)
                if r is not None:
                    new.append(r)
            cat["books"] = new
        for s in cat.get("subs") or []:
            walk(s, p)
        # drop misleading "（共N局）" count suffix from category names
        if "（共" in cat["name"]:
            cat["name"] = cat["name"].split("（共")[0]

    for c in data["categories"]:
        walk(c, [])

    # dedup titles within each leaf category; give middlegame numeric titles a tactic prefix
    def dedup(cat, path):
        p = path + [cat["name"]]
        books = cat.get("books") or []
        if books:
            from collections import Counter
            cnt = Counter(b["title"] for b in books)
            seen = Counter()
            for b in books:
                if cnt[b["title"]] > 1:
                    seen[b["title"]] += 1
                    idx = seen[b["title"]]
                    suffix = CN_NUM[idx-1] if idx <= len(CN_NUM) else str(idx)
                    b["title"] = f"{b['title']}（{suffix}）"
            if p[0] == "中局":
                tactic = cat["name"].split(".", 1)[-1]
                for b in books:
                    if b["title"].isdigit():
                        b["title"] = f"{tactic}·{b['title']}"
        for s in cat.get("subs") or []:
            dedup(s, p)
    for c in data["categories"]:
        dedup(c, [])

    data["version"] = 2
    with open(DATA, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    with open(QUARANTINE, "w", encoding="utf-8") as f:
        json.dump(quarantine, f, ensure_ascii=False, indent=1)

    print("stats:", stats)
    print("quarantine by reason:")
    from collections import Counter
    print("  ", dict(Counter(q["reason"].split(" #")[0] for q in quarantine)))
    print("quarantine by category:", dict(Counter(q["path"][0] for q in quarantine)))
    print("wrote", DATA, "and", QUARANTINE)

if __name__ == "__main__":
    main()
