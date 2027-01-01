"""Standalone data-quality gate for the static game library (xqp.json).

Cross-checks the library with the stricter backend rules (which, unlike the
frontend, disallow king capture). Run in CI or before shipping data changes:

    python3 backend/scripts/validate_xqp.py

Exits non-zero if any game is illegal, any decisive mate puzzle fails to reach a
terminal position, or any leaf category has duplicate titles.
"""
from __future__ import annotations
import json, os, sys, importlib.util
from collections import Counter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = os.path.join(ROOT, "frontend", "public", "data", "xqp.json")
spec = importlib.util.spec_from_file_location("rules", os.path.join(ROOT, "backend", "services", "rules.py"))
rules = importlib.util.module_from_spec(spec); spec.loader.exec_module(rules)


def replay(fen, moves):
    cur = fen
    for i, m in enumerate(moves):
        nxt = rules.apply_uci(cur, m)
        if nxt is None:
            return cur, i, m
        cur = nxt
    return cur, None, None


def main() -> int:
    data = json.load(open(DATA, encoding="utf-8"))
    books = []

    def walk(c, path):
        p = path + [c["name"]]
        for b in c.get("books") or []:
            books.append((p, b))
        for s in c.get("subs") or []:
            walk(s, p)

    for c in data["categories"]:
        walk(c, [])

    illegal, no_terminal, dups = [], [], []

    def leaf_dups(c, path):
        p = path + [c["name"]]
        bs = c.get("books") or []
        if bs:
            cnt = Counter(b["title"] for b in bs)
            dups.extend(f"{'/'.join(p)} :: {t}" for t, n in cnt.items() if n > 1)
        for s in c.get("subs") or []:
            leaf_dups(s, p)

    for c in data["categories"]:
        leaf_dups(c, [])

    for path, b in books:
        cur, i, m = replay(b["fen"], b["moves"])
        if i is not None:
            illegal.append(f"{'/'.join(path)} :: {b['title']} :: move#{i+1} {m}")
            continue
        if path[0] == "杀法" and b["result"] in ("1-0", "0-1"):
            if not (rules.is_checkmate(cur) or rules.is_stalemate(cur)):
                no_terminal.append(f"{b['title']} ({b['result']})")

    print(f"library: {len(books)} games, version {data.get('version')}")
    ok = True
    for label, items in (("illegal games", illegal),
                         ("decisive mate puzzles without terminal finish", no_terminal),
                         ("duplicate leaf titles", dups)):
        if items:
            ok = False
            print(f"FAIL {label}: {len(items)}")
            for x in items[:20]:
                print("   ", x)
        else:
            print(f"OK   {label}: 0")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
