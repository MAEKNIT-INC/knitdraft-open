# CAD measurement references

Every registered example must retain all of its human reference spans when the
measurement generator changes. Boucle Crewneck is the first permanent case.

Run the corpus with:

```sh
npx vitest run tests/unit/pattern-cad-reference-corpus.test.ts
```

The corpus also runs with the normal `npm test` command. Deleting a registered
folder, changing a pinned input or baseline, or missing any human reference span
fails the test. Do not regenerate expected measurements from generator output.

Each example has its own folder containing:

- `source.dxf`: the supplied input, preserved as received.
- `human-measurements.json`: independently recorded human targets, including panel,
  label, axis, value and projected endpoint interval.
- `human-result.png`: a visual reference for reviewing feature ownership and layout.
- `reference.json`: panel order, provenance, manual steps and measurement scope.

`catalog.json` registers every folder and pins the source and baseline checksums
and required row count. Future examples are added alongside the existing ones.
Update the catalog when adding a case; never replace an earlier case with a new
garment. Correct an existing baseline only after explicit owner review, preserving
the previous evidence and recording the reason.

Full recordings stay in the external reference media archive. Record the original
filename and SHA-256 in `reference.json`; keep large videos out of Git.

The current comparison requires the same panel, dominant axis and projected
endpoint interval within 1/32 inch. It does not score perpendicular label offsets,
the relevance of extra measurements, or drape simulation. Names, fills, color-table
names and text remain manual. The generator receives geometry without the old
measurement annotation layer.
