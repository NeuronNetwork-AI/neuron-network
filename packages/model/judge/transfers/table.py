"""The transfer judge's whole answer table, for the check program to read.

The judge trained with `train.py --history 2x` reads seven facts a drainer can't change, so
it has 13,824 possible inputs. This asks the judge about every one on the integer path the
chain runs (`neuron-llm judge-verdicts`) and writes one bit per input, set where it answers
anything but <approve>, to programs/neuron_check/src/judge_table.bin (1,728 bytes).

    python3 packages/model/judge/transfers/table.py           # writes the table, prints its hashes
    python3 packages/model/judge/transfers/table.py --check   # only compares with the table there

Input i, in the order the program computes it (programs/neuron_check/src/judge.rs):

    i = ((((((sol_out * 4 + tokens_out) * 6 + token_out_max) * 3 + tokens_emptied)
           * 4 + more_than_before) * 4 + history) * 2 + new_address)

each fact being the index of its value in train.py's lists, and new_address 1 when an
address new to the wallet gains anything. Bit i is byte i / 8, bit i % 8 (lowest first).
"""

import argparse
import hashlib
import importlib.util
import itertools
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
OUT = os.path.join(REPO, "programs", "neuron_check", "src", "judge_table.bin")

_spec = importlib.util.spec_from_file_location("transfer_train", os.path.join(HERE, "train.py"))
t = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(t)

ORDER = ["sol_out", "tokens_out", "token_out_max", "tokens_emptied", "more_than_before", "history"]


def inputs():
    """Every input, in table order, as the prompt the judge reads."""
    t.setup("2x")
    assert t.FIXED == ORDER, t.FIXED
    for combo in itertools.product(*(t.VALUES[k] for k in ORDER), ["0", "1"]):
        f = dict(zip(ORDER, combo))
        # What a disguise can change is set to one value, as the judge was trained.
        f.update((k, t.VALUES[k][0]) for k in t.CONTROLLED)
        f["new_gainers"] = combo[-1]
        yield t.prompt(f)


def sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    prompts = list(inputs())
    assert len(prompts) == 6 * 4 * 6 * 3 * 4 * 4 * 2
    path = os.path.join(HERE, "data", "table-prompts.txt")
    with open(path, "w") as f:
        for p in prompts:
            f.write(" ".join(map(str, p)) + "\n")
    cli = os.path.join(REPO, "packages", "model", "target", "release", "neuron-llm")
    out = subprocess.run(
        [cli, "judge-verdicts", "--ckpt", "judge/transfers/model/judge.bin", "--tok", "judge/transfers/model/judge-tok.bin", "--prompts", path],
        check=True, capture_output=True, text=True,
    ).stdout.split("\n")
    rows = [l.split() for l in out if l.strip()]
    assert len(rows) == len(prompts)
    table = bytearray(len(prompts) // 8)
    asks = same = 0
    for i, (integer, flt, _) in enumerate(rows):
        ask = int(integer) != t.APPROVE
        asks += ask
        same += (int(integer) == t.APPROVE) == (int(flt) == t.APPROVE)
        if ask:
            table[i // 8] |= 1 << (i % 8)
    print("%d inputs: %d answered ask on the integer path; float gives the same answer on %d" % (len(prompts), asks, same))
    print("model sha256 %s" % sha(os.path.join(HERE, "model", "judge.bin")))
    print("tokenizer sha256 %s" % sha(os.path.join(HERE, "model", "judge-tok.bin")))
    print("table sha256 %s" % hashlib.sha256(bytes(table)).hexdigest())
    if a.check:
        ok = os.path.exists(OUT) and open(OUT, "rb").read() == bytes(table)
        print("the table in the program %s" % ("matches" if ok else "DIFFERS"))
        sys.exit(0 if ok else 1)
    with open(OUT, "wb") as f:
        f.write(table)
    print("wrote", OUT)


if __name__ == "__main__":
    main()
