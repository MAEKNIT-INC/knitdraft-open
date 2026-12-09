import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { generatePanelMeasurements, parseDxfDocument } from "../src/pattern-cad-kernel"
import { panelsToDxf } from "../src/pattern-cad-dxf"

const root = "tests/fixtures/pattern-cad-references"
const catalog = JSON.parse(readFileSync(join(root, "catalog.json"), "utf8")) as {
  schemaVersion: number
  references: Array<{ id: string; sourceSha256: string; humanMeasurementsSha256: string; requiredHumanRows: number }>
}
type HumanMeasurement = { panel: number; label: string; kind: "horizontal" | "vertical"; valueIn: number; start: number; end: number }
const folders = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

describe("permanent CAD reference corpus", () => {
  it("keeps every registered example and registers every reference folder", () => {
    expect(catalog.schemaVersion).toBe(1)
    expect(catalog.references.map(reference => reference.id)).toContain("boucle-crewneck")
    expect(folders).toEqual(catalog.references.map(reference => reference.id).sort())
    expect(new Set(catalog.references.map(reference => reference.id)).size).toBe(catalog.references.length)
  })

  for (const entry of catalog.references) {
    it(`${entry.id}: retains the human baseline and generates every reference span`, () => {
      const directory = join(root, entry.id)
      const reference = JSON.parse(readFileSync(join(directory, "reference.json"), "utf8"))
      expect(reference.id).toBe(entry.id)
      const source = readFileSync(join(directory, reference.sourceDxf))
      const expectedBytes = readFileSync(join(directory, reference.humanMeasurements))
      expect(sha256(source)).toBe(entry.sourceSha256)
      expect(sha256(expectedBytes)).toBe(entry.humanMeasurementsSha256)
      const expected = JSON.parse(expectedBytes.toString("utf8")) as HumanMeasurement[]
      expect(expected).toHaveLength(entry.requiredHumanRows)
      expect(reference.expectedHumanRows).toBe(entry.requiredHumanRows)
      expect(new Set(expected.map(row => row.label)).size).toBe(expected.length)

      // The source may contain human annotations. Remove them before parsing
      // the generator's input so the expected measurements cannot leak in.
      const geometry = parseDxfDocument(panelsToDxf(parseDxfDocument(source.toString("utf8")).panels))
      expect(geometry.panels).toHaveLength(reference.panels.length)
      expect(geometry.panels.flatMap(panel => panel.entities).some(entity => entity.layer === "MAEKNIT_MEASUREMENTS")).toBe(false)
      const generated = geometry.panels.map(generatePanelMeasurements)
      const missing = expected.filter(row => {
        expect(Number.isInteger(row.panel) && row.panel >= 0 && row.panel < generated.length).toBe(true)
        expect(["horizontal", "vertical"]).toContain(row.kind)
        expect([row.start, row.end, row.valueIn].every(Number.isFinite)).toBe(true)
        expect(row.end).toBeGreaterThan(row.start)
        expect(Math.abs(row.end - row.start - row.valueIn)).toBeLessThanOrEqual(1 / 32)
        return !generated[row.panel].some(spec => {
          if (spec.kind !== row.kind) return false
          const values = row.kind === "horizontal" ? [spec.p1.x, spec.p2.x] : [spec.p1.y, spec.p2.y]
          const [start, end] = values.sort((a, b) => a - b)
          return Math.abs(start - row.start) <= 1 / 32 && Math.abs(end - row.end) <= 1 / 32
        })
      })
      expect(missing.map(row => `${reference.panels[row.panel]} / ${row.label}`)).toEqual([])
    })
  }
})
