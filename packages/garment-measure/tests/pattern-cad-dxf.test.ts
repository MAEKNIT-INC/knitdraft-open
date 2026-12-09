import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { panelToDxf, panelsToDxf } from "../src/pattern-cad-dxf"
import { applyCadEntityDeletions, parseDxfDocument } from "../src/pattern-cad-kernel"

const source = parseDxfDocument(readFileSync("tests/fixtures/mock-neck-top-all-panels.dxf", "utf8"), 0)
const withoutIds = <T extends { id: string }>(items: T[]) => items.map(({ id, ...item }) => item)

describe("DXF blank separator handling", () => {
  const stableDocument = (document: ReturnType<typeof parseDxfDocument>) => ({
    ...document,
    panels: document.panels.map(panel => ({
      ...panel,
      entities: withoutIds(panel.entities),
      texts: withoutIds(panel.texts),
    })),
  })

  it("ignores blank and whitespace separator lines before panel geometry", () => {
    const clean = panelsToDxf(source.panels)
    const withSeparators = "\r\n  \r\n" + clean.replaceAll("0\r\nPOLYLINE", "\r\n \t\r\n0\r\nPOLYLINE")
    const result = parseDxfDocument(withSeparators, 0)
    expect(stableDocument(result)).toEqual(stableDocument(parseDxfDocument(clean, 0)))
  })

  it("preserves empty values while skipping separators with LF line endings", () => {
    const clean = panelToDxf(source.panels[0]).replaceAll("\r\n", "\n")
    expect(clean).toContain("1\n\n0\nPOLYLINE")
    const withSeparator = clean.replace("1\n\n0\nPOLYLINE", "1\n\n\n0\nPOLYLINE")
    const result = parseDxfDocument(withSeparator, 0)
    expect(stableDocument(result)).toEqual(stableDocument(parseDxfDocument(clean, 0)))
    expect(result.panels).toHaveLength(1)
  })
})

describe("single panel DXF export", () => {
  it("exports only the selected panel, preserving geometry, layers, text and size", () => {
    expect(source.panels.length).toBeGreaterThan(1)
    const selected = source.panels[1]
    const dxf = panelToDxf(selected)
    const result = parseDxfDocument(dxf, 0)
    expect(result.panels).toHaveLength(1)
    expect(withoutIds(result.panels[0].entities)).toEqual(withoutIds(selected.entities))
    expect(withoutIds(result.panels[0].texts)).toEqual(withoutIds(selected.texts))
    expect(result.panels[0].bounds).toEqual(selected.bounds)
    expect(dxf).toContain("$INSUNITS\r\n70\r\n1\r\n")
    expect(dxf).toContain("0\r\nINSERT\r\n8\r\n0\r\n2\r\nPANEL")
  })

  it("includes every piece in a grouped panel and respects deleted geometry", () => {
    const selected = source.panels[0]
    const edited = applyCadEntityDeletions(source, [selected.entities[0].id])
    const grouped = { ...edited.panels[0], entities: [...edited.panels[0].entities, ...source.panels[1].entities] }
    const result = parseDxfDocument(panelToDxf(grouped), 0)
    expect(result.panels).toHaveLength(1)
    expect(withoutIds(result.panels[0].entities)).toEqual(withoutIds(grouped.entities))
  })

  it("preserves open and closed paths and rejects invalid coordinates", () => {
    const panel = { ...source.panels[0], texts: [], entities: [
      { id: "open", type: "polyline" as const, closed: false, points: [{ x: -2.5, y: 1 }, { x: 1.25, y: 8 }] },
      { id: "closed", type: "polyline" as const, closed: true, points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 5 }] },
    ] }
    const result = parseDxfDocument(panelToDxf(panel), 0)
    expect(result.panels[0].entities.map(e => e.type === "polyline" && e.closed)).toEqual([false, true])
    panel.entities[0].points[0].x = NaN
    expect(() => panelToDxf(panel)).toThrow("invalid coordinates")
  })
})

describe("panel DXF measurement annotations", () => {
  it("exports dimension lines, overrides, and counts only for the requested panel", () => {
    const panel = source.panels[0]
    const makeRow = (id: string, panelId: string) => ({
      id, label: id, kind: "horizontal" as const, p1: "a", p2: "b", lockedToPanelId: panelId,
      valueIn: 15, dxIn: 10, dyIn: 0, labelOffset: { x: 2, y: 3 }, lineOffsetIn: 1,
      p1Point: { id: "a", label: "a", x: 0, y: 0 }, p2Point: { id: "b", label: "b", x: 10, y: 0 },
    })
    const output = panelToDxf(panel, { measurements: [makeRow("A", panel.id), makeRow("OTHER", source.panels[1].id)], needlesPerInch: 6, rowsPerInch: 8 })
    const parsed = parseDxfDocument(output, 0).panels[0]
    expect(parsed.entities.filter(e => e.layer === "MAEKNIT_MEASUREMENTS").length).toBeGreaterThan(0)
    expect(parsed.texts.map(t => t.text)).toContain("A: 15 in")
    expect(parsed.texts.map(t => t.text)).toContain("(90 Needles, 120 Rows)")
    expect(output).not.toContain("OTHER")
    expect(withoutIds(parsed.entities.filter(e => e.layer !== "MAEKNIT_MEASUREMENTS"))).toEqual(withoutIds(panel.entities))
    expect(panelToDxf(panel)).not.toContain("MAEKNIT_MEASUREMENTS")
    expect(output).toContain("2\r\nMAEKNIT_MEASUREMENTS\r\n70\r\n0\r\n62\r\n1")
  })

  it("exports outline paths and fallback measurement kinds, including inherited panel ownership", () => {
    const panel = source.panels[0]
    const measurements = (["outline", "lshape", "multi", "auto", "straight", "vertical"] as const).map((kind, i) => ({
      id: kind, label: `M${i}`, kind, p1: "a", p2: "b", valueIn: 5, dxIn: 3, dyIn: 4,
      p1Point: { id: "a", label: "a", x: 0, y: 0, lockedToPanelId: panel.id },
      p2Point: { id: "b", label: "b", x: 3, y: 4, lockedToPanelId: panel.id },
      path: [{ x: 0, y: 0 }, { x: 1, y: 3 }, { x: 3, y: 4 }],
    }))
    const parsed = parseDxfDocument(panelToDxf(panel, { measurements, needlesPerInch: 6, rowsPerInch: 8 }), 0).panels[0]
    const texts = parsed.texts.filter(t => t.layer === "MAEKNIT_MEASUREMENTS")
    expect(texts).toHaveLength(12)
    expect(texts.filter(t => t.text.endsWith("5 in"))).toHaveLength(6)
    expect(parsed.entities.some(e => e.layer === "MAEKNIT_MEASUREMENTS" && e.type === "polyline" && e.points.length === 3)).toBe(true)
  })
})


describe("entire DXF export", () => {
  it("round-trips all panels with their geometry, units and original placement", () => {
    const result = parseDxfDocument(panelsToDxf(source.panels), 0)
    expect(result.panels).toHaveLength(source.panels.length)
    for (let i = 0; i < source.panels.length; i++) {
      expect(withoutIds(result.panels[i].entities)).toEqual(withoutIds(source.panels[i].entities))
      expect(withoutIds(result.panels[i].texts)).toEqual(withoutIds(source.panels[i].texts))
      expect(result.panels[i].bounds).toEqual(source.panels[i].bounds)
    }
    expect(result.units).toBe("in")
  })
})
