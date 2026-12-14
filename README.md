# KnitDraft

Tools and data for teaching AI systems to program industrial flat-knitting machines from the work of expert programmers.

Every new knitted style needs a machine program. Programmers write it from the garment's measurements and the stitch density measured on a knitted swatch, then revise it after each sample until the fabric comes out right. Very little of this work is public. This repository releases part of it.

## What is here

**`packages/garment-measure`** reads garment pattern files (DXF, as exported by Style3D), finds the panels, and generates the points of measure from the geometry: body widths where the outline changes direction, panel height, neckline and sleeve openings, fold depth, and sloped seams split into vertical and horizontal parts. It converts measurements to needle and row counts at a given stitch density and writes DXF with the measurements drawn in. On its reference garment it reproduces all 50 measurements a human specialist took, each within 1/32 inch. TypeScript, 88 tests.

**`packages/swatch-baseline`** is a simple drafting baseline for the swatch benchmark. It drafts each program by retrieving the closest earlier program (same gauge, nearest measured density) and scores the draft against the program the expert accepted.

**The KnitDraft Swatch Benchmark** ([doi.org/10.5281/zenodo.25028136](https://doi.org/10.5281/zenodo.25028136)) holds 158 Stoll SINTRAL programs from 102 production swatches, each paired with its measured stitch density, plus 56 expert revisions between versions. See `benchmark/README.md`.

**`benchmark/correction_logs/FORMAT.md`** describes the format for logs that pair a drafting agent's program with the version an expert approved. The two folders under `examples_SYNTHETIC` show the format and contain no real data.

## Quick start

```bash
cd packages/garment-measure && npm install && npm test
python3 packages/swatch-baseline/baseline_retrieval.py path/to/knitdraft-swatch-v0.1
```

## Links

- Benchmark data: https://doi.org/10.5281/zenodo.25028136
- This code, archived: https://doi.org/10.5281/zenodo.25028145
- Technical report: https://arxiv.org/abs/2612.17594

## Citation

Islam, M. (2026). KnitDraft Swatch Benchmark v0.1. MAEKNIT, Inc. Zenodo. https://doi.org/10.5281/zenodo.25028136

Islam, M. (2026). KnitDraft Open v0.1.0. MAEKNIT, Inc. Zenodo. https://doi.org/10.5281/zenodo.25028145

Islam, M. (2026). KnitDraft: A Benchmark of Expert Revisions for Learning Industrial Knitting-Machine Programming. arXiv:2612.17594. https://arxiv.org/abs/2612.17594

## License

Code is Apache-2.0. Data is CC BY 4.0. Copyright 2026 MAEKNIT, Inc. See `NOTICE`.

## Contact

Mahimul Islam, MAEKNIT, Inc.
