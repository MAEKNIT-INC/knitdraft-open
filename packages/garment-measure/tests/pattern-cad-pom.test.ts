import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  parseDxfDocument,
  groupConnectedPanels,
  generatePanelMeasurements,
  type CadPanel,
} from "../src/pattern-cad-kernel"

const dxf = readFileSync(join(__dirname, "./fixtures/mock-neck-top-all-panels.dxf"), "utf8")

// Build the grouped "Back" physical panel (body + hem band), as the app does.
function backPanel(): CadPanel {
  const doc = parseDxfDocument(dxf)
  const byId = new Map(doc.panels.map(p => [p.id, p]))
  const group = groupConnectedPanels(doc.panels).find(g =>
    g.panelIds.some(id => byId.get(id)?.name.startsWith("Pattern1")),
  )!
  const pieces = group.panelIds.map(id => byId.get(id)!)
  const primary = pieces[0]
  return { ...primary, entities: pieces.flatMap(p => p.entities) }
}

const valueOf = (spec: ReturnType<typeof generatePanelMeasurements>[number]) =>
  spec.kind === "horizontal"
    ? Math.abs(spec.p2.x - spec.p1.x)
    : spec.kind === "vertical"
    ? Math.abs(spec.p2.y - spec.p1.y)
    : Math.hypot(spec.p2.x - spec.p1.x, spec.p2.y - spec.p1.y)

