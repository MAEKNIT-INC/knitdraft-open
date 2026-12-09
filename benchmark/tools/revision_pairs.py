#!/usr/bin/env python3
"""Build next-version pairs from the staged swatch benchmark and summarize how much experts change.

Reads staging_PRIVATE/records.jsonl and the scrubbed programs; writes
staging_PRIVATE/revision_pairs.jsonl (one line per consecutive version pair) and prints summary statistics.
Lines are compared after removing SINTRAL line numbers and the header line.
"""
import difflib, json, os, re, statistics
ROOT = os.path.join(os.path.dirname(__file__), "..", "staging_PRIVATE")

def body(path):
    out = []
    for i, line in enumerate(open(path, encoding="latin-1").read().splitlines()):
        if i == 0:
            continue
        out.append(re.sub(r"^\s*\d+\s+", "", line).rstrip())
    return out

pairs, changed, frac, np_changes = [], [], [], 0
with open(os.path.join(ROOT, "revision_pairs.jsonl"), "w") as fo:
    for line in open(os.path.join(ROOT, "records.jsonl")):
        r = json.loads(line)
        vs = r["versions"]
        for a, b in zip(vs, vs[1:]):
            A, B = body(os.path.join(ROOT, a["file"])), body(os.path.join(ROOT, b["file"]))
            sm = difflib.SequenceMatcher(None, A, B, autojunk=False)
            ch = sum(max(i2 - i1, j2 - j1) for op, i1, i2, j1, j2 in sm.get_opcodes() if op != "equal")
            np_touched = any(re.match(r"C NP\d+=", x) for op, i1, i2, j1, j2 in sm.get_opcodes() if op != "equal" for x in A[i1:i2] + B[j1:j2])
            np_changes += np_touched
            changed.append(ch); frac.append(ch / max(len(A), 1))
            rec = {"record": r["id"], "gauge": r["gauge"], "from": a["file"], "to": b["file"],
                   "changed_lines": ch, "from_lines": len(A), "stitch_settings_changed": np_touched}
            fo.write(json.dumps(rec) + "\n"); pairs.append(rec)
print(json.dumps({
    "revision_pairs": len(pairs),
    "records_with_chains": len({p["record"] for p in pairs}),
    "median_changed_lines": statistics.median(changed),
    "median_share_of_program_changed": round(statistics.median(frac), 3),
    "pairs_changing_stitch_length_settings": np_changes,
    "share_pairs_changing_stitch_length_settings": round(np_changes / len(pairs), 3),
}))
