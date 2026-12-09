# Correction-log format

One folder per captured task. Each folder holds the drafting agent's draft, the program the expert accepted, and a `task.json` record.

```
correction_logs/
  KD-CL-0001/
    task.json
    draft.sin       # the agent's draft, exactly as produced
    accepted.sin    # the program the expert approved for the machine
```

## task.json

| Field | Type | Meaning |
|---|---|---|
| `id` | string | `KD-CL-####` |
| `captured` | string | Year and month of the session, `YYYY-MM` |
| `task_type` | string | `swatch` or `garment_component` |
| `gauge` | string | For example `16gg` |
| `machine_family` | string | `stoll` or `shima` |
| `calibration` | object | Same keys as benchmark records (`bodySwatchSpecsX`, `bodyMeasurementX`, ...) |
| `inputs` | object | What the agent was given: measurements, structure, yarn description (no client names) |
| `outcome` | string | `accepted_unchanged`, `corrected`, or `rewritten` |
| `review_minutes` | number | Minutes the expert spent reviewing and correcting |
| `correction_categories` | array | Any of `needle_count`, `course_count`, `shaping`, `stitch_structure`, `stitch_length`, `carrier`, `takedown`, `other` |
| `notes` | string | Optional, expert's comment, scrubbed of client names |
| `synthetic` | boolean | `true` only for the format examples in `examples_SYNTHETIC/`. Real logs must be `false`. |

Run `python3 -I tools/validate_correction_logs.py correction_logs` before release. It rejects any folder marked synthetic, so synthetic examples can never be released as real data.
