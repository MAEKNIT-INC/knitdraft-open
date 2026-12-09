// ---------------------------------------------------------------------------
// Tech-pack dimension layout planner
//
// Turns resolved measurements of ONE panel into drawable primitives that match
// the reference spec-sheet style:
//   - Intentional construction legs (seam and curve legs) stay on their true
//     geometry; ordinary dimensions use clear outside lanes so they do not
//     paint over the pattern edge or its control points.
//   - Interior and full-width feature lines keep their true measured endpoints.
//   - Smaller edge spans can push OUTSIDE with witness lines back to geometry.
//   - Several dimensions on the same side stack outward at increasing offsets
//     (shorter spans closest to the panel) so lines never collide.
//   - Dimension lines use clean endpoints; arrowheads are never rendered.
//   - Labels are letter-only, anchored just off the dimension line.
//
// Everything is computed in WORLD (inch) coordinates so the interactive canvas
// and the printable spec-sheet SVG render the exact same drawing.
// ---------------------------------------------------------------------------

import type { CadBounds, CadPoint, ResolvedMeasurement } from "./pattern-cad-kernel"

export type DimSegment = [CadPoint, CadPoint]

export type DimLabelPlacement = "above" | "below" | "left" | "right"

export type DimensionPlan = {
  id: string
  label: string
  /** Main dimension line. */
  line: DimSegment
  /** Second leg of a 90° L-shape dimension (horizontal + vertical pair). */
  line2?: DimSegment
  /** Witness lines from the measured geometry to the dimension line. */
  extensions: DimSegment[]
  /** Short perpendicular ticks at the dimension line ends. Currently always
   *  empty — end ticks ("hammers") were removed by request; the field stays
   *  so renderers keep working and ticks can be reintroduced per-kind. */
  ticks: DimSegment[]
  /** Filled arrowhead triangles (overall-width style). */
  arrows: CadPoint[][]
  /** Label anchor ON the dimension line (its midpoint). Renderers nudge the
   *  text off the line by a few SCREEN pixels per `labelPlacement`, so the
   *  label hugs the line at any zoom level. */
  labelAt: CadPoint
  labelPlacement: DimLabelPlacement
  placement: "inside" | "outside"
}

type OutsideSide = "above" | "below" | "left" | "right"

type Pending = {
  row: ResolvedMeasurement
  orient: "h" | "v" | "s" | "l"
  side: "inside" | OutsideSide | "outward"
  span: number
}

function boundsCenter(bounds: CadBounds): CadPoint {
  return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 }
}

function classify(row: ResolvedMeasurement, bounds: CadBounds): Pending | null {
  const center = boundsCenter(bounds)
  // Seam legs (a slope's width/height pair, generated or drawn with the 90°
  // tool) must draw exactly where the seam is — the two legs of the L — never
  // pushed outside the panel.
  const generatedRole = row.generatedRole ?? ""
  const pointToPointLeg = (
    generatedRole.startsWith("seam:") ||
    generatedRole.startsWith("curve:") ||
    generatedRole.startsWith("curve-detail:")
  )

  // Only intentional construction legs stay in place. Ordinary manual and
  // generated dimensions both use an outside lane; this is what keeps the
  // source CAD silhouette readable in the Odoo image.
  const drawInPlace = pointToPointLeg

  if (row.kind === "horizontal") {
    const span = Math.abs(row.p2Point.x - row.p1Point.x)
    if (span <= 0) return null
    // Keep intentional seam legs on their measured construction. All other
    // dimensions use an outside lane so the original pattern edge remains
    // readable, including full-width and interior feature widths.
    if (drawInPlace) return { row, orient: "h", side: "inside", span }
    return { row, orient: "h", side: row.p1Point.y >= center.y ? "above" : "below", span }
  }

  if (row.kind === "vertical") {
    const span = Math.abs(row.p2Point.y - row.p1Point.y)
    if (span <= 0) return null
    if (drawInPlace) return { row, orient: "v", side: "inside", span }
    return { row, orient: "v", side: row.p1Point.x >= center.x ? "right" : "left", span }
  }

  if (row.kind === "straight") {
    const span = Math.hypot(row.p2Point.x - row.p1Point.x, row.p2Point.y - row.p1Point.y)
    if (span <= 0) return null
    // Legacy diagonal dims (no longer generated): offset generated ones outward
    // and manual ones by the same close parallel gap used by straight manual
    // measurements so the red stroke does not disappear into the CAD edge.
    return { row, orient: "s", side: row.generated ? "outward" : "inside", span }
  }

  if (row.kind === "lshape") {
    const span = Math.abs(row.p2Point.x - row.p1Point.x) + Math.abs(row.p2Point.y - row.p1Point.y)
    if (span <= 0) return null
    return { row, orient: "l", side: "inside", span }
  }

  return null
}

