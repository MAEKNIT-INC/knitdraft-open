import type { CadPanel } from "./pattern-cad-kernel"
import { addDxfMeasurements, DXF_MEASUREMENT_LAYER, type DxfMeasurementOptions } from "./pattern-cad-dxf-measurements"

// Export the edited panel as one block, including all pieces in a panel group.
// Classic POLYLINE/VERTEX records also allow the CAD app to re-import the file.
export function panelToDxf(sourcePanel: CadPanel, options?: DxfMeasurementOptions): string {
  return panelsToDxf([sourcePanel], options)
}

/** Export every edited panel at its original coordinates, in separate DXF blocks. */
export function panelsToDxf(sourcePanels: CadPanel[], options?: DxfMeasurementOptions): string {
  // Geometry-only exports omit callouts. Measurement-inclusive exports retain
  // imported annotations on panels with no editable replacement measurements.
  const panels = sourcePanels.map(panel => {
    const replacesCallouts = options?.measurements.some(row => (
      (row.lockedToPanelId || row.p1Point.lockedToPanelId || row.p2Point.lockedToPanelId) === panel.id
    ))
    if (options && !replacesCallouts) return panel
    const geometry = {
      ...panel,
      entities: panel.entities.filter(entity => entity.layer !== DXF_MEASUREMENT_LAYER),
      texts: panel.texts.filter(text => text.layer !== DXF_MEASUREMENT_LAYER),
    }
    return options ? addDxfMeasurements(geometry, options) : geometry
  })
  const lines: string[] = []
  function pair(code: number, value: string | number) {
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new Error("This panel contains invalid coordinates and cannot be exported.")
    }
    lines.push(String(code), String(value).replace(/[\r\n\x00]/g, " "))
  }
  function point(x: number, y: number, code = 10) {
    pair(code, x)
    pair(code + 10, y)
    pair(code + 20, 0)
  }
  pair(0, "SECTION"); pair(2, "HEADER")
  pair(9, "$ACADVER"); pair(1, "AC1009")
  pair(9, "$INSUNITS"); pair(70, 1)
  pair(9, "$MEASUREMENT"); pair(70, 0)
  pair(0, "ENDSEC")

  const layers = new Set(["0", ...panels.flatMap(panel => [...panel.entities.map(e => e.layer || "0"), ...panel.texts.map(t => t.layer || "0")])])
  pair(0, "SECTION"); pair(2, "TABLES")
  pair(0, "TABLE"); pair(2, "LAYER"); pair(70, layers.size)
  for (const layer of layers) {
    pair(0, "LAYER"); pair(2, layer); pair(70, 0); pair(62, layer === DXF_MEASUREMENT_LAYER ? 1 : 7); pair(6, "CONTINUOUS")
  }
  pair(0, "ENDTAB"); pair(0, "ENDSEC")

  pair(0, "SECTION"); pair(2, "BLOCKS")
  for (const [index, panel] of panels.entries()) {
    const blockName = index === 0 ? "PANEL" : `PANEL_${index + 1}`
    pair(0, "BLOCK"); pair(8, "0"); pair(2, blockName); pair(70, 0)
    point(0, 0)
    pair(3, blockName); pair(1, "")
    for (const entity of panel.entities) {
      const layer = entity.layer || "0"
      if (entity.type === "line") {
        pair(0, "LINE"); pair(8, layer)
        point(entity.p1.x, entity.p1.y)
        point(entity.p2.x, entity.p2.y, 11)
      } else {
        pair(0, "POLYLINE"); pair(8, layer); pair(66, 1)
        point(0, 0)
        pair(70, entity.closed ? 1 : 0)
        for (const vertex of entity.points) {
          pair(0, "VERTEX"); pair(8, layer)
          point(vertex.x, vertex.y)
          pair(70, 0)
        }
        pair(0, "SEQEND"); pair(8, layer)
      }
    }
    for (const text of panel.texts) {
      pair(0, "TEXT"); pair(8, text.layer || "0")
      point(text.x, text.y)
      pair(40, text.height && text.height > 0 ? text.height : 0.2)
      pair(1, text.text)
    }
    pair(0, "ENDBLK"); pair(8, "0")
  }
  pair(0, "ENDSEC")
  pair(0, "SECTION"); pair(2, "ENTITIES")
  for (const index of panels.keys()) {
    pair(0, "INSERT"); pair(8, "0"); pair(2, index === 0 ? "PANEL" : `PANEL_${index + 1}`)
    point(0, 0)
  }
  pair(0, "ENDSEC"); pair(0, "EOF")
  return `${lines.join("\r\n")}\r\n`
}
