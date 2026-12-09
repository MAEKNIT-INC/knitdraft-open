# @knitdraft/garment-measure

Generates a garment's points of measure automatically from DXF pattern panels, such as those exported by Style3D, and produces measurements scaled to needles and rows for knitting programmers.

## What it does

- Parses AAMA/ANSI-style garment DXF (blocks, polylines, lines, text) into panels.
- Generates measurements from geometry: body widths at the levels where the outline changes direction (shoulder, armhole, waist, hem), full panel height including bands, neckline and sleeve-crown openings, fold depth, straight edges, and sloped seams split into vertical and horizontal legs.
- Converts measurements to inches or centimeters and to needle and row counts at a given stitch density.
- Exports DXF with measurement callouts.

## Reference test

`tests/fixtures/pattern-cad-references/boucle-crewneck` holds a source DXF and 50 measurements taken by a human specialist. The reference test removes the human annotations, runs the generator, and checks that every human measurement is reproduced on the same panel and axis within 1/32 inch.

## Use

```ts
import { parseDxfDocument, generatePanelMeasurements } from "@knitdraft/garment-measure"
```

Run tests with `npm test`.

## License

Apache-2.0. Copyright 2026 MAEKNIT, Inc. See LICENSE.
