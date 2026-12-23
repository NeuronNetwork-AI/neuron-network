"""The transfer judge (judge v2): a small Llama-style model, the architecture the on-chain
program runs, that reads the facts `neuron_check` can see about one transaction from the
protected wallet's side (packages/model/judge/transfers/facts.cjs) and answers <approve> or <ask>.

    python3 packages/model/judge/transfers/train.py              # scorecard + the final model
    python3 packages/model/judge/transfers/train.py --no-final   # scorecard only

The prompt is BOS, the twelve facts as one piece each in a fixed order, then <end>; the
model answers at <end> and writes BOS after its answer. <block> is in the vocabulary but is
never a training answer: handing control of an account over (assign, set authority, approve,
closing an account to someone else) is refused by the check's fixed rules, not by the judge.

What it is scored on, each drain family held out in turn (the model never sees that family's
drains) with one fifth of the ordinary wallets held out beside it:
  - real drains caught: the held-out family's drains, answered <ask>;
  - ordinary flagged: the held-out ordinary wallets' transactions, answered <ask>;
  - disguised drains caught: every held-out drain, disguised the best way for the attacker
    against this exact model (it is public on chain): every combination of the facts an
    attacker controls is tried and the drain counts as caught only if none is approved.

The facts an attacker controls cost nothing to change: which programs the transaction calls,
a durable nonce, who pays the fee, how many recipients and transfers, whether a recipient is
new, a lookalike address, and dust sent back. What the wallet loses (SOL share, tokens, how
much of the biggest, tokens emptied) the attacker can change only by taking less. With
--disguise K, each training drain gets K copies with those facts drawn at random, so the
judge cannot learn to let a drain through on them.

The same scorecard runs boosted trees on the same facts (sklearn), as the bar to beat.

Writes model/judge.bin (llama2.c version 0, shared classifier) and model/judge-tok.bin,
scorecard.json, and data/prompts.txt for `neuron-llm judge-verdicts` (the integer path).
"""

import argparse
import hashlib
import importlib.util
import itertools
import json
import math
import os
import random
import struct
import subprocess
import sys
import time
import warnings

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
LLM = os.path.abspath(os.path.join(HERE, "..", ".."))

# The v1 judge's model pieces (RMSNorm, rotary tables, the block), loaded by path: this file
# is also called train.py.
_spec = importlib.util.spec_from_file_location("judge_v1_train", os.path.join(HERE, "..", "train.py"))
v1 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(v1)

# ---- the vocabulary -------------------------------------------------------------------------
BASE_FACTS = [
    ("sol_out", ["none", "<1", "1-10", "10-50", "50-90", "90+"]),
    ("got_back", ["nothing", "sol", "token", "both"]),
    ("tokens_out", ["0", "1", "2", "3+"]),
    ("token_out_max", ["none", "<1", "1-10", "10-50", "50-90", "90+"]),
    ("tokens_emptied", ["0", "1", "2+"]),
    ("recipients", ["0", "1", "2", "3+"]),
    ("fresh_recipient", ["false", "true"]),
    ("transfers", ["0", "1", "2", "3", "4", "5", "6+"]),
    ("programs", ["plain", "app", "unknown"]),
    ("fee_paid_by_other", ["false", "true"]),
    ("nonce", ["false", "true"]),
    ("lookalike_recipient", ["false", "true"]),
]
# From the record the check keeps of the wallet's own transactions (facts.cjs, --history).
HISTORY_FACTS = [
    ("new_gainers", ["0", "1", "2", "3+"]),
    ("lost_to_new", ["false", "true"]),
    ("more_than_before", ["no", "sol", "token", "both"]),
    ("history", ["0", "1-4", "5-19", "20+"]),
]
# What the wallet loses: the attacker changes these only by taking less.
LOSS = ["sol_out", "tokens_out", "token_out_max", "tokens_emptied"]
# The wallet's own past: no one else can change it.
PAST = ["more_than_before", "history"]

SPECIAL = ["<unk>", "<s>", "</s>", "<approve>", "<ask>", "<block>", "<end>"]
BOS, EOS, APPROVE, ASK, BLOCK, END = 1, 2, 3, 4, 5, 6

