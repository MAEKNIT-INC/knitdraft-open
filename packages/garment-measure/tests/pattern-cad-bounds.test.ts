import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  nearestGeometryLinePoint,
  nearestGeometryPoint,
  parseDxfDocument,
  unionBounds,
  getEntityBounds,
  type CadBounds,
  type CadDocument,
} from "../src/pattern-cad-kernel"

const dxf = readFileSync(join(__dirname, "./fixtures/mock-neck-top-all-panels.dxf"), "utf8")

describe("unionBounds", () => {
  it("captures the real extent of the inputs (expandBounds is pure)", () => {
    const a: CadBounds = { minX: 1, minY: 2, maxX: 3, maxY: 4 }
    const b: CadBounds = { minX: -5, minY: 0, maxX: 10, maxY: 6 }
    const u = unionBounds([a, b])
    expect(u).toEqual({ minX: -5, minY: 0, maxX: 10, maxY: 6 })
  })

  it("does NOT collapse to the 10x10 fallback for finite inputs", () => {
    const u = unionBounds([{ minX: 27.5, minY: 32.7, maxX: 50, maxY: 56.7 }])
    // Regression: the old bug ignored expandBounds's return value and always
    // returned {0,0,10,10}. Real inputs must survive.
    expect(u.maxX - u.minX).toBeCloseTo(22.5, 1)
    expect(u.maxY - u.minY).toBeCloseTo(24.0, 1)
  })
})

describe("parsed panel bounds reflect real DXF geometry", () => {
  const panels = parseDxfDocument(dxf).panels

  it("does not report every panel as 10x10 @ (0,0)", () => {
    const allPlaceholder = panels.every(
      p =>
        p.bounds.minX === 0 &&
        p.bounds.minY === 0 &&
        p.bounds.maxX === 10 &&
        p.bounds.maxY === 10,
    )
    expect(allPlaceholder).toBe(false)
  })

  it("panel.bounds matches the union of its entity bounds", () => {
    const panel = panels[0]
    const real = unionBounds(panel.entities.map(getEntityBounds))
    expect(panel.bounds.maxX - panel.bounds.minX).toBeCloseTo(real.maxX - real.minX, 3)
    expect(panel.bounds.maxY - panel.bounds.minY).toBeCloseTo(real.maxY - real.minY, 3)
  })

  it("generated width/height are the real panel dimensions, not 10.000", () => {
    // Width/height a generate-measurements pass would produce for panel 0.
    const panel = panels[0]
    const width = panel.bounds.maxX - panel.bounds.minX
    const height = panel.bounds.maxY - panel.bounds.minY
    expect(width).toBeGreaterThan(10)
    expect(height).toBeGreaterThan(10)
    expect(width).not.toBe(10)
  })
})

describe("CAD snap targets", () => {
  const document: CadDocument = {
    units: "in",
    panels: [{
      id: "panel-1",
      name: "Panel 1",
      entities: [{
        id: "line-1",
        type: "line",
        p1: { x: 0, y: 0 },
        p2: { x: 10, y: 0 },
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 10, maxY: 0 },
      sourceVertexCount: 2,
      simplifiedVertexCount: 2,
    }],
    bounds: { minX: 0, minY: 0, maxX: 10, maxY: 0 },
    sourceVertexCount: 2,
    simplifiedVertexCount: 2,
  }

  it("does not snap a normal point to the middle of a segment", () => {
    expect(nearestGeometryPoint(document, { x: 5, y: 0.1 }, 1)).toBeNull()
  })

  it("supports an explicit line snap for the Shift override", () => {
    expect(nearestGeometryLinePoint(document, { x: 5, y: 0.1 }, 1)?.point).toEqual({ x: 5, y: 0 })
  })
})