function labelPlacementForNormal(normal: CadPoint): DimLabelPlacement {
  if (Math.abs(normal.x) >= Math.abs(normal.y)) return normal.x >= 0 ? "right" : "left"
  return normal.y >= 0 ? "above" : "below"
}

/**
 * Plan the tech-pack drawing for one panel's measurements.
 *
 * `rows` must all belong to the same panel and `bounds` be that panel's
 * bounds. `horizontal`, `vertical`, `lshape` (90°) and legacy `straight`
 * measurements are planned; other kinds (outline, multi) are skipped and keep
 * their existing rendering.
 */
export function planPanelDimensions(rows: ResolvedMeasurement[], bounds: CadBounds): Map<string, DimensionPlan> {
  const plans = new Map<string, DimensionPlan>()
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const ref = Math.max(width, height)
  if (!(ref > 0)) return plans

  // Keep generated dimensions close to the pattern while leaving enough room
  // for labels. Large offsets made stacked width/height POMs feel detached
  // from the exact deviation points they measure.
  const baseOffset = ref * 0.035
  const stepOffset = ref * 0.032
  // Manual dimensions should read as a second line beside the measured edge,
  // not as a red stroke painted over it. This is intentionally small and in
  // world units so it is also reflected in the spec-sheet export.
  const manualOffset = Math.min(ref * 0.012, 0.16)
  const center = boundsCenter(bounds)

  const pending = rows
    .map(row => classify(row, bounds))
    .filter((item): item is Pending => item !== null)

  // Stack outside dimensions per side: shorter spans sit closest to the panel
  // so longer witness lines never cross a nearer dimension line.
  const offsets = new Map<string, number>()
  for (const side of ["above", "below", "left", "right"] as const) {
    const group = pending
      .filter(item => item.side === side)
      .sort((a, b) => a.span - b.span)
    group.forEach((item, slot) => {
      offsets.set(item.row.id, baseOffset + slot * stepOffset)
    })
  }

  // Generated feature widths can be nested on the exact same baseline (for
  // example R, N and E sharing one left datum). Keep their true endpoints, but
  // stagger the drawn lines above/below that baseline so neither lines nor
  // labels cover each other. Merely touching end-to-end widths are not grouped.
  const insideLineOffsets = new Map<string, number>()
  const overlapTolerance = Math.max(ref * 0.0002, 0.005)
  const stackableHorizontals = pending.filter(item => (
    item.orient === "h" &&
    item.side === "inside" &&
    item.row.generated === true &&
    /^(?:body|shape\d+|bbox):/.test(item.row.generatedRole ?? "") &&
    (item.row.lineOffsetIn ?? 0) === 0
  ))
  const remaining = new Set(stackableHorizontals)
  while (remaining.size > 0) {
    const seed = remaining.values().next().value as Pending
    remaining.delete(seed)
    const cluster = [seed]
    const queue = [seed]
    while (queue.length > 0) {
      const current = queue.shift()!
      const currentLeft = Math.min(current.row.p1Point.x, current.row.p2Point.x)
      const currentRight = Math.max(current.row.p1Point.x, current.row.p2Point.x)
      for (const candidate of [...remaining]) {
        if (Math.abs(candidate.row.p1Point.y - current.row.p1Point.y) > overlapTolerance) continue
        const candidateLeft = Math.min(candidate.row.p1Point.x, candidate.row.p2Point.x)
        const candidateRight = Math.max(candidate.row.p1Point.x, candidate.row.p2Point.x)
        const overlap = Math.min(currentRight, candidateRight) - Math.max(currentLeft, candidateLeft)
        if (overlap <= overlapTolerance) continue
        remaining.delete(candidate)
        cluster.push(candidate)
        queue.push(candidate)
      }
    }
    if (cluster.length < 2) continue
    cluster.sort((a, b) => b.span - a.span)
    cluster.forEach((item, slot) => {
      if (slot === 0) return
      const distance = Math.ceil(slot / 2) * stepOffset
      insideLineOffsets.set(item.row.id, slot % 2 === 1 ? distance : -distance)
    })
  }

  for (const item of pending) {
    const { row } = item
    const fixedSeamLeg = (row.generatedRole ?? "").startsWith("seam:")

    // User-dragged perpendicular shift of the dimension line (visual only).
    const lineOff = row.lineOffsetIn ?? 0

    if (item.orient === "h") {
      const x1 = Math.min(row.p1Point.x, row.p2Point.x)
      const x2 = Math.max(row.p1Point.x, row.p2Point.x)
      const autoLineOff = insideLineOffsets.get(row.id) ?? 0
      // Ordinary dimensions are routed into the outside lane selected above;
      // seam legs remain in place and can still be shifted deliberately.
      const manualDirection = Math.sign(row.p1Point.y - center.y) || 1
      const manualLineOff = row.generated === true || fixedSeamLeg ? 0 : manualDirection * manualOffset
      const effectiveLineOff = lineOff + autoLineOff + manualLineOff
      const y = row.p1Point.y + effectiveLineOff
      const midX = (x1 + x2) / 2

      if (item.side === "inside") {
        // A shifted in-place line gains witness lines back to its points.
        const extensions: DimSegment[] = effectiveLineOff === 0
          ? []
          : [row.p1Point, row.p2Point].map(point => (
              [{ x: point.x, y: point.y }, { x: point.x, y }] as DimSegment
            ))
        plans.set(row.id, {
          id: row.id,
          label: row.label,
          line: [{ x: x1, y }, { x: x2, y }],
          extensions,
          ticks: [],
          arrows: [],
          labelAt: { x: midX, y },
          labelPlacement: effectiveLineOff < 0 ? "below" : "above",
          placement: "inside",
        })
        continue
      }

      const offset = offsets.get(row.id) ?? baseOffset
      const below = item.side === "below"
      // Keep the dimension beside its own detected point line. Routing from a
      // panel boundary creates long witness lines through unrelated POMs.
      const yLine = row.p1Point.y + (below ? -offset : offset) + lineOff
      // Start at the actual measured endpoints, even when they sit inside the
      // panel bounds. Starting at the bounding edge makes the connector look
      // detached and hides which geometry the dimension really measures.
      const extensions: DimSegment[] = [row.p1Point, row.p2Point].map(point => (
        [{ x: point.x, y: point.y }, { x: point.x, y: yLine }] as DimSegment
      ))
      plans.set(row.id, {
        id: row.id,
        label: row.label,
        line: [{ x: x1, y: yLine }, { x: x2, y: yLine }],
        extensions,
        ticks: [],
        arrows: [],
        labelAt: { x: midX, y: yLine },
        labelPlacement: below ? "below" : "above",
        placement: "outside",
      })
      continue
    }

    if (item.orient === "v") {
      const y1 = Math.min(row.p1Point.y, row.p2Point.y)
      const y2 = Math.max(row.p1Point.y, row.p2Point.y)
      // Ordinary dimensions are routed into the outside lane selected above;
      // seam legs remain in place and can still be shifted deliberately.
      const manualDirection = Math.sign(row.p1Point.x - center.x) || 1
      const manualLineOff = row.generated === true || fixedSeamLeg ? 0 : manualDirection * manualOffset
      const effectiveLineOff = lineOff + manualLineOff
      const x = row.p1Point.x + effectiveLineOff
      const midY = (y1 + y2) / 2

      if (item.side === "inside") {
        // A shifted in-place line gains witness lines back to its points.
        const extensions: DimSegment[] = effectiveLineOff === 0
          ? []
          : [row.p1Point, row.p2Point].map(point => (
              [{ x: point.x, y: point.y }, { x, y: point.y }] as DimSegment
            ))
        plans.set(row.id, {
          id: row.id,
          label: row.label,
          line: [{ x, y: y1 }, { x, y: y2 }],
          extensions,
          ticks: [],
          arrows: [],
          labelAt: { x, y: midY },
          labelPlacement: "right",
          placement: "inside",
        })
        continue
      }

      const offset = offsets.get(row.id) ?? baseOffset
      const left = item.side === "left"
      // Keep the dimension beside its own detected point line so its witness
      // lines do not stretch across other measurements such as U/V.
      const xLine = row.p1Point.x + (left ? -offset : offset) + lineOff
      // Connect all the way back to the real points rather than beginning at
      // the panel's bounding edge, which can leave the dimension floating.
      const extensions: DimSegment[] = [row.p1Point, row.p2Point].map(point => (
        [{ x: point.x, y: point.y }, { x: xLine, y: point.y }] as DimSegment
      ))
      plans.set(row.id, {
        id: row.id,
        label: row.label,
        line: [{ x: xLine, y: y1 }, { x: xLine, y: y2 }],
        extensions,
        ticks: [],
        arrows: [],
        labelAt: { x: xLine, y: midY },
        labelPlacement: left ? "left" : "right",
        placement: "outside",
      })
      continue
    }

    if (item.orient === "l") {
      // 90° L-shape: a vertical leg p1→corner and a horizontal leg corner→p2
      // (same corner convention as measurement resolution / hit-testing).
      const corner = { x: row.p1Point.x, y: row.p2Point.y }
      const center = boundsCenter(bounds)
      const pushX = Math.sign(corner.x - center.x) || 1
      const pushY = Math.sign(corner.y - center.y) || 1
      const placement: DimLabelPlacement =
        Math.abs(corner.x - center.x) >= Math.abs(corner.y - center.y)
          ? (pushX > 0 ? "right" : "left")
          : (pushY > 0 ? "above" : "below")
      plans.set(row.id, {
        id: row.id,
        label: row.label,
        line: [{ x: row.p1Point.x, y: row.p1Point.y }, corner],
        line2: [corner, { x: row.p2Point.x, y: row.p2Point.y }],
        extensions: [],
        ticks: [],
        arrows: [],
        labelAt: corner,
        labelPlacement: placement,
        placement: "inside",
      })
      continue
    }

    // Straight (seam) dimension — legacy documents only.
    const dx = row.p2Point.x - row.p1Point.x
    const dy = row.p2Point.y - row.p1Point.y
    const length = Math.hypot(dx, dy)
    if (!(length > 0)) continue
    let nx = -dy / length
    let ny = dx / length
    const mid = { x: (row.p1Point.x + row.p2Point.x) / 2, y: (row.p1Point.y + row.p2Point.y) / 2 }
    // Point the normal away from the panel center so the offset goes outward.
    if ((mid.x - center.x) * nx + (mid.y - center.y) * ny < 0) {
      nx = -nx
      ny = -ny
    }

    const offset = item.side === "outward" ? ref * 0.04 : manualOffset
    const a = { x: row.p1Point.x + nx * offset, y: row.p1Point.y + ny * offset }
    const b = { x: row.p2Point.x + nx * offset, y: row.p2Point.y + ny * offset }
    const extensions: DimSegment[] = offset > 0
      ? [
          [{ x: row.p1Point.x, y: row.p1Point.y }, a],
          [{ x: row.p2Point.x, y: row.p2Point.y }, b],
        ]
      : []
    plans.set(row.id, {
      id: row.id,
      label: row.label,
      line: [a, b],
      extensions,
      ticks: [],
      arrows: [],
      labelAt: { x: mid.x + nx * offset, y: mid.y + ny * offset },
      labelPlacement: labelPlacementForNormal({ x: nx, y: ny }),
      placement: item.side === "outward" ? "outside" : "inside",
    })
  }

  return plans
}