HELD_OUT = ["clinksink", "riddance", "solphish-lookalike", "gta6", "padre"]
FOLDS = len(HELD_OUT)


def setup(history):
    """The facts in the prompt: the twelve, and with history (any|day) four more."""
    global HISTORY, FACTS, NAMES, VALUES, FIXED, CONTROLLED, PIECES, ID, VOCAB, PROMPT_LEN, SEQ_LEN
    HISTORY = history
    FACTS = BASE_FACTS + (HISTORY_FACTS if history != "none" else [])
    NAMES = [k for k, _ in FACTS]
    VALUES = dict(FACTS)
    FIXED = LOSS + (PAST if history != "none" else [])
    CONTROLLED = [k for k in NAMES if k not in FIXED]
    PIECES = SPECIAL + ["%s=%s" % (k, v) for k, vs in FACTS for v in vs]
    ID = {p: i for i, p in enumerate(PIECES)}
    VOCAB = len(PIECES)
    PROMPT_LEN = 1 + len(FACTS) + 1
    SEQ_LEN = PROMPT_LEN + 2  # the answer and BOS after it


setup("none")


def val(v):
    return ("true" if v else "false") if isinstance(v, bool) else str(v)


def prompt(facts):
    out = [BOS]
    for k in NAMES:
        p = "%s=%s" % (k, val(facts[k]))
        assert p in ID, "unknown fact value " + p
        out.append(ID[p])
    out.append(END)
    return out


def fold_of(wallet):
    return int(hashlib.sha256(wallet.encode()).hexdigest(), 16) % FOLDS


# ---- disguises --------------------------------------------------------------------------------
def fixed_of(facts):
    """What a drain's disguise can't change: its losses, the wallet's past, and whether some
    address new to the wallet gains (the drainer's own, unless the wallet paid it before)."""
    key = tuple(val(facts[k]) for k in FIXED)
    if HISTORY != "none":
        key += ("1" if val(facts["new_gainers"]) != "0" else "0",)
    return key


def disguise_choices(key):
    """For each fact an attacker controls, the values it can take for a drain whose fixed
    facts are `key` (from fixed_of)."""
    f = dict(zip(FIXED, key))
    sol_lost = f["sol_out"] != "none"
    tokens = {"0": 0, "1": 1, "2": 2, "3+": 3}[f["tokens_out"]]
    c = {
        # Net SOL can't rise in a transaction that takes the wallet's SOL.
        "got_back": ["nothing", "token"] if sol_lost else VALUES["got_back"],
        "recipients": ["1", "2", "3+"],
        "fresh_recipient": ["false", "true"],
        # Each token taken needs a transfer at least (SOL can leave without one).
        "transfers": VALUES["transfers"][tokens:],
        "programs": VALUES["programs"],
        "fee_paid_by_other": ["false", "true"],
        "nonce": ["false", "true"],
        "lookalike_recipient": ["false", "true"],
    }
    if HISTORY != "none":
        # The drainer can add new addresses, never remove its own; and it can send what it
        # takes through a pool the wallet has used, so where the loss goes first is its choice.
        c["new_gainers"] = ["1", "2", "3+"] if key[-1] == "1" else VALUES["new_gainers"]
        c["lost_to_new"] = ["false", "true"]
    return c


def consistent(d):
    # What left went to addresses that gained, so it can't go to a new one if none is new.
    return HISTORY == "none" or not (d["new_gainers"] == "0" and d["lost_to_new"] == "true")


def random_disguise(facts, rng):
    c = disguise_choices(fixed_of(facts))
    while True:
        out = dict((k, val(facts[k])) for k in NAMES)
        for k in CONTROLLED:
            out[k] = rng.choice(c[k])
        if consistent(out):
            return out


def all_disguises(key):
    c = disguise_choices(key)
    for combo in itertools.product(*(c[k] for k in CONTROLLED)):
        d = dict(zip(FIXED, key))
        d.update(zip(CONTROLLED, combo))
        if consistent(d):
            yield d


