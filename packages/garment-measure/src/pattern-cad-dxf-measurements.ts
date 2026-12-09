import { formatMeasurement, type MeasurementUnit } from "./pattern-cad-units"
import { planPanelDimensions } from "./pattern-cad-dimensions"
import { formatStitchLabel } from "./pattern-cad-stitch-label"
import type { CadEntity, CadPanel, CadPoint, CadText, ResolvedMeasurement } from "./pattern-cad-kernel"

export const DXF_MEASUREMENT_LAYER = "MAEKNIT_MEASUREMENTS"

export type DxfMeasurementOptions = {
  displayUnit?: MeasurementUnit
  measurements: ResolvedMeasurement[]
  needlesPerInch: number
  rowsPerInch: number
}

// Emit portable LINE/POLYLINE/TEXT primitives, so measurement callouts remain
// visible even in DXF readers that do not support native DIMENSION entities.
export function addDxfMeasurements(panel: CadPanel, options: DxfMeasurementOptions): CadPanel {
  const rows = options.measurements.filter(row =>
    (row.lockedToPanelId || row.p1Point.lockedToPanelId || row.p2Point.lockedToPanelId) === panel.id,
  )
  const plans = planPanelDimensions(rows, panel.bounds)
  const entities: CadEntity[] = [...panel.entities]
  const texts: CadText[] = [...panel.texts]
  const height = 0.25
  function line(a: CadPoint, b: CadPoint) {
    entities.push({ id: `dimension-${entities.length}`, type: "line", layer: DXF_MEASUREMENT_LAYER, p1: a, p2: b })
  }
  for (const row of rows) {
    const plan = plans.get(row.id)
    let anchor: CadPoint
    let alignment: "left" | "right" | "center" = "center"
    if (plan) {
      for (const [a, b] of [plan.line, ...(plan.line2 ? [plan.line2] : []), ...plan.extensions, ...plan.ticks]) line(a, b)
      for (const arrow of plan.arrows) {
        entities.push({ id: `dimension-${entities.length}`, type: "polyline", points: arrow, closed: true, layer: DXF_MEASUREMENT_LAYER })
      }
      anchor = { ...plan.labelAt }
      if (plan.labelPlacement === "above") anchor.y += height * 1.8
      else if (plan.labelPlacement === "below") anchor.y -= height * 1.2
      else if (plan.labelPlacement === "left") { anchor.x -= height; alignment = "right" }
      else { anchor.x += height; alignment = "left" }
    } else if (row.kind === "outline" && row.path && row.path.length > 1) {
      entities.push({ id: `dimension-${entities.length}`, type: "polyline", points: row.path, closed: false, layer: DXF_MEASUREMENT_LAYER })
      anchor = { ...row.path[Math.floor(row.path.length / 2)] }
      anchor.y += height * 1.8
    } else {
      const a = row.p1Point, b = row.p2Point
      if (row.kind === "lshape") {
        const corner = { x: a.x, y: b.y }
        line(a, corner); line(corner, b)
        anchor = { x: corner.x + height, y: corner.y + height * 1.8 }
      } else {
        line(a, b)
        anchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + height * 1.8 }
      }
    }
    anchor.x += row.labelOffset?.x ?? 0
    anchor.y += row.labelOffset?.y ?? 0
    const valueText = `${row.label}: ${formatMeasurement(row.valueIn, options.displayUnit)} ${options.displayUnit ?? "in"}`
    const countText = formatStitchLabel(row.valueIn, options.needlesPerInch, options.rowsPerInch, row)
    const textX = (text: string, size: number) => {
      const width = text.length * size * 0.6
      return anchor.x - (alignment === "right" ? width : alignment === "center" ? width / 2 : 0)
    }
    texts.push({ id: `dimension-label-${row.id}`, layer: DXF_MEASUREMENT_LAYER, x: textX(valueText, height), y: anchor.y, height, text: valueText })
    texts.push({ id: `dimension-counts-${row.id}`, layer: DXF_MEASUREMENT_LAYER, x: textX(countText, height * 0.8), y: anchor.y - height * 1.25, height: height * 0.8, text: countText })
  }
  return { ...panel, entities, texts }
}
