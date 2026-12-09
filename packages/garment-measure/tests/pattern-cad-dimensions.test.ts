import { describe, expect, it } from "vitest"
import {
  planDocumentDimensions,
  planPanelDimensions,
} from "../src/pattern-cad-dimensions"
import {
  resolveMeasurements,
  type CadBounds,
  type CadPoint,
  type Measurement,
  type MeasurementPoint,
} from "../src/pattern-cad-kernel"

// A 20in-wide, 30in-tall panel.
const BOUNDS: CadBounds = { minX: 0, minY: 0, maxX: 20, maxY: 30 }

let pointSeq = 0

function makeRows(
  specs: Array<{
    label: string
    kind: Measurement["kind"]
    p1: CadPoint
    p2: CadPoint
    generated?: boolean
    lockedToPanelId?: string
    lineOffsetIn?: number
    generatedRole?: string
  }>,
) {
  const points: MeasurementPoint[] = []
  const measurements: Measurement[] = []
  for (const spec of specs) {
    const p1: MeasurementPoint = { id: `pt${pointSeq++}`, label: `${spec.label}1`, ...spec.p1 }
    const p2: MeasurementPoint = { id: `pt${pointSeq++}`, label: `${spec.label}2`, ...spec.p2 }
    points.push(p1, p2)
    measurements.push({
      id: `meas_${spec.label}`,
      label: spec.label,
      kind: spec.kind,
      p1: p1.id,
      p2: p2.id,
      generated: spec.generated,
      lockedToPanelId: spec.lockedToPanelId,
      lineOffsetIn: spec.lineOffsetIn,
      generatedRole: spec.generatedRole,
    })
  }
  return resolveMeasurements(points, measurements)
}