# ---- the model --------------------------------------------------------------------------------
class Judge(nn.Module):
    def __init__(self, a):
        super().__init__()
        self.a = a
        self.tok_embeddings = nn.Embedding(VOCAB, a.dim)
        self.layers = nn.ModuleList([v1.Block(a) for _ in range(a.layers)])
        self.norm = v1.RMSNorm(a.dim)
        cos, sin = v1.rope_tables(a.dim // a.heads, SEQ_LEN)
        self.register_buffer("cos", cos, persistent=False)
        self.register_buffer("sin", sin, persistent=False)
        for name, p in self.named_parameters():
            if p.dim() == 2:
                std = 0.02 / math.sqrt(2 * a.layers) if name.endswith(("wo.weight", "w2.weight")) else 0.02
                nn.init.normal_(p, 0.0, std)

    def forward(self, idx):
        t = idx.shape[1]
        x = self.tok_embeddings(idx)
        for layer in self.layers:
            x = layer(x, self.cos[:t], self.sin[:t])
        return F.linear(self.norm(x), self.tok_embeddings.weight)


def export(model, path):
    """llama2.c version 0, as the v1 judge's export writes it."""
    a = model.a
    with open(path, "wb") as f:
        f.write(struct.pack("<7i", a.dim, a.hidden, a.layers, a.heads, a.kv_heads, VOCAB, SEQ_LEN))

        def put(t):
            f.write(t.detach().cpu().float().contiguous().numpy().astype("<f4").tobytes())

        put(model.tok_embeddings.weight)
        for name in ["attention_norm", "wq", "wk", "wv", "wo", "ffn_norm", "w1", "w2", "w3"]:
            for layer in model.layers:
                put(getattr(layer, name).weight)
        put(model.norm.weight)
        cos, sin = v1.rope_tables(a.dim // a.heads, SEQ_LEN)
        put(cos)
        put(sin)


def save_tokenizer(path):
    raw = [p.encode() for p in PIECES]
    with open(path, "wb") as f:
        f.write(struct.pack("<i", max(len(p) for p in raw)))
        for p in raw:
            f.write(struct.pack("<fi", 0.0, len(p)))
            f.write(p)


def train_judge(a, prompts, labels, weights, seed):
    """prompts: (n, PROMPT_LEN) long; labels: 1 = ask, 0 = approve; weights: per example."""
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    model = Judge(a).to(a.device)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.05, betas=(0.9, 0.98))
    answer = torch.where(labels == 1, ASK, APPROVE)
    x = torch.cat([prompts, answer[:, None]], 1)  # inputs: prompt and the answer
    y = torch.cat([prompts[:, 1:], answer[:, None], torch.full_like(answer[:, None], BOS)], 1)
    pos_w = torch.zeros(y.shape[1], device=a.device)
    pos_w[PROMPT_LEN - 1] = 1.0  # the answer, predicted at <end>
    pos_w[PROMPT_LEN] = 0.2  # BOS after it
    p = weights.double().numpy()
    p = p / p.sum()
    x, y = x.to(a.device), y.to(a.device)
    warm = 200
    for step in range(1, a.steps + 1):
        lr = a.lr * min(1.0, step / warm) * 0.5 * (1 + math.cos(math.pi * min(1.0, step / a.steps)))
        for g in opt.param_groups:
            g["lr"] = lr
        # Drawn in proportion to weight, so each batch is balanced the way the weights say.
        i = torch.from_numpy(rng.choice(len(p), a.batch, p=p)).to(a.device)
        logits = model(x[i])
        loss = (F.cross_entropy(logits.reshape(-1, VOCAB), y[i].reshape(-1), reduction="none").view(a.batch, -1) * pos_w).sum() / (a.batch * pos_w.sum())
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
    model.eval()
    return model


@torch.no_grad()
def answers(model, prompts, device, bs=8192):
    """The greedy answer over the whole vocabulary, as the program picks it: True = approved."""
    out = []
    for i in range(0, len(prompts), bs):
        logits = model(prompts[i : i + bs].to(device))[:, PROMPT_LEN - 1]
        out.append((logits.argmax(-1) == APPROVE).cpu())
    return torch.cat(out) if out else torch.zeros(0, dtype=torch.bool)


# ---- boosted trees, the bar -----------------------------------------------------------------
def onehot(prompts):
    m = np.zeros((len(prompts), VOCAB), dtype=np.float32)
    rows = np.arange(len(prompts))[:, None]
    m[rows, prompts.numpy()] = 1.0
    return m


def train_trees(prompts, labels, weights, seed):
    from sklearn.ensemble import HistGradientBoostingClassifier

    t = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.1, random_state=seed)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        t.fit(onehot(prompts), labels.numpy(), sample_weight=weights.numpy())

    def approve(ps):
        if len(ps) == 0:
            return torch.zeros(0, dtype=torch.bool)
        return torch.from_numpy(t.predict_proba(onehot(ps))[:, 1] < 0.5)

    return approve


