#!/usr/bin/env python3
"""Validate correction-log folders before release. Rejects synthetic examples and missing fields."""
import json, os, sys
REQ = ["id", "captured", "task_type", "gauge", "machine_family", "outcome", "review_minutes", "correction_categories", "synthetic"]
OUTCOMES = {"accepted_unchanged", "corrected", "rewritten"}
root = sys.argv[1] if len(sys.argv) > 1 else "correction_logs"
errors, ok = [], 0
for dirpath, dirs, files in os.walk(root):
    if "task.json" not in files:
        continue
    if "examples_SYNTHETIC" in dirpath:
        continue
    t = json.load(open(os.path.join(dirpath, "task.json")))
    for k in REQ:
        if k not in t: errors.append(f"{dirpath}: missing {k}")
    if t.get("synthetic") is not False: errors.append(f"{dirpath}: synthetic must be false for release")
    if t.get("outcome") not in OUTCOMES: errors.append(f"{dirpath}: bad outcome {t.get('outcome')}")
    for f in ("draft.sin", "accepted.sin"):
        if f not in files: errors.append(f"{dirpath}: missing {f}")
    ok += 1
print(f"checked {ok} real logs, {len(errors)} problems"); [print(" -", e) for e in errors]
sys.exit(1 if errors or ok == 0 else 0)
