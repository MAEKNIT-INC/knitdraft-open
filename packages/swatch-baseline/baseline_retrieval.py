#!/usr/bin/env python3
"""Retrieval baseline for swatch program drafting.

For each benchmark record, draft a program by retrieving the final program of the most similar
EARLIER record: same gauge, nearest measured stitch density when both have it. Score the draft
against the record's own final (expert-accepted) program:
  line_similarity   difflib ratio over program lines (line numbers and header removed)
  np_agreement      share of stitch-length settings (NPn=value) in the accepted program matched exactly
Also reports, for records with revision chains, how close the expert's previous version was to the final.

Usage: python3 -I baseline_retrieval.py <benchmark_dir containing records.jsonl and programs/>
"""
import difflib, json, os, re, statistics, sys

def body(path):
    lines = open(path, encoding="latin-1").read().splitlines()[1:]
    return [re.sub(r"^\s*\d+\s+", "", l).rstrip() for l in lines]

def np_settings(lines):
    out = {}
    for l in lines:
        m = re.match(r"C\s+(NP\d+)=([\d.]+)", l)
        if m: out[m.group(1)] = m.group(2)
    return out

def density(rec):
    c = rec.get("calibration") or {}
    try: return float(c["bodyCalibrationX"]), float(c["bodyCalibrationY"])
    except (KeyError, TypeError, ValueError): return None

def main(root):
    recs = [json.loads(l) for l in open(os.path.join(root, "records.jsonl"))]
    final = {r["id"]: body(os.path.join(root, r["versions"][-1]["file"])) for r in recs}
    sims, nps, prev_sims, prev_nps, used = [], [], [], [], 0
    for r in recs:
        pool = [o for o in recs if o["id"] != r["id"] and o["gauge"] == r["gauge"] and o["created"] <= r["created"]]
        if not pool or not r["gauge"]:
            continue
        d = density(r)
        if d:
            cand = [o for o in pool if density(o)]
            if cand:
                pool = sorted(cand, key=lambda o: abs(density(o)[0] - d[0]) + abs(density(o)[1] - d[1]))
        else:
            pool = sorted(pool, key=lambda o: o["created"], reverse=True)
        draft, target = final[pool[0]["id"]], final[r["id"]]
        sims.append(difflib.SequenceMatcher(None, draft, target, autojunk=False).ratio())
        tn, dn = np_settings(target), np_settings(draft)
        if tn: nps.append(sum(dn.get(k) == v for k, v in tn.items()) / len(tn))
        used += 1
        if len(r["versions"]) > 1:
            prev = body(os.path.join(root, r["versions"][-2]["file"]))
            prev_sims.append(difflib.SequenceMatcher(None, prev, target, autojunk=False).ratio())
            pn = np_settings(prev)
            if tn: prev_nps.append(sum(pn.get(k) == v for k, v in tn.items()) / len(tn))
    print(json.dumps({
        "records_scored": used,
        "retrieval_median_line_similarity": round(statistics.median(sims), 3),
        "retrieval_median_np_agreement": round(statistics.median(nps), 3),
        "expert_previous_version_median_line_similarity": round(statistics.median(prev_sims), 3),
        "expert_previous_version_median_np_agreement": round(statistics.median(prev_nps), 3),
        "records_with_chains": len(prev_sims),
    }, indent=1))

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "../../benchmark/staging_PRIVATE")