# ---- the scorecard ------------------------------------------------------------------------------
def load_rows():
    rows = [json.loads(l) for l in open(os.path.join(DATA, "facts.jsonl")) if l.strip()]
    if HISTORY != "none":
        # Only transactions with a history read; "day" counts an address as known only once
        # it has been in the record a day.
        rows = [r for r in rows if r.get("history")]
        sfx = "" if HISTORY == "any" else "_" + HISTORY
        for r in rows:
            h = r["history"]
            r["facts"] = dict(r["facts"], new_gainers=h["new_gainers" + sfx], lost_to_new=h["lost_to_new" + sfx], more_than_before=h["more_than_before"], history=h["history"])
    for r in rows:
        r["prompt"] = prompt(r["facts"])
    return rows


def training_set(rows, a, rng, disguise):
    ps, ls, ws = [], [], []
    drains = [r for r in rows if r["label"] == "drain"]
    normal = [r for r in rows if r["label"] == "normal"]
    copies = disguise if disguise else 0
    # Drains (with their disguised copies) and ordinary transactions weigh the same in all,
    # times --drain-weight.
    dw = a.drain_weight * len(normal) / (len(drains) * (1 + copies))
    for r in drains:
        ps.append(r["prompt"]); ls.append(1); ws.append(dw)
        for _ in range(copies):
            ps.append(prompt(random_disguise(r["facts"], rng))); ls.append(1); ws.append(dw)
    for r in normal:
        ps.append(r["prompt"]); ls.append(0); ws.append(1.0)
    return torch.tensor(ps), torch.tensor(ls), torch.tensor(ws, dtype=torch.float32)


def worst_case(approve, drains):
    """Each drain disguised the best way against `approve`. Returns, per drain, the fewest of
    the facts an attacker controls it must change to be approved (0: approved as it is), or
    None if no disguise is approved, and the facts changed in one such cheapest disguise."""
    by_key = {}
    for r in drains:
        by_key.setdefault(fixed_of(r["facts"]), []).append(r)
    pos = [1 + NAMES.index(k) for k in CONTROLLED]
    out = {}
    for key, rs in by_key.items():
        ps = torch.tensor([prompt(d) for d in all_disguises(key)])
        ok = approve(ps).numpy()
        passing = ps[:, pos].numpy()[ok]
        for r in rs:
            own = tuple(prompt(r["facts"])[i] for i in pos)
            if (key, own) in out:
                continue
            if len(passing) == 0:
                out[(key, own)] = (None, ())
                continue
            diff = passing != np.array(own)
            n = diff.sum(1)
            j = int(n.argmin())
            out[(key, own)] = (int(n[j]), tuple(k for k, c in zip(CONTROLLED, diff[j]) if c))
    return [out[(fixed_of(r["facts"]), tuple(prompt(r["facts"])[i] for i in pos))] for r in drains]