/**
 * Group resolved measurements by their panel and plan each group against that
 * panel's bounds. Measurements with no resolvable panel fall back to the
 * bounding box of their own two points.
 */
export function planDocumentDimensions(
  rows: ResolvedMeasurement[],
  panelBounds: Map<string, CadBounds>,
): Map<string, DimensionPlan> {
  const byPanel = new Map<string, ResolvedMeasurement[]>()
  for (const row of rows) {
    const panelId = row.lockedToPanelId
      ?? row.p1Point.lockedToPanelId
      ?? row.p2Point.lockedToPanelId
      ?? "__loose__"
    const list = byPanel.get(panelId)
    if (list) list.push(row)
    else byPanel.set(panelId, [row])
  }

  const plans = new Map<string, DimensionPlan>()
  for (const [panelId, panelRows] of byPanel) {
    const bounds = panelBounds.get(panelId) ?? looseBounds(panelRows)
    for (const [id, plan] of planPanelDimensions(panelRows, bounds)) plans.set(id, plan)
  }
  return plans
}

function looseBounds(rows: ResolvedMeasurement[]): CadBounds {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const row of rows) {
    for (const point of [row.p1Point, row.p2Point]) {
      minX = Math.min(minX, point.x)
      minY = Math.min(minY, point.y)
      maxX = Math.max(maxX, point.x)
      maxY = Math.max(maxY, point.y)
    }
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 10, maxY: 10 }
  return { minX, minY, maxX: Math.max(maxX, minX + 1), maxY: Math.max(maxY, minY + 1) }
}