describe("generatePanelMeasurements", () => {
  const specs = generatePanelMeasurements(backPanel())

  it("produces more than the 2 overall bounding-box measurements", () => {
    expect(specs.length).toBeGreaterThan(2)
  })

  it("does not impose an arbitrary per-panel measurement cap", () => {
    expect(generatePanelMeasurements(backPanel()).length).toBeGreaterThan(10)
  })

  it("keeps full body measurements between detected geometry endpoints", () => {
    const roles = specs.map(s => s.role)
    expect(roles).toContain("body:height")
    expect(roles).toContain("body:width")
    expect(roles).not.toContain("body:width:right")

    const width = specs.find(s => s.role === "body:width")!
    const centerX = (backPanel().bounds.minX + backPanel().bounds.maxX) / 2
    expect(width.p1.x).toBeLessThan(centerX)
    expect(width.p2.x).toBeGreaterThan(centerX)
  })

  it("keeps width-at-level POMs endpoint-to-endpoint without center splits", () => {
    const levelWidths = specs.filter(s => s.role.startsWith("body:width@"))
    expect(levelWidths.length).toBeGreaterThan(0)
    expect(levelWidths.some(s => s.role.endsWith(":right"))).toBe(false)
  })

  it("places width-at-level POMs on exact contour deviation levels", () => {
    const panel = backPanel()
    const contour = panel.entities
      .filter((entity): entity is Extract<(typeof panel.entities)[number], { type: "polyline" }> => entity.type === "polyline" && entity.closed)
      .sort((a, b) => b.points.length - a.points.length)[0]
    const contourY = new Set(contour.points.map(point => point.y))
    const levelWidths = generatePanelMeasurements(panel).filter(spec => spec.role.startsWith("body:width@"))
    expect(levelWidths.length).toBeGreaterThan(0)
    expect(levelWidths.every(spec => contourY.has(spec.p1.y) && spec.p1.y === spec.p2.y)).toBe(true)
  })

  it("includes at least one significant outline seam", () => {
    expect(specs.some(s => s.role.startsWith("seam:"))).toBe(true)
  })

  it("captures each sloped seam as a height + width POM pair sharing a corner", () => {
    const widths = specs.filter(s => /^seam:\d+:w$/.test(s.role))
    const heights = specs.filter(s => /^seam:\d+:h$/.test(s.role))
    expect(widths.length).toBeGreaterThan(0)
    expect(widths.length).toBe(heights.length)
    for (const w of widths) {
      const h = heights.find(s => s.role === w.role.replace(/:w$/, ":h"))!
      expect(h).toBeTruthy()
      // The vertical leg ends where the horizontal leg starts (the L corner).
      expect(h.p2).toEqual(w.p1)
      expect(w.kind).toBe("horizontal")
      expect(h.kind).toBe("vertical")
    }
  })

  it("never emits diagonal lines — only horizontal or vertical", () => {
    for (const spec of specs) {
      expect(["horizontal", "vertical"]).toContain(spec.kind)
      if (spec.kind === "horizontal") expect(spec.p1.y).toBe(spec.p2.y)
      if (spec.kind === "vertical") expect(spec.p1.x).toBe(spec.p2.x)
    }
  })

  it("turns even a shallow sloped seam into an exact 90-degree pair", () => {
    const shallowSlope: CadPanel = {
      id: "shallow",
      name: "Shallow slope",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10.2, y: 8 },
          { x: 0, y: 8 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 10.2, maxY: 8 },
      sourceVertexCount: 4,
      simplifiedVertexCount: 4,
    }
    const generated = generatePanelMeasurements(shallowSlope)
    const pairs = generated.filter(spec => /^seam:\d+:[hw]$/.test(spec.role))
    expect(pairs.some(spec => spec.kind === "horizontal" && valueOf(spec) > 0.19)).toBe(true)
    expect(pairs.some(spec => spec.kind === "vertical" && valueOf(spec) === 8)).toBe(true)
  })

  it("guarantees the width and height of a distinct bottom rectangle", () => {
    const bottomRectangle: CadPanel = {
      id: "bottom-rectangle",
      name: "Bottom rectangle",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 6, y: 0 },
          { x: 13, y: 0 },
          { x: 13, y: 2.5 },
          { x: 17, y: 18 },
          { x: 19, y: 24 },
          { x: 0, y: 24 },
          { x: 2, y: 18 },
          { x: 6, y: 2.5 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 19, maxY: 24 },
      sourceVertexCount: 8,
      simplifiedVertexCount: 8,
    }

    const generated = generatePanelMeasurements(bottomRectangle)
    const bottom = generated.find(spec => spec.role === "body:bottom-width")
    const side = generated.find(spec => spec.role === "body:bottom-height")
    expect(bottom).toBeTruthy()
    expect(bottom?.p1).toEqual({ x: 6, y: 0 })
    expect(bottom?.p2).toEqual({ x: 13, y: 0 })
    expect(valueOf(bottom!)).toBe(7)
    expect(side).toBeTruthy()
    expect(side?.p1).toEqual({ x: 13, y: 0 })
    expect(side?.p2).toEqual({ x: 13, y: 2.5 })
    expect(valueOf(side!)).toBe(2.5)
  })

  it("keeps a full-width POM intact without using harmless collinear vertices", () => {
    const subdividedRectangle: CadPanel = {
      id: "subdivided",
      name: "Subdivided rectangle",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 6.75, y: 0 },
          { x: 9.75, y: 0 },
          { x: 13.5, y: 0 },
          { x: 13.5, y: 1.5 },
          { x: 0, y: 1.5 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 13.5, maxY: 1.5 },
      sourceVertexCount: 6,
      simplifiedVertexCount: 6,
    }

    const generated = generatePanelMeasurements(subdividedRectangle)
    expect(generated.some(spec => Math.abs(valueOf(spec) - 3) < 0.001)).toBe(false)
    expect(generated.some(spec => Math.abs(valueOf(spec) - 3.75) < 0.001)).toBe(false)
    expect(generated.filter(spec => spec.kind === "horizontal" && Math.abs(valueOf(spec) - 13.5) < 0.001)).toHaveLength(1)
  })

  it("keeps nested feature widths on separate rows from the same datum", () => {
    const nestedRectangles: CadPanel = {
      id: "nested-rectangles",
      name: "Nested rectangles",
      entities: [
        { id: "body", type: "polyline", closed: true, points: [
          { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 10 }, { x: 0, y: 10 },
        ] },
        { id: "feature", type: "polyline", closed: true, points: [
          { x: 0, y: 0 }, { x: 7, y: 0 }, { x: 7, y: 2 }, { x: 0, y: 2 },
        ] },
      ],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 20, maxY: 10 },
      sourceVertexCount: 8,
      simplifiedVertexCount: 8,
    }
    const generated = generatePanelMeasurements(nestedRectangles)
    const body = generated.find(spec => spec.role === "body:width")!
    const feature = generated.find(spec => spec.role === "shape1:width")!

    expect(body.p1).toEqual(feature.p1)
    expect(valueOf(body)).toBeCloseTo(20, 3)
    expect(valueOf(feature)).toBeCloseTo(7, 3)
  })

  it("groups short curve chords into one endpoint-to-endpoint pair and keeps sustained slopes", () => {
    const curvedArmhole: CadPanel = {
      id: "curved-armhole",
      name: "Curved armhole",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 18 },
          // Two short chords with a gradual 8-degree direction change. These
          // represent one curve and must not become two 90-degree POM pairs.
          { x: 6.924, y: 19.681 },
          { x: 6.131, y: 21.417 },
          // One sustained shoulder slope between real corners must survive.
          { x: 1, y: 24 },
          { x: 0, y: 22.5 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 8, maxY: 24 },
      sourceVertexCount: 7,
      simplifiedVertexCount: 7,
    }

    const generated = generatePanelMeasurements(curvedArmhole)
    const seamValues = generated
      .filter(spec => spec.role.startsWith("seam:"))
      .map(valueOf)
    expect(seamValues.some(value => Math.abs(value - 1.076) < 0.01)).toBe(false)
    expect(seamValues.some(value => Math.abs(value - 1.681) < 0.01)).toBe(false)
    expect(seamValues.some(value => Math.abs(value - 0.793) < 0.01)).toBe(false)
    expect(seamValues.some(value => Math.abs(value - 1.736) < 0.01)).toBe(false)
    const curvePair = generated.filter(spec => spec.role.startsWith("curve:"))
    expect(curvePair).toHaveLength(2)
    expect(curvePair.some(spec => spec.kind === "horizontal" && Math.abs(valueOf(spec) - 1.869) < 0.01)).toBe(true)
    expect(curvePair.some(spec => spec.kind === "vertical" && Math.abs(valueOf(spec) - 3.417) < 0.01)).toBe(true)
    expect(generated.some(spec => spec.role.startsWith("seam:") && spec.kind === "horizontal" && valueOf(spec) > 5)).toBe(true)
  })

  it("groups long simplified curve chords but splits at a contour extremum", () => {
    const simplifiedCurves: CadPanel = {
      id: "simplified-curves",
      name: "Simplified curves",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 4, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 20 },
          // Long chords on the upper curve reach the rightmost extremum.
          { x: 11.5, y: 16 },
          { x: 14, y: 13 },
          // X reverses here: this must start a new lower-side section.
          { x: 12, y: 9 },
          { x: 10.5, y: 2 },
        ],
      }],
      texts: [],
      bounds: { minX: 4, minY: 0, maxX: 14, maxY: 20 },
      sourceVertexCount: 7,
      simplifiedVertexCount: 7,
    }

    const curves = generatePanelMeasurements(simplifiedCurves)
      .filter(spec => spec.role.startsWith("curve:"))
    const roles = new Set(curves.map(spec => spec.role.replace(/:[hw]$/, "")))
    expect(roles.size).toBe(2)
    // The horizontal leg may already exist as the exact same anchored feature
    // width; geometric deduplication keeps one visible 4-inch line either way.
    expect(generatePanelMeasurements(simplifiedCurves).some(spec => (
      spec.kind === "horizontal" && Math.abs(valueOf(spec) - 4) < 0.001
    ))).toBe(true)
    expect(curves.some(spec => spec.kind === "vertical" && Math.abs(valueOf(spec) - 7) < 0.001)).toBe(true)
  })

  it("adds a point-to-point detail where a short curve transitions into a long side", () => {
    const curveIntoSide: CadPanel = {
      id: "curve-into-side",
      name: "Curve into side",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 20 },
          { x: 7, y: 17 },
          { x: 5, y: 14 },
          { x: 3, y: 0 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 8, maxY: 20 },
      sourceVertexCount: 6,
      simplifiedVertexCount: 6,
    }

    const details = generatePanelMeasurements(curveIntoSide)
      .filter(spec => spec.role.startsWith("curve-detail:"))
    // If a detail leg exactly overlaps an anchored feature width, only one
    // copy is drawn; the 3-inch horizontal measurement still remains visible.
    expect(details).toHaveLength(1)
    expect(generatePanelMeasurements(curveIntoSide).some(spec => (
      spec.kind === "horizontal" && Math.abs(valueOf(spec) - 3) < 0.001
    ))).toBe(true)
    expect(details.some(spec => spec.kind === "vertical" && Math.abs(valueOf(spec) - 6) < 0.001)).toBe(true)
  })

  it("drops microscopic curve details created by crown tessellation noise", () => {
    const noisyCrown: CadPanel = {
      id: "noisy-crown",
      name: "Noisy crown",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 20 },
          // A 0.005 x 0.057in tessellation fragment previously became two
          // visible POMs like G4/H4 even though it is not a garment feature.
          { x: 7.995, y: 19.943 },
          { x: 5, y: 14 },
          { x: 3, y: 0 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 8, maxY: 20 },
      sourceVertexCount: 6,
      simplifiedVertexCount: 6,
    }

    const details = generatePanelMeasurements(noisyCrown)
      .filter(spec => spec.role.startsWith("curve-detail:"))
    expect(details).toHaveLength(0)
  })

  it("keeps equal point-to-point sections on opposite sides", () => {
    const symmetric: CadPanel = {
      id: "symmetric",
      name: "Symmetric",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 8, y: 10 },
          { x: 2, y: 10 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
      sourceVertexCount: 4,
      simplifiedVertexCount: 4,
    }

    const generated = generatePanelMeasurements(symmetric)
    const sideVerticals = generated.filter(spec => (
      spec.kind === "vertical" && Math.abs(valueOf(spec) - 10) < 0.001 && spec.role.startsWith("seam:")
    ))
    expect(sideVerticals).toHaveLength(2)
  })

  it("dedupes visually identical generated geometry without merging opposite sides", () => {
    const nearDuplicate: CadPanel = {
      id: "near-duplicate",
      name: "Near duplicate",
      entities: [
        {
          id: "outer",
          type: "polyline",
          closed: true,
          points: [
            { x: 0, y: 0 },
            { x: 20, y: 0 },
            { x: 20, y: 30 },
            { x: 0, y: 30 },
          ],
        },
        {
          // A second imported contour only 0.02in away is visually the same
          // geometry and must not produce another complete set of POM labels.
          id: "duplicate",
          type: "polyline",
          closed: true,
          points: [
            { x: 0.02, y: 0.02 },
            { x: 20.02, y: 0.02 },
            { x: 20.02, y: 30.02 },
            { x: 0.02, y: 30.02 },
          ],
        },
      ],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 20.02, maxY: 30.02 },
      sourceVertexCount: 8,
      simplifiedVertexCount: 8,
    }

    const generated = generatePanelMeasurements(nearDuplicate)
    const fullHeights = generated.filter(spec => (
      spec.kind === "vertical" && Math.abs(valueOf(spec) - 30) < 0.05
    ))
    const fullWidths = generated.filter(spec => (
      spec.kind === "horizontal" && Math.abs(valueOf(spec) - 20) < 0.05
    ))
    expect(fullHeights).toHaveLength(1)
    expect(fullWidths).toHaveLength(1)
    expect(generated.filter(spec => (
      spec.kind === "horizontal" && Math.abs(valueOf(spec) - 10) < 0.05
    ))).toHaveLength(0)
  })

  it("rejects a deviation width whose opposite endpoint lands inside a curve", () => {
    const neckline: CadPanel = {
      id: "neckline-width",
      name: "Neckline width",
      entities: [{
        id: "outline",
        type: "polyline",
        closed: true,
        points: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 10 },
          { x: 7, y: 14 },
          { x: 7, y: 16 },
          { x: 3.5, y: 17.5 },
          { x: 0, y: 15 },
          { x: 0, y: 10 },
        ],
      }],
      texts: [],
      bounds: { minX: 0, minY: 0, maxX: 8, maxY: 17.5 },
      sourceVertexCount: 8,
      simplifiedVertexCount: 8,
    }

    const levelWidths = generatePanelMeasurements(neckline)
      .filter(spec => spec.role.startsWith("body:width@"))
    // At y=16, the right end is a shoulder corner but the left end is merely
    // an intersection inside the sloped neckline. This is the unwanted T case.
    expect(levelWidths.some(spec => Math.abs(spec.p1.y - 16) < 0.001)).toBe(false)
    // At y=15, the left end is a corner and the right end lands on a straight
    // vertical edge, so this useful shoulder/chest width remains.
    expect(levelWidths.some(spec => Math.abs(spec.p1.y - 15) < 0.001)).toBe(true)
  })

  it("assigns unique roles (so re-generate can match in place)", () => {
    const roles = specs.map(s => s.role)
    expect(new Set(roles).size).toBe(roles.length)
  })

  it("all measured values are positive and real (not the 10.000 placeholder)", () => {
    for (const spec of specs) {
      const v = valueOf(spec)
      expect(v).toBeGreaterThan(0)
    }
    // The body must be its real ~24in tall, not the old 10x10 fallback.
    const height = valueOf(specs.find(s => s.role === "body:height")!)
    expect(height).toBeGreaterThan(20)
  })

  it("falls back to bounding box for a panel with no closed contour", () => {
    const openOnly: CadPanel = {
      ...backPanel(),
      entities: [{ id: "l", type: "line", p1: { x: 0, y: 0 }, p2: { x: 5, y: 8 } }],
      bounds: { minX: 0, minY: 0, maxX: 5, maxY: 8 },
    }
    const fb = generatePanelMeasurements(openOnly)
    expect(fb.map(s => s.role).sort()).toEqual(["bbox:height", "bbox:width"])
  })
})