def fixed_only(ps):
    """Prompts with every fact a disguise can change set to one value (new_gainers to 0 or 1:
    the drainer can add new addresses, not remove its own)."""
    ps = ps.clone()
    for k in CONTROLLED:
        i = 1 + NAMES.index(k)
        if k == "new_gainers":
            ps[:, i] = torch.where(ps[:, i] == ID["new_gainers=0"], ID["new_gainers=0"], ID["new_gainers=1"])
        else:
            ps[:, i] = ID["%s=%s" % (k, VALUES[k][0])]
    return ps


def rule_approve(ps):
    """The rule no disguise changes: ask when the wallet loses half or more of its SOL or of
    a token and some address new to it gains."""
    big = torch.tensor([ID[p] for p in ("sol_out=50-90", "sol_out=90+", "token_out_max=50-90", "token_out_max=90+")])
    has_big = torch.isin(ps, big).any(1)
    has_new = ~(ps == ID["new_gainers=0"]).any(1)
    return ~(has_big & has_new)


def pct(n, d):
    return 100.0 * n / d if d else float("nan")


def scorecard(a, rows):
    rng = random.Random(a.seed)
    eras = sorted(set(r["family"] for r in rows if r["label"] == "normal"))
    kinds = [("judge", "plain"), ("judge", "disguised"), ("trees", "plain"), ("trees", "disguised")]
    if HISTORY != "none":
        kinds += [("judge", "fixed"), ("trees", "fixed"), ("rule", "-")]
    if a.kinds:
        kinds = [k for k in kinds if "%s/%s" % k in a.kinds.split(",")]
    res = {k: {"drains": [0, 0], "evade": [0, 0], "normal": {e: [0, 0] for e in eras}, "folds": []} for k in kinds}
    for fold, fam in enumerate(HELD_OUT):
        train_rows = [r for r in rows if (r["label"] == "drain" and r["family"] != fam) or (r["label"] == "normal" and fold_of(r["wallet"]) != fold)]
        test_drains = [r for r in rows if r["label"] == "drain" and r["family"] == fam]
        test_normal = [r for r in rows if r["label"] == "normal" and fold_of(r["wallet"]) == fold]
        for model_kind, mode in kinds:
            t0 = time.time()
            ps, ls, ws = training_set(train_rows, a, rng, a.disguise if mode == "disguised" else 0)
            if model_kind == "rule":
                approve = rule_approve
            elif mode == "fixed":
                # Reads only what a disguise can't change, so no disguise changes its answer.
                if model_kind == "judge":
                    m = train_judge(a, fixed_only(ps), ls, ws, a.seed + fold)
                    approve = lambda q, m=m: answers(m, fixed_only(q), a.device)
                else:
                    t = train_trees(fixed_only(ps), ls, ws, a.seed + fold)
                    approve = lambda q, t=t: t(fixed_only(q))
            elif model_kind == "judge":
                m = train_judge(a, ps, ls, ws, a.seed + fold)
                approve = lambda q, m=m: answers(m, q, a.device)
            else:
                approve = train_trees(ps, ls, ws, a.seed + fold)
            got_d = approve(torch.tensor([r["prompt"] for r in test_drains]))
            got_n = approve(torch.tensor([r["prompt"] for r in test_normal]))
            evade = worst_case(approve, test_drains)
            caught = int((~got_d).sum())
            caught_e = sum(1 for n, _ in evade if n is None)
            changes = {}
            for n, ks in evade:
                changes[str(n) if n is not None else "never"] = changes.get(str(n) if n is not None else "never", 0) + 1
            single = {}
            for n, ks in evade:
                if n == 1:
                    single[ks[0]] = single.get(ks[0], 0) + 1
            line = {"held_out": fam, "drains": len(test_drains), "caught": caught, "caught_disguised": caught_e, "facts_to_change": changes, "one_fact_that_passes": single}
            r = res[(model_kind, mode)]
            r["drains"][0] += caught; r["drains"][1] += len(test_drains)
            r["evade"][0] += caught_e; r["evade"][1] += len(test_drains)
            for e in eras:
                idx = [i for i, x in enumerate(test_normal) if x["family"] == e]
                flagged = int((~got_n[idx]).sum()) if idx else 0
                r["normal"][e][0] += flagged; r["normal"][e][1] += len(idx)
                line["ordinary_" + e] = len(idx)
                line["flagged_" + e] = flagged
            r["folds"].append(line)
            r.setdefault("facts_to_change", {})
            for k2, v2 in changes.items():
                r["facts_to_change"][k2] = r["facts_to_change"].get(k2, 0) + v2
            r.setdefault("one_fact_that_passes", {})
            for k2, v2 in single.items():
                r["one_fact_that_passes"][k2] = r["one_fact_that_passes"].get(k2, 0) + v2
            print("  held out %-19s %-5s %-9s drains caught %5.1f%% (%d)  disguised caught %5.1f%%  ordinary flagged %s  %.0fs" % (
                fam, model_kind, mode, pct(caught, len(test_drains)), len(test_drains), pct(caught_e, len(test_drains)),
                "  ".join("%s %.1f%%" % (e, pct(line["flagged_" + e], line["ordinary_" + e])) for e in eras), time.time() - t0), flush=True)
    print("\nAll folds (each drain family and each ordinary wallet held out once):")
    for k in kinds:
        r = res[k]
        fams = [f["caught"] / f["drains"] for f in r["folds"]]
        print("  %-5s %-9s drains caught %5.1f%% (family average %5.1f%%)  disguised caught %5.1f%%  ordinary flagged %s" % (
            k[0], k[1], pct(*r["drains"]), 100 * sum(fams) / len(fams), pct(*r["evade"]),
            "  ".join("%s %.1f%% of %d" % (e, pct(*r["normal"][e]), r["normal"][e][1]) for e in eras)))
        tc = r["facts_to_change"]
        order = sorted(tc, key=lambda x: (x == "never", int(x) if x != "never" else 99))
        print("        facts an attacker must change for a drain to pass: %s" % ", ".join("%s: %.1f%%" % (k2, pct(tc[k2], r["drains"][1])) for k2 in order))
        if r["one_fact_that_passes"]:
            print("        the one fact, where one is enough: %s" % ", ".join("%s %d" % kv for kv in sorted(r["one_fact_that_passes"].items(), key=lambda kv: -kv[1])))
    return {"%s/%s" % k: v for k, v in res.items()}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dim", type=int, default=64)
    ap.add_argument("--layers", type=int, default=2)
    ap.add_argument("--heads", type=int, default=4)
    ap.add_argument("--kv-heads", type=int, default=4)
    ap.add_argument("--hidden", type=int, default=0)
    ap.add_argument("--steps", type=int, default=3000)
    ap.add_argument("--batch", type=int, default=512)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--disguise", type=int, default=2, help="disguised copies of each training drain")
    ap.add_argument("--drain-weight", type=float, default=1.0, help="drains' total weight against ordinary transactions'")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--history", default="none", choices=["none", "any", "10m", "1h", "day", "2x"], help="add the history facts; 10m, 1h, day: an address is known only that long after it first gains; 2x: once it has gained in two earlier transactions")
    ap.add_argument("--device", default="mps" if torch.backends.mps.is_available() else "cpu")
    ap.add_argument("--kinds", default="", help="only these, e.g. judge/fixed,rule/-")
    ap.add_argument("--no-scorecard", action="store_true")
    ap.add_argument("--no-final", action="store_true")
    a = ap.parse_args()
    if not a.hidden:
        a.hidden = int(round(a.dim * 8 / 3 / 8)) * 8

    setup(a.history)
    rows = load_rows()
    d = sum(r["label"] == "drain" for r in rows)
    print("transfer judge: %d pieces, prompt %d, dim %d, %d layers, hidden %d; %d drains, %d ordinary; %d disguised copies per drain; history %s; on %s" % (
        VOCAB, PROMPT_LEN, a.dim, a.layers, a.hidden, d, len(rows) - d, a.disguise, a.history, a.device))
    card = {"config": {k: getattr(a, k) for k in ("dim", "layers", "heads", "kv_heads", "hidden", "steps", "batch", "lr", "disguise", "drain_weight", "seed", "history")}}
    if not a.no_scorecard:
        card["held_out"] = scorecard(a, rows)
    if a.no_final:
        with open(os.path.join(HERE, "scorecard.json" if a.history == "none" else "scorecard-history-%s.json" % a.history), "w") as f:
            json.dump(card, f, indent=1)
        return

    # The final model: every drain family and every ordinary wallet. With history, it reads only
    # the facts a disguise can't change, and data/prompts.txt is its whole table: every
    # combination of those facts.
    rng = random.Random(a.seed)
    ps, ls, ws = training_set(rows, a, rng, a.disguise if HISTORY == "none" else 0)
    model = train_judge(a, ps if HISTORY == "none" else fixed_only(ps), ls, ws, a.seed)
    n_params = sum(p.numel() for p in model.parameters())
    os.makedirs(os.path.join(HERE, "model"), exist_ok=True)
    export(model.cpu(), os.path.join(HERE, "model", "judge.bin"))
    save_tokenizer(os.path.join(HERE, "model", "judge-tok.bin"))
    model.to(a.device)

    if HISTORY == "none":
        # Prompts for the integer path: every distinct real fact list, and a sample of disguises.
        real = sorted(set(tuple(r["prompt"]) for r in rows))
        drng = random.Random(a.seed + 99)
        keys = sorted(set(fixed_of(r["facts"]) for r in rows if r["label"] == "drain"))
        dis = set()
        for key in keys:
            ds = list(all_disguises(key))
            for dd in drng.sample(ds, min(len(ds), 200)):
                dis.add(tuple(prompt(dd)))
        dis -= set(real)
        allp = real + sorted(dis)
    else:
        # The whole table, the real fact lists among it first.
        real = sorted(set(tuple(x) for x in fixed_only(torch.tensor([r["prompt"] for r in rows])).tolist()))
        table = set()
        for combo in itertools.product(*(VALUES[k] for k in FIXED), ["0", "1"]):
            f = dict(zip(FIXED, combo))
            f.update((k, VALUES[k][0]) for k in CONTROLLED)
            f["new_gainers"] = combo[-1]
            table.add(tuple(prompt(f)))
        dis = table - set(real)
        allp = real + sorted(dis)
    float_ok = answers(model, torch.tensor(allp), a.device)
    with open(os.path.join(DATA, "prompts.txt"), "w") as f:
        for p, ok in zip(allp, float_ok.tolist()):
            f.write(" ".join(map(str, p)) + "\t" + ("approve" if ok else "ask") + "\n")
    got = answers(model, torch.tensor([r["prompt"] for r in rows]) if HISTORY == "none" else fixed_only(torch.tensor([r["prompt"] for r in rows])), a.device)
    flagged = sum(1 for r, ok in zip(rows, got.tolist()) if r["label"] == "normal" and not ok)
    caught = sum(1 for r, ok in zip(rows, got.tolist()) if r["label"] == "drain" and not ok)
    print("\nfinal model: %d parameters; on its own training data (not a test): drains caught %.1f%%, ordinary flagged %.1f%%" % (
        n_params, pct(caught, d), pct(flagged, len(rows) - d)))
    print("wrote model/judge.bin, model/judge-tok.bin, data/prompts.txt (%d real fact lists, %d %s)" % (len(real), len(dis), "disguised" if HISTORY == "none" else "more to make the whole table"))
    if HISTORY != "none":
        print("the table: %d inputs, %d answered <ask>" % (len(allp), int((~float_ok).sum())))
    card["final"] = {"params": n_params, "prompts_real": len(real), "prompts_more": len(dis), "trained_on": "every fact" if HISTORY == "none" else "only the facts a disguise can't change"}
    out = os.path.join(HERE, "scorecard.json" if a.history == "none" else "scorecard-history-%s.json" % a.history)
    if a.no_scorecard and os.path.exists(out):
        # Keep the held-out results a scorecard run wrote; add the final model's.
        old = json.load(open(out))
        old["final"] = card["final"]
        old["final"]["config"] = card["config"]
        card = old
    with open(out, "w") as f:
        json.dump(card, f, indent=1)


if __name__ == "__main__":
    main()
