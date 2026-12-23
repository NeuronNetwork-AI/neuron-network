"""Step 1 go/no-go: do real examples teach a model more than rules? Holds out one drain family at a time (and a fifth of the ordinary wallets), and compares two rules with three small learned models on the facts from facts.cjs. Usage: python3 packages/model/judge/transfers/gonogo.py packages/model/judge/transfers/data/facts.jsonl"""
import warnings; warnings.filterwarnings("ignore")
import json, sys, random
import numpy as np
from sklearn.tree import DecisionTreeClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import GradientBoostingClassifier

rows = [json.loads(l) for l in open(sys.argv[1])]
keys = sorted(rows[0]["facts"].keys())
vocab = sorted({f"{k}={r['facts'][k]}" for r in rows for k in keys})
idx = {v: i for i, v in enumerate(vocab)}
def vec(r):
    x = np.zeros(len(vocab)); 
    for k in keys: x[idx[f"{k}={r['facts'][k]}"]] = 1
    return x
X = np.array([vec(r) for r in rows]); y = np.array([r["label"] == "drain" for r in rows])
fam = np.array([r["family"] for r in rows]); wallet = np.array([r["wallet"] for r in rows])

def rule_simple(f):  # plain transfers that empty a token or send 90%+ of SOL, to at most two
    return f["programs"] == "plain" and (f["tokens_emptied"] != "0" or f["sol_out"] == "90+") and f["recipients"] in ("1", "2")
def rule_paper(f):
    t = f["transfers"]; many = t == "6+" or int(t) > 2
    return (many and f["tokens_emptied"] != "0" and f["programs"] != "app") or f["assign"] or f["set_authority"] or (f["lookalike_recipient"] and (f["sol_out"] != "none" or f["tokens_out"] != "0"))

ow = sorted(set(wallet[~y])); random.Random(1).shuffle(ow)
folds = [set(ow[i::5]) for i in range(5)]
fams = ["clinksink", "riddance", "solphish-lookalike", "gta6", "padre"]
models = {"tree(depth 4)": lambda: DecisionTreeClassifier(max_depth=4, random_state=0),
          "logistic": lambda: LogisticRegression(max_iter=2000, C=1.0),
          "boosted trees": lambda: GradientBoostingClassifier(random_state=0)}
print(f"{'held-out family':20} {'drains':>6}  " + "  ".join(f"{m:>15}" for m in ["simple rule", "paper's rules", *models]))
tot = {}
for i, hf in enumerate(fams):
    test_ord = np.array([w in folds[i] for w in wallet]) & ~y
    test_dr = fam == hf
    train = ~(test_ord | test_dr) & ~((~y) & np.array([w in folds[i] for w in wallet]))
    res = []
    for name in ["simple rule", "paper's rules"]:
        fn = rule_simple if name == "simple rule" else rule_paper
        p = np.array([fn(r["facts"]) for r in rows])
        res.append((p[test_dr].mean(), p[test_ord].mean()))
    for name, mk in models.items():
        m = mk().fit(X[train], y[train]); p = m.predict(X)
        res.append((p[test_dr].mean(), p[test_ord].mean()))
    print(f"{hf:20} {test_dr.sum():>6}  " + "  ".join(f"{100*a:5.1f}% / {100*b:4.1f}%" for a, b in res))
    for j, r in enumerate(res): tot.setdefault(j, []).append(r)
print("(each cell: drains caught in the held-out family / held-out ordinary transactions flagged)")
print(f"{'average':20} {'':>6}  " + "  ".join(f"{100*np.mean([a for a,_ in v]):5.1f}% / {100*np.mean([b for _,b in v]):4.1f}%" for v in tot.values()))
# What ordinary transactions look most like drains (for the hard cases)
f = [r["facts"] for r in rows if r["label"] == "normal" and rule_simple(r["facts"])]
print(f"\nordinary transactions the simple rule flags: {len(f)}; their sol_out / tokens_emptied / recipients:")
from collections import Counter
print(Counter((x["sol_out"], x["tokens_emptied"], x["recipients"], x["fresh_recipient"]) for x in f).most_common(8))
