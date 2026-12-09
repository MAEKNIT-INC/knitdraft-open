import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { generatePanelMeasurements, parseDxfDocument, type CadPanel, type GeneratedMeasurementSpec } from "../src/pattern-cad-kernel"
import { panelsToDxf } from "../src/pattern-cad-dxf"
import baseline from "./fixtures/pattern-cad-references/boucle-crewneck/human-measurements.json"

const source = readFileSync("tests/fixtures/pattern-cad-references/boucle-crewneck/source.dxf", "utf8")
const panels = parseDxfDocument(source).panels
const generated = panels.map(generatePanelMeasurements)
const value = (s: GeneratedMeasurementSpec) => s.kind === "vertical" ? Math.abs(s.p2.y-s.p1.y) : Math.abs(s.p2.x-s.p1.x)

describe("reference garment's Boucle Crewneck measurements", () => {
  it("includes the complete physical height with its attached band", () => {
    for (const [panel, height] of [[0, 23.5], [1, 24.25], [2, 28.25]]) {
      expect(generated[panel].some(s => s.kind === "vertical" && Math.abs(value(s)-height) < .002)).toBe(true)
    }
  })

  it("merges collinear sleeve hem vertices before measuring its bottom width", () => {
    const bottom = generated[2].find(s => s.role === "body:bottom-width")!
    expect(value(bottom)).toBeCloseTo(10, 3)
    expect(generated[2].some(s => s.kind === "horizontal" && Math.abs(value(s)-5) < .002)).toBe(false)
  })

  it("finds the upper opening span across a recessed neckline or sleeve crown", () => {
    for (const [panel, width] of [[0, 9], [1, 5.5], [2, 3.75]]) {
      expect(generated[panel].some(s => s.kind === "horizontal" && Math.abs(value(s)-width) < .002)).toBe(true)
    }
  })

  it("keeps the shoulder width at the actual intermediate contour level", () => {
    for (const [panel, width] of [[0, 17], [1, 16]]) {
      expect(generated[panel].some(s => s.kind === "horizontal" && Math.abs(value(s)-width) < .002)).toBe(true)
    }
  })

  it("includes the lower jog in complete armhole runs and preserves shoulder drops", () => {
    for (const [panel, width, drop] of [[0, 7.5, 3.25], [1, 9.25, 4], [2, 6.5, 7.75]]) {
      expect(generated[panel].some(s => s.kind === "horizontal" && Math.abs(value(s)-width) < .002)).toBe(true)
      expect(generated[panel].some(s => s.kind === "vertical" && Math.abs(value(s)-drop) < .002)).toBe(true)
    }
  })

  it("measures fold depth from a real internal construction line", () => {
    expect(generated[3].some(s => s.kind === "vertical" && Math.abs(value(s)-1.5) < .002)).toBe(true)
    const noFold = { ...panels[3], entities: panels[3].entities.filter(e => e.type === "polyline" && e.closed) }
    expect(generatePanelMeasurements(noFold).some(s => s.kind === "vertical" && Math.abs(value(s)-1.5) < .002)).toBe(false)
  })

  it("matches human projected spans within 1/32 inch on the same panel and axis", () => {
    const missing = baseline.filter(row => !generated[row.panel].some(s => {
      if (s.kind !== row.kind) return false
      const [start, end] = (row.kind === "horizontal" ? [s.p1.x,s.p2.x] : [s.p1.y,s.p2.y]).sort((a,b) => a-b)
      return Math.abs(start-row.start) <= 1/32 && Math.abs(end-row.end) <= 1/32
    }))
    expect(missing.map(row => row.label)).toEqual([])
  })

  it("does not let exported callouts affect generated geometry", () => {
    for (let i=0; i<panels.length; i++) {
      const geometry = { ...panels[i], entities: panels[i].entities.filter(e => e.layer !== "MAEKNIT_MEASUREMENTS") }
      expect(generatePanelMeasurements(geometry)).toEqual(generated[i])
    }
  })

  it("exports geometry without old callouts and replaces them only when requested", () => {
    expect(panelsToDxf(panels).includes("MAEKNIT_MEASUREMENTS")).toBe(false)
  })

  it("preserves imported dimensions on panels with no replacement measurements", () => {
    const output = panelsToDxf(panels, { measurements: [], needlesPerInch: 6, rowsPerInch: 8 })
    expect(parseDxfDocument(output).panels.map(p => p.texts.filter(t => t.layer === "MAEKNIT_MEASUREMENTS").length)).toEqual([30,30,34,6])
  })

  it("replaces imported callouts only on the panel with editable measurements", () => {
    const row = { id: "replacement", label: "NEW", kind: "horizontal" as const, p1: "a", p2: "b", lockedToPanelId: panels[0].id, valueIn: 24, dxIn: 24, dyIn: 0,
      p1Point: { id: "a", label: "a", x: -41.605181, y: 42.163587 }, p2Point: { id: "b", label: "b", x: -17.605163, y: 42.163587 } }
    const output = parseDxfDocument(panelsToDxf(panels, { measurements: [row], needlesPerInch: 6, rowsPerInch: 8 }))
    expect(output.panels.map(p => p.texts.filter(t => t.layer === "MAEKNIT_MEASUREMENTS").length)).toEqual([2,30,34,6])
  })

  it("keeps a flat neckline distinct from a nearly equal new top span", () => {
    const points = [[0,0],[20,0],[20,10],[12.1,20],[12,19.5],[8,19.5],[7.9,20],[0,10]].map(([x,y]) => ({x,y}))
    const panel: CadPanel = { ...panels[0], entities: [{ id: "neck", type: "polyline", closed: true, points }], bounds: {minX:0,minY:0,maxX:20,maxY:20} }
    const specs = generatePanelMeasurements(panel)
    expect(specs.some(s => s.kind === "horizontal" && Math.abs(value(s)-4.2) < .001)).toBe(true)
    expect(specs.some(s => s.kind === "horizontal" && Math.abs(value(s)-4) < .001)).toBe(true)
  })

  it("includes a thin touching band in physical height without including a detached mark", () => {
    const rectangle = (id: string, y1: number, y2: number) => ({ id, type: "polyline" as const, closed: true, points: [{x:0,y:y1},{x:20,y:y1},{x:20,y:y2},{x:0,y:y2}] })
    const panel: CadPanel = { ...panels[0], entities: [rectangle("body",0,20),rectangle("band",-.5,0),rectangle("detached",-3,-2.9)], bounds: {minX:0,minY:-3,maxX:20,maxY:20} }
    const total = generatePanelMeasurements(panel).find(s => s.role === "panel:height")!
    expect(value(total)).toBeCloseTo(20.5,3)
  })
})
