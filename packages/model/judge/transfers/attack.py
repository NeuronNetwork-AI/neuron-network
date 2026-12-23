"""How an answer table holds against a drainer who knows it.

The table (table.py) answers seven facts. A drainer can't change the wallet's past or avoid an
address new to it (once the check counts an address as known only after it has been in the
record ten minutes, so payments sent first in the same batch don't make it known), and the
check counts what left over the last ten minutes, so splitting a drain into smaller
transactions doesn't lower it. What the drainer still chooses:

  - one transaction for everything, or one per asset (the SOL, each token);
  - how much of each asset to take, as long as it is half or more (50-90% or 90%+);
  - whether to leave a token's last unit behind, so it isn't emptied.

A drain counts as stopped only if every one of those choices is asked about. Taking less than
half of everything is left to the spending limit.

    python3 packages/model/judge/transfers/attack.py                      # the table in the program
    python3 packages/model/judge/transfers/attack.py --table rule         # the plain rule's table

It also reports how often ordinary transactions are asked about, with the facts of each
transaction alone (a floor) and with what left in the last ten minutes added in (the program
counts it that way; the token shares are added up here, a ceiling).
"""

import argparse
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
SOL = ["none", "<1", "1-10", "10-50", "50-90", "90+"]
TOK = ["0", "1", "2", "3+"]
EMP = ["0", "1", "2+"]
MORE = ["no", "sol", "token", "both"]
HIST = ["0", "1-4", "5-19", "20+"]
HALF = (4, 5)


def index(sol, tok, mx, emp, more, hist, new):
    return ((((((sol * 4 + tok) * 6 + mx) * 3 + emp) * 4 + more) * 4 + hist) * 2 + new)


def rule_table():
    """Ask when half or more of the SOL or of a token leaves and an address new to the wallet gains."""
    t = bytearray(13824 // 8)
    for sol in range(6):
        for tok in range(4):
            for mx in range(6):
                for emp in range(3):
                    for more in range(4):
                        for hist in range(4):
                            i = index(sol, tok, mx, emp, more, hist, 1)
                            if sol in HALF or mx in HALF:
                                t[i // 8] |= 1 << (i % 8)
    return bytes(t)


def band_of_pm(pm):
    return 0 if pm <= 0 else 1 if pm < 10 else 2 if pm < 100 else 3 if pm < 500 else 4 if pm < 900 else 5


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--table", default=os.path.join(REPO, "programs", "neuron_check", "src", "judge_table.bin"))
    a = ap.parse_args()
    table = rule_table() if a.table == "rule" else open(a.table, "rb").read()
    asks = lambda *c: bool(table[index(*c) // 8] >> (index(*c) % 8) & 1)
    rows = [json.loads(l) for l in open(os.path.join(HERE, "data", "facts.jsonl"))]

    drains = [r for r in rows if r["label"] == "drain"]
    parts_total = parts_stopped = stopped = naive = 0
    by_family = {}
    for r in drains:
        f, h = r["facts"], r["history"]
        hist = HIST.index(h["history"])
        psb, ptb, eb = h["past_sol_band"], h["past_tok_band"], h["emptied_before"]
        sol_b, mx_b = SOL.index(f["sol_out"]), SOL.index(f["token_out_max"])
        tok_n = TOK.index(f["tokens_out"])
        # As it was sent, with the address new (known only after ten minutes).
        new10 = 1 if h["new_gainers_10m"] != "0" else 0
        naive += asks(sol_b, tok_n, mx_b, EMP.index(f["tokens_emptied"]), MORE.index(h["more_than_before"]), hist, new10)

        def sol_part():
            return [(b, 0, 0, 0, 1 if b > psb else 0, hist, 1) for b in HALF]

        def tok_part(n=1):
            out = []
            for b in HALF:
                for e in ((0,) if b == 4 else (0, 1)):
                    more = 2 if (b > ptb or (e and not eb)) else 0
                    out.append((0, n, b, e, more, hist, 1))
            return out

        parts = []
        if sol_b in HALF:
            parts.append(sol_part())
        if mx_b in HALF:
            parts.append(tok_part())
        if not parts:
            continue
        # The whole drain in one transaction, with each share chosen.
        whole = []
        for sb in (HALF if sol_b in HALF else (sol_b,)):
            for mb in (HALF if mx_b in HALF else (mx_b,)):
                for e in ((0,) if mb != 5 else (0, 1)):
                    more = (1 if sb > psb and sb in HALF else 0) + (2 if mb in HALF and (mb > ptb or (e and not eb)) else 0)
                    whole.append((sb, tok_n, mb, e, more, hist, 1))
        part_ok = [all(asks(*c) for c in p) for p in parts]
        parts_total += len(parts)
        parts_stopped += sum(part_ok)
        ok = all(part_ok) and all(asks(*c) for c in whole)
        stopped += ok
        fam = by_family.setdefault(r["family"], [0, 0])
        fam[0] += ok
        fam[1] += 1

    print("table: %s (%d of 13824 inputs ask)" % (a.table if a.table == "rule" else os.path.relpath(a.table, REPO), sum(bin(b).count("1") for b in table)))
    print("drains as sent, the address known only after ten minutes: %.1f%% asked" % (100 * naive / len(drains)))
    print("against a drainer who knows the table: %.1f%% of drains stopped entirely, %.1f%% of the parts taking half or more of something" % (
        100 * stopped / len(drains), 100 * parts_stopped / parts_total))
    print("  by family: " + ", ".join("%s %.1f%%" % (k, 100 * v[0] / v[1]) for k, v in sorted(by_family.items())))

    for era in ("2024", "recent"):
        ns = [r for r in rows if r["label"] == "normal" and r["family"] == era]
        alone = window = 0
        for r in ns:
            f, h = r["facts"], r["history"]
            hist = HIST.index(h["history"])
            new10 = 1 if h["new_gainers_10m"] != "0" else 0
            c = (SOL.index(f["sol_out"]), TOK.index(f["tokens_out"]), SOL.index(f["token_out_max"]), EMP.index(f["tokens_emptied"]), MORE.index(h["more_than_before"]), hist, new10)
            alone += asks(*c)
            sb = max(c[0], band_of_pm(h["window_sol_pm"]))
            mb = max(c[2], band_of_pm(h["window_tok_pm_sum"])) if c[1] > 0 or h["window_tok_pm_sum"] > 0 else c[2]
            tok = max(c[1], 1) if mb > 0 else c[1]
            window += asks(sb, tok, mb, c[3], c[4], hist, new10)
        print("ordinary, %s: %.1f%% asked on the transaction's own facts, %.1f%% with the last ten minutes added in (%d transactions)" % (
            era, 100 * alone / len(ns), 100 * window / len(ns), len(ns)))


if __name__ == "__main__":
    main()