describe("planPanelDimensions", () => {
  it("routes a generated full-span width into an outside lane", () => {
    const rows = makeRows([
      { label: "E", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 20, y: 15 }, generated: true },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_E")!
    expect(plan.placement).toBe("outside")
    expect(plan.line[0].y).toBeCloseTo(15 + 30 * 0.035, 10)
    expect(plan.line[1].y).toBeCloseTo(15 + 30 * 0.035, 10)
    expect(plan.arrows).toHaveLength(0)
    expect(plan.ticks).toHaveLength(0)
    expect(plan.extensions).toHaveLength(2)
    expect(plan.labelPlacement).toBe("above")
  })

  it("routes ordinary manual dimensions outside while preserving their endpoints", () => {
    const rows = makeRows([
      // Same geometry as the generated full-span/near-edge cases — but manual.
      { label: "E", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 20, y: 15 } },
      { label: "F", kind: "horizontal", p1: { x: 8, y: 29 }, p2: { x: 12, y: 29 } },
      { label: "P", kind: "vertical", p1: { x: 5, y: 0 }, p2: { x: 5, y: 30 } },
    ])
    const plans = planPanelDimensions(rows, BOUNDS)
    expect(plans.get("meas_E")!.placement).toBe("outside")
    expect(plans.get("meas_E")!.line[0].y).toBeCloseTo(15 + 30 * 0.035 + 30 * 0.032, 10)
    expect(plans.get("meas_E")!.extensions).toHaveLength(2)
    expect(plans.get("meas_F")!.placement).toBe("outside")
    expect(plans.get("meas_F")!.line[0].y).toBeCloseTo(29 + 30 * 0.035, 10)
    expect(plans.get("meas_F")!.extensions).toHaveLength(2)
    expect(plans.get("meas_P")!.placement).toBe("outside")
    expect(plans.get("meas_P")!.line[0].x).toBeCloseTo(5 - 30 * 0.035, 10)
    expect(plans.get("meas_P")!.extensions).toHaveLength(2)
  })

  it("routes an interior partial width into a nearby outside lane", () => {
    const rows = makeRows([
      { label: "B", kind: "horizontal", p1: { x: 2, y: 15 }, p2: { x: 18, y: 15 } },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_B")!
    expect(plan.placement).toBe("outside")
    expect(plan.line[0].y).toBeCloseTo(15 + 30 * 0.035, 10)
    expect(plan.line[0].x).toBe(2)
    expect(plan.line[1].x).toBe(18)
    expect(plan.extensions).toHaveLength(2)
    // End ticks ("hammers") were removed by request — lines end clean.
    expect(plan.ticks).toHaveLength(0)
    // Label anchors ON the line; renderers nudge it off by screen pixels.
    expect(plan.labelAt.y).toBeCloseTo(15 + 30 * 0.035, 10)
  })

  it("stacks overlapping generated feature widths in outside lanes", () => {
    const rows = makeRows([
      { label: "R", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 4, y: 15 }, generated: true, generatedRole: "body:bottom-width" },
      { label: "N", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 7, y: 15 }, generated: true, generatedRole: "shape1:width" },
      { label: "E", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 10, y: 15 }, generated: true, generatedRole: "body:width" },
    ])
    const plans = planPanelDimensions(rows, BOUNDS)
    const short = plans.get("meas_R")!
    const medium = plans.get("meas_N")!
    const longest = plans.get("meas_E")!

    expect(short.line[0].y).toBeCloseTo(15 + 30 * 0.035, 10)
    expect(medium.line[0].y).toBeCloseTo(15 + 30 * (0.035 + 0.032), 10)
    expect(longest.line[0].y).toBeCloseTo(15 + 30 * (0.035 + 0.032 * 2), 10)
    expect(new Set([short.line[0].y, medium.line[0].y, longest.line[0].y]).size).toBe(3)
    expect(medium.extensions).toHaveLength(2)
    expect(short.extensions).toHaveLength(2)
  })

  it("keeps curve 90-degree legs together at their shared point-to-point corner", () => {
    const rows = makeRows([
      {
        label: "W",
        kind: "vertical",
        p1: { x: 4, y: 20 },
        p2: { x: 4, y: 16.5 },
        generated: true,
        generatedRole: "curve:4-7:h",
      },
      {
        label: "X",
        kind: "horizontal",
        p1: { x: 4, y: 20 },
        p2: { x: 6.75, y: 20 },
        generated: true,
        generatedRole: "curve:4-7:w",
      },
    ])
    const plans = planPanelDimensions(rows, BOUNDS)
    expect(plans.get("meas_W")!.placement).toBe("inside")
    expect(plans.get("meas_W")!.line).toEqual([{ x: 4, y: 16.5 }, { x: 4, y: 20 }])
    expect(plans.get("meas_W")!.extensions).toHaveLength(0)
    expect(plans.get("meas_X")!.placement).toBe("inside")
    expect(plans.get("meas_X")!.line).toEqual([{ x: 4, y: 20 }, { x: 6.75, y: 20 }])
    expect(plans.get("meas_X")!.extensions).toHaveLength(0)
  })

  it("pushes a generated small near-top width above the panel", () => {
    const rows = makeRows([
      { label: "F", kind: "horizontal", p1: { x: 8, y: 29 }, p2: { x: 12, y: 29 }, generated: true },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_F")!
    expect(plan.placement).toBe("outside")
    expect(plan.line[0].y).toBeGreaterThan(BOUNDS.maxY)
    expect(plan.labelPlacement).toBe("above")
    expect(plan.extensions).toEqual([
      [{ x: 8, y: 29 }, { x: 8, y: plan.line[0].y }],
      [{ x: 12, y: 29 }, { x: 12, y: plan.line[0].y }],
    ])
  })

  it("keeps lower partial widths in their own outside lanes", () => {
    const rows = makeRows([
      { label: "I", kind: "horizontal", p1: { x: 8, y: 1 }, p2: { x: 12, y: 1 }, generated: true },
      { label: "J", kind: "horizontal", p1: { x: 8, y: 3 }, p2: { x: 14, y: 3 }, generated: true },
    ])
    const plans = planPanelDimensions(rows, BOUNDS)
    const i = plans.get("meas_I")!
    const j = plans.get("meas_J")!

    expect(i.line[0].y).toBeCloseTo(1 - 30 * 0.035, 10)
    expect(j.line[0].y).toBeCloseTo(3 - (30 * 0.035 + 30 * 0.032), 10)
    expect(i.extensions[0][0]).toEqual({ x: 8, y: 1 })
    expect(j.extensions[0][0]).toEqual({ x: 8, y: 3 })
  })

  it("routes generated heights outside while keeping witness lines on the points", () => {
    const rows = makeRows([
      { label: "P", kind: "vertical", p1: { x: 5, y: 0 }, p2: { x: 5, y: 30 }, generated: true },
      { label: "M", kind: "vertical", p1: { x: 1, y: 10 }, p2: { x: 1, y: 20 }, generated: true },
    ])
    const plans = planPanelDimensions(rows, BOUNDS)
    const full = plans.get("meas_P")!
    const partial = plans.get("meas_M")!
    expect(full.placement).toBe("outside")
    expect(full.line[0].x).toBeCloseTo(5 - 30 * (0.035 + 0.032), 10)
    expect(full.line[1].x).toBeCloseTo(5 - 30 * (0.035 + 0.032), 10)
    expect(full.extensions).toHaveLength(2)
    expect(partial.line[0].x).toBeLessThan(BOUNDS.minX)
    expect(partial.extensions[0][0]).toEqual({ x: 1, y: 10 })
    expect(partial.extensions[1][0]).toEqual({ x: 1, y: 20 })
    expect(1 - partial.line[0].x).toBeCloseTo(30 * 0.035, 10)
    expect(partial.labelPlacement).toBe("left")
  })

  it("keeps generated dimensions outside despite stale visual offsets", () => {
    const plans = planPanelDimensions(makeRows([
      { label: "A", kind: "vertical", p1: { x: 10, y: 0 }, p2: { x: 10, y: 30 }, generated: true, lineOffsetIn: -4 },
      { label: "B", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 20, y: 15 }, generated: true, lineOffsetIn: 4 },
    ]), BOUNDS)

    expect(plans.get("meas_A")!.line[0].x).toBeCloseTo(10 + 30 * 0.035 - 4, 10)
    expect(plans.get("meas_A")!.line[1].x).toBeCloseTo(10 + 30 * 0.035 - 4, 10)
    expect(plans.get("meas_A")!.extensions).toHaveLength(2)
    expect(plans.get("meas_B")!.line[0].y).toBeCloseTo(15 + 30 * 0.035 + 4, 10)
    expect(plans.get("meas_B")!.line[1].y).toBeCloseTo(15 + 30 * 0.035 + 4, 10)
    expect(plans.get("meas_B")!.extensions).toHaveLength(2)
  })

  it("routes an interior vertical dimension into a nearby outside lane", () => {
    const rows = makeRows([
      { label: "A", kind: "vertical", p1: { x: 10, y: 5 }, p2: { x: 10, y: 25 } },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_A")!
    expect(plan.placement).toBe("outside")
    expect(plan.line[0].x).toBeCloseTo(10 + 30 * 0.035, 10)
    expect(plan.extensions).toHaveLength(2)
  })

  it("offsets a generated seam outward from the panel", () => {
    const rows = makeRows([
      { label: "S", kind: "straight", p1: { x: 0, y: 5 }, p2: { x: 2, y: 25 }, generated: true },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_S")!
    expect(plan.placement).toBe("outside")
    const midX = (plan.line[0].x + plan.line[1].x) / 2
    // Seam is on the left edge; outward means further left than the original midpoint.
    expect(midX).toBeLessThan(1)
    expect(plan.extensions).toHaveLength(2)
  })

  it("keeps a manual straight measurement parallel and close to where it was drawn", () => {
    const rows = makeRows([
      { label: "T", kind: "straight", p1: { x: 4, y: 4 }, p2: { x: 12, y: 12 } },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_T")!
    expect(plan.line[1].x - plan.line[0].x).toBeCloseTo(8, 10)
    expect(plan.line[1].y - plan.line[0].y).toBeCloseTo(8, 10)
    expect(plan.line[0]).not.toEqual({ x: 4, y: 4 })
    expect(plan.extensions).toHaveLength(2)
  })

  it("slides a dragged outside line by lineOffsetIn and keeps witness lines connected", () => {
    const rows = makeRows([
      { label: "B", kind: "horizontal", p1: { x: 2, y: 15 }, p2: { x: 18, y: 15 }, lineOffsetIn: 3 },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_B")!
    expect(plan.placement).toBe("outside")
    expect(plan.line[0].y).toBeCloseTo(15 + 30 * 0.035 + 3, 10)
    expect(plan.line[1].y).toBeCloseTo(15 + 30 * 0.035 + 3, 10)
    // Witness lines connect the shifted line back to the measured points.
    expect(plan.extensions).toHaveLength(2)
    expect(plan.extensions[0][0]).toEqual({ x: 2, y: 15 })
    expect(plan.extensions[0][1].y).toBeCloseTo(15 + 30 * 0.035 + 3, 10)
    expect(plan.labelAt.y).toBeCloseTo(15 + 30 * 0.035 + 3, 10)
  })

  it("shifts an outside line by lineOffsetIn on top of its stacking offset", () => {
    const base = planPanelDimensions(
      makeRows([{ label: "P", kind: "vertical", p1: { x: 1, y: 10 }, p2: { x: 1, y: 20 }, generated: true }]),
      BOUNDS,
    ).get("meas_P")!
    const shifted = planPanelDimensions(
      makeRows([{ label: "P", kind: "vertical", p1: { x: 1, y: 10 }, p2: { x: 1, y: 20 }, generated: true, lineOffsetIn: -2 }]),
      BOUNDS,
    ).get("meas_P")!
    expect(shifted.line[0].x).toBeCloseTo(base.line[0].x - 2, 10)
    // Witness lines follow the line to its new position.
    expect(shifted.extensions[0][1].x).toBeCloseTo(base.extensions[0][1].x - 2, 10)
  })

  it("pins generated seam legs in place instead of pushing them outside", () => {
    const points: MeasurementPoint[] = [
      { id: "sa", label: "sa", x: 1, y: 25 },
      { id: "sc", label: "sc", x: 1, y: 29 },
      { id: "sb", label: "sb", x: 4, y: 29 },
    ]
    const measurements: Measurement[] = [
      // A slope's vertical leg hugging the left edge — without the seam role it
      // would be pushed outside-left; as a seam leg it must stay at x=1.
      { id: "meas_h", label: "H", kind: "vertical", p1: "sa", p2: "sc", generated: true, generatedRole: "seam:3:h" },
      { id: "meas_w", label: "W", kind: "horizontal", p1: "sc", p2: "sb", generated: true, generatedRole: "seam:3:w" },
    ]
    const plans = planPanelDimensions(resolveMeasurements(points, measurements), BOUNDS)
    const h = plans.get("meas_h")!
    const w = plans.get("meas_w")!
    expect(h.placement).toBe("inside")
    expect(h.line).toEqual([{ x: 1, y: 25 }, { x: 1, y: 29 }])
    expect(w.placement).toBe("inside")
    expect(w.line).toEqual([{ x: 1, y: 29 }, { x: 4, y: 29 }])
  })

  it("pins manual 90°-tool legs (seam:manual role, not generated) in place too", () => {
    const points: MeasurementPoint[] = [
      { id: "ma", label: "ma", x: 1, y: 25 },
      { id: "mc", label: "mc", x: 1, y: 29 },
      { id: "mb", label: "mb", x: 4, y: 29 },
    ]
    const measurements: Measurement[] = [
      { id: "meas_h", label: "H", kind: "vertical", p1: "ma", p2: "mc", generated: false, generatedRole: "seam:manual:h" },
      { id: "meas_w", label: "W", kind: "horizontal", p1: "mc", p2: "mb", generated: false, generatedRole: "seam:manual:w" },
    ]
    const plans = planPanelDimensions(resolveMeasurements(points, measurements), BOUNDS)
    expect(plans.get("meas_h")!.placement).toBe("inside")
    expect(plans.get("meas_h")!.line).toEqual([{ x: 1, y: 25 }, { x: 1, y: 29 }])
    expect(plans.get("meas_w")!.placement).toBe("inside")
    expect(plans.get("meas_w")!.line).toEqual([{ x: 1, y: 29 }, { x: 4, y: 29 }])
  })

  it("draws a 90° L-shape as a vertical and a horizontal leg through the corner", () => {
    const rows = makeRows([
      { label: "K", kind: "lshape", p1: { x: 6, y: 25 }, p2: { x: 2, y: 29 }, generated: true },
    ])
    const plan = planPanelDimensions(rows, BOUNDS).get("meas_K")!
    // Corner convention matches measurement resolution: (p1.x, p2.y).
    expect(plan.line).toEqual([{ x: 6, y: 25 }, { x: 6, y: 29 }])
    expect(plan.line2).toEqual([{ x: 6, y: 29 }, { x: 2, y: 29 }])
    expect(plan.ticks).toHaveLength(0)
    expect(plan.extensions).toHaveLength(0)
    expect(plan.placement).toBe("inside")
  })

  it("skips kinds it does not plan (outline, multi)", () => {
    const rows = makeRows([
      { label: "O", kind: "outline", p1: { x: 0, y: 0 }, p2: { x: 5, y: 5 } },
      { label: "M", kind: "multi", p1: { x: 0, y: 0 }, p2: { x: 5, y: 5 } },
    ])
    expect(planPanelDimensions(rows, BOUNDS).size).toBe(0)
  })
})

describe("planDocumentDimensions", () => {
  it("plans each measurement against its own panel bounds", () => {
    const rows = makeRows([
      { label: "E", kind: "horizontal", p1: { x: 0, y: 15 }, p2: { x: 20, y: 15 }, generated: true, lockedToPanelId: "piece-0" },
      { label: "W", kind: "horizontal", p1: { x: 100, y: 5 }, p2: { x: 140, y: 5 }, generated: true, lockedToPanelId: "piece-1" },
    ])
    const bounds = new Map<string, CadBounds>([
      ["piece-0", BOUNDS],
      ["piece-1", { minX: 100, minY: 0, maxX: 140, maxY: 10 }],
    ])
    const plans = planDocumentDimensions(rows, bounds)
    expect(plans.size).toBe(2)
    // Each width stays tied to its own panel while using an outside lane.
    expect(plans.get("meas_E")!.placement).toBe("outside")
    expect(plans.get("meas_E")!.line[0].y).toBeCloseTo(15 + 30 * 0.035, 10)
    const second = plans.get("meas_W")!
    expect(second.placement).toBe("outside")
    expect(second.line[0].y).toBeCloseTo(5 + 40 * 0.035, 10)
    expect(second.line[0].x).toBe(100)
    expect(second.line[1].x).toBe(140)
  })
})
