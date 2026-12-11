# KnitDraft Swatch Benchmark

The data is published on Zenodo (https://doi.org/10.5281/zenodo.25028136) as `knitdraft-swatch-v0.1.zip`. Its `DATASHEET.md` describes what is in it, how it was collected, what was removed, and its limits.

Short version: 102 swatch records from a U.S. knitwear development facility, 158 Stoll SINTRAL programs, all written by one expert programmer, the stitch density measured on each knitted swatch, and 56 consecutive revisions between program versions.

## Tools in this folder

- `tools/revision_pairs.py` lists consecutive program versions and counts how many lines and stitch-length settings changed.
- `tools/validate_correction_logs.py` checks correction-log folders before they are added to a release, and refuses any folder marked synthetic.

## First numbers

| Measure | Value |
|---|---|
| Median lines changed per revision | 147 (about half of a program) |
| Revisions that change a stitch-length setting | 55% |
| Retrieval baseline, lines matching the accepted program | 33% (median) |
| Retrieval baseline, stitch-length settings matching | 27% |
| Expert's previous version, lines matching | 69% |
| Expert's previous version, stitch-length settings matching | 100% |
