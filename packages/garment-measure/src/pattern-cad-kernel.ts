export type CadPoint = { x: number; y: number }

export type CadEntity =
  | { id: string; type: "polyline"; layer?: string; points: CadPoint[]; closed: boolean }
  | { id: string; type: "line"; layer?: string; p1: CadPoint; p2: CadPoint }

export type CadText = {
  id: string
  layer?: string
  x: number
  y: number
  text: string
  height?: number
}

export type CadBounds = {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export type CadPanel = {
  id: string
  name: string
  size?: string
  quantity?: string
  entities: CadEntity[]
  texts: CadText[]
  bounds: CadBounds
  sourceVertexCount: number
  simplifiedVertexCount: number
}

export type CadDocument = {
  panels: CadPanel[]
  bounds: CadBounds
  units: "in"
  sourceVertexCount: number
  simplifiedVertexCount: number
}

export type MeasurementPoint = {
  id: string
  label: string
  x: number
  y: number
  lockedToPanelId?: string
}

// "pen" is a tool-side kind only. It persists as an orthogonal measurement
// when the snapped endpoints share an axis, or as "straight" when Shift is
// used to preserve two points on different lines.
export type MeasurementKind = "auto" | "straight" | "multi" | "pen" | "horizontal" | "vertical" | "lshape" | "outline"

export type Measurement = {
  id: string
  label: string
  kind: MeasurementKind
  p1: string
  p2: string
  path?: CadPoint[]
  valueOverrideIn?: number
  labelOffset?: CadPoint
  // Visual-only perpendicular shift of the dimension LINE (inches): horizontal
  // lines slide up/down, vertical lines left/right. Witness lines reconnect the
  // shifted line to the measured points; the value never changes.
  lineOffsetIn?: number
  lockedToPanelId?: string
  generated?: boolean
  generatedAxis?: "horizontal" | "vertical"
  // Stable identity of an auto-generated measurement within a panel (e.g.
  // "shape0:height", "body:width@0.25", "seam:shoulder"). Lets re-generation
  // update the matching measurement in place when a panel has several of the
  // same axis.
  generatedRole?: string
  lastGeneratedValueIn?: number
  changedSinceLastGenerate?: boolean
  // Set once the user manually moves an endpoint (or overrides the value) of a
  // generated measurement. Re-generation must never reposition or delete these —
  // the user's placement wins over the auto-generator from then on.
  userAdjusted?: boolean
}

export type ResolvedMeasurement = Measurement & {
  valueIn: number
  dxIn: number
  dyIn: number
  p1Point: MeasurementPoint
  p2Point: MeasurementPoint
}

type DxfPair = { code: string; value: string }

const SUPPORTED_ENTITY_TYPES = new Set(["POLYLINE", "LINE", "TEXT", "MTEXT"])

export function uid(prefix = "cad") {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`
}

export function emptyBounds(): CadBounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
}

export function expandBounds(bounds: CadBounds, point: CadPoint): CadBounds {
  return {
    minX: Math.min(bounds.minX, point.x),
    minY: Math.min(bounds.minY, point.y),
    maxX: Math.max(bounds.maxX, point.x),
    maxY: Math.max(bounds.maxY, point.y),
  }
}

export function unionBounds(items: CadBounds[]): CadBounds {
  // expandBounds is pure (returns a new bounds), so its result must be captured —
  // reassign each time or the union collapses to the empty/fallback box.
  let bounds = emptyBounds()
  for (const item of items) {
    bounds = expandBounds(bounds, { x: item.minX, y: item.minY })
    bounds = expandBounds(bounds, { x: item.maxX, y: item.maxY })
  }
  return normalizeBounds(bounds)
}

export function normalizeBounds(bounds: CadBounds): CadBounds {
  if (!Number.isFinite(bounds.minX)) return { minX: 0, minY: 0, maxX: 10, maxY: 10 }
  if (bounds.minX === bounds.maxX) bounds.maxX += 1
  if (bounds.minY === bounds.maxY) bounds.maxY += 1
  return bounds
}

export function getEntityPoints(entity: CadEntity): CadPoint[] {
  return entity.type === "line" ? [entity.p1, entity.p2] : entity.points
}

export function getEntityBounds(entity: CadEntity): CadBounds {
  let bounds = emptyBounds()
  for (const point of getEntityPoints(entity)) bounds = expandBounds(bounds, point)
  return normalizeBounds(bounds)
}

export type CadEntitySegment = {
  index: number
  p1: CadPoint
  p2: CadPoint
}

export type CadEndpointEdit = {
  entityId: string
  segmentIndex: number
  endpoint: "p1" | "p2"
  point: CadPoint
}

export function getCadEntitySegments(entity: CadEntity): CadEntitySegment[] {
  if (entity.type === "line") return [{ index: 0, p1: entity.p1, p2: entity.p2 }]
  const segments: CadEntitySegment[] = []
  for (let index = 1; index < entity.points.length; index += 1) {
    segments.push({ index: index - 1, p1: entity.points[index - 1], p2: entity.points[index] })
  }
  if (entity.closed && entity.points.length > 2) {
    segments.push({
      index: entity.points.length - 1,
      p1: entity.points[entity.points.length - 1],
      p2: entity.points[0],
    })
  }
  return segments
}

export function cadEntitySegmentDeletionId(entity: CadEntity, segmentIndex: number): string {
  return entity.type === "line" ? entity.id : `${entity.id}#segment:${segmentIndex}`
}

/**
 * Apply persisted CAD eraser references. Deleting one segment from a polyline
 * breaks that polyline into independent line entities, preserving every other
 * segment so later clicks can remove them individually as well.
 */
export function applyCadEntityDeletions(document: CadDocument, deletionIds: string[]): CadDocument {
  if (deletionIds.length === 0) return document
  const deleted = new Set(deletionIds)
  const panels = document.panels.map(panel => {
    const entities = panel.entities.flatMap((entity): CadEntity[] => {
      // Backward compatibility for scenes saved by the old whole-entity eraser.
      if (deleted.has(entity.id)) return []
      if (entity.type === "line") return [entity]

      const segments = getCadEntitySegments(entity)
      const hasDeletedSegment = segments.some(segment => deleted.has(cadEntitySegmentDeletionId(entity, segment.index)))
      if (!hasDeletedSegment) return [entity]

      return segments
        .filter(segment => !deleted.has(cadEntitySegmentDeletionId(entity, segment.index)))
        .map(segment => ({
          id: cadEntitySegmentDeletionId(entity, segment.index),
          type: "line" as const,
          layer: entity.layer,
          p1: segment.p1,
          p2: segment.p2,
        }))
    })
    const bounds = entities.length > 0
      ? unionBounds(entities.map(getEntityBounds))
      : panel.bounds
    return { ...panel, entities, bounds }
  })
  const nonEmptyPanels = panels.filter(panel => panel.entities.length > 0)
  return {
    ...document,
    panels,
    bounds: nonEmptyPanels.length > 0 ? unionBounds(nonEmptyPanels.map(panel => panel.bounds)) : document.bounds,
  }
}

/**
 * Reapply saved endpoint drags to parsed DXF geometry. Segment identity stays
 * stable across reloads because the editor tags source entities before this
 * function runs. Extending a closed polyline vertex also keeps its neighboring
 * segment connected because both segments share the same point object index.
 */
export function applyCadEndpointEdits(document: CadDocument, edits: CadEndpointEdit[]): CadDocument {
  if (edits.length === 0) return document
  const panels = document.panels.map(panel => {
    let changed = false
    const entities = panel.entities.map(entity => {
      const entityEdits = edits.filter(edit => edit.entityId === entity.id)
      if (entityEdits.length === 0) return entity
      if (entity.type === "line") {
        const next = { ...entity, p1: { ...entity.p1 }, p2: { ...entity.p2 } }
        for (const edit of entityEdits) {
          if (edit.segmentIndex !== 0) continue
          next[edit.endpoint] = { ...edit.point }
          changed = true
        }
        return next
      }

      const points = entity.points.map(point => ({ ...point }))
      for (const edit of entityEdits) {
        if (edit.segmentIndex < 0 || edit.segmentIndex >= getCadEntitySegments(entity).length) continue
        const pointIndex = edit.endpoint === "p1"
          ? edit.segmentIndex
          : (edit.segmentIndex + 1) % points.length
        points[pointIndex] = { ...edit.point }
        changed = true
      }
      return { ...entity, points }
    })
    if (!changed) return panel
    return {
      ...panel,
      entities,
      bounds: entities.length > 0 ? unionBounds(entities.map(getEntityBounds)) : panel.bounds,
    }
  })
  const changed = panels.some((panel, index) => panel !== document.panels[index])
  if (!changed) return document
  const nonEmptyPanels = panels.filter(panel => panel.entities.length > 0)
  return {
    ...document,
    panels,
    bounds: nonEmptyPanels.length > 0 ? unionBounds(nonEmptyPanels.map(panel => panel.bounds)) : document.bounds,
  }
}

/** Restore both kinds of geometry edits in their required order on reload. */
export function restoreCadGeometryEdits(
  document: CadDocument,
  deletionIds: string[],
  endpointEdits: CadEndpointEdit[],
): CadDocument {
  const sourceEntityEdits = endpointEdits.filter(edit => !edit.entityId.includes("#segment:"))
  const splitSegmentEdits = endpointEdits.filter(edit => edit.entityId.includes("#segment:"))
  return applyCadEndpointEdits(
    applyCadEntityDeletions(applyCadEndpointEdits(document, sourceEntityEdits), deletionIds),
    splitSegmentEdits,
  )
}

function parsePairs(text: string): DxfPair[] {
  const lines = text.split(/\r?\n/)
  const pairs: DxfPair[] = []
  for (let i = 0; i < lines.length - 1;) {
    const code = lines[i].trim()
    // Some garment exports add blank separators between code/value pairs.
    // Skip only blank code lines: empty values (such as BLOCK's code 1)
    // are valid and must still consume their own line.
    if (!code) {
      i += 1
      continue
    }
    pairs.push({ code, value: lines[i + 1].trim() })
    i += 2
  }
  return pairs
}

function parseFloatValue(value: string): number | undefined {
  const num = Number.parseFloat(value)
  return Number.isFinite(num) ? num : undefined
}

function readEntityPairs(pairs: DxfPair[], start: number) {
  const out: DxfPair[] = []
  let i = start
  while (i < pairs.length && pairs[i].code !== "0") {
    out.push(pairs[i])
    i += 1
  }
  return { pairs: out, next: i }
}

function firstValue(entityPairs: DxfPair[], code: string): string | undefined {
  return entityPairs.find(pair => pair.code === code)?.value
}

function firstNumber(entityPairs: DxfPair[], code: string): number | undefined {
  const value = firstValue(entityPairs, code)
  return value == null ? undefined : parseFloatValue(value)
}

function extractPanelMeta(blockName: string, texts: CadText[]) {
  const pieceText = texts.find(t => t.text.toUpperCase().startsWith("PIECE NAME:"))?.text
  const sizeText = texts.find(t => t.text.toUpperCase().startsWith("SIZE:"))?.text
  const quantityText = texts.find(t => t.text.toUpperCase().startsWith("QUANTITY:"))?.text
  return {
    name: pieceText?.replace(/^PIECE NAME:\s*/i, "").trim() || blockName,
    size: sizeText?.replace(/^SIZE:\s*/i, "").trim(),
    quantity: quantityText?.replace(/^QUANTITY:\s*/i, "").trim(),
  }
}

function parseText(entityPairs: DxfPair[], id: string): CadText | null {
  const x = firstNumber(entityPairs, "10")
  const y = firstNumber(entityPairs, "20")
  const text = firstValue(entityPairs, "1") || firstValue(entityPairs, "3")
  if (x == null || y == null || !text) return null
  return {
    id,
    layer: firstValue(entityPairs, "8"),
    x,
    y,
    text,
    height: firstNumber(entityPairs, "40"),
  }
}

function parseLine(entityPairs: DxfPair[], id: string): CadEntity | null {
  const x1 = firstNumber(entityPairs, "10")
  const y1 = firstNumber(entityPairs, "20")
  const x2 = firstNumber(entityPairs, "11")
  const y2 = firstNumber(entityPairs, "21")
  if (x1 == null || y1 == null || x2 == null || y2 == null) return null
  return {
    id,
    type: "line",
    layer: firstValue(entityPairs, "8"),
    p1: { x: x1, y: y1 },
    p2: { x: x2, y: y2 },
  }
}

function readPolyline(pairs: DxfPair[], start: number, id: string) {
  const header = readEntityPairs(pairs, start)
  const flags = firstNumber(header.pairs, "70") ?? 0
  const layer = firstValue(header.pairs, "8")
  const points: CadPoint[] = []
  let i = header.next
  while (i < pairs.length) {
    if (pairs[i].code !== "0") {
      i += 1
      continue
    }
    const tag = pairs[i].value
    if (tag === "SEQEND") {
      i += 1
      break
    }
    if (tag === "ENDBLK" || tag === "ENDSEC" || SUPPORTED_ENTITY_TYPES.has(tag)) break
    i += 1
    if (tag !== "VERTEX") {
      const skipped = readEntityPairs(pairs, i)
      i = skipped.next
      continue
    }
    const vertex = readEntityPairs(pairs, i)
    const x = firstNumber(vertex.pairs, "10")
    const y = firstNumber(vertex.pairs, "20")
    if (x != null && y != null) points.push({ x, y })
    i = vertex.next
  }
  const entity: CadEntity | null = points.length > 1
    ? { id, type: "polyline", layer, points, closed: (flags & 1) === 1 }
    : null
  return { entity, next: i }
}

export function parseDxfDocument(text: string, simplifyTolerance = 0.03): CadDocument {
  const pairs = parsePairs(text)
  const panels: CadPanel[] = []
  let current:
    | {
        blockName: string
        entities: CadEntity[]
        texts: CadText[]
        sourceVertexCount: number
      }
    | null = null

  function finishCurrent() {
    if (!current) return
    const visibleEntities = current.entities.filter(entity => getEntityPoints(entity).length > 0)
    if (visibleEntities.length === 0) {
      current = null
      return
    }
    const simplifiedEntities = visibleEntities.map(entity => {
      if (entity.type !== "polyline") return entity
      const simplified = simplifyPoints(entity.points, simplifyTolerance)
      return { ...entity, points: simplified }
    })
    const bounds = unionBounds(simplifiedEntities.map(getEntityBounds))
    const meta = extractPanelMeta(current.blockName, current.texts)
    const simplifiedVertexCount = simplifiedEntities.reduce((sum, entity) => sum + getEntityPoints(entity).length, 0)
    panels.push({
      // Deterministic, position-based id so a piece keeps the same id across
      // re-parses of the same DXF. Saved panel groups reference these ids, so a
      // random id here would break restore on reload (groups resolve to nothing).
      id: `piece-${panels.length}`,
      name: meta.name,
      size: meta.size,
      quantity: meta.quantity,
      entities: simplifiedEntities,
      texts: current.texts,
      bounds,
      sourceVertexCount: current.sourceVertexCount,
      simplifiedVertexCount,
    })
    current = null
  }

  for (let i = 0; i < pairs.length; i += 1) {
    const pair = pairs[i]
    if (pair.code !== "0") continue
    const tag = pair.value

    if (tag === "BLOCK") {
      finishCurrent()
      const block = readEntityPairs(pairs, i + 1)
      current = {
        blockName: firstValue(block.pairs, "2") || `Panel ${panels.length + 1}`,
        entities: [],
        texts: [],
        sourceVertexCount: 0,
      }
      i = block.next - 1
      continue
    }

    if (tag === "ENDBLK") {
      finishCurrent()
      continue
    }

    if (!current) continue

    if (tag === "POLYLINE") {
      const result = readPolyline(pairs, i + 1, uid("poly"))
      if (result.entity) {
        current.entities.push(result.entity)
        current.sourceVertexCount += getEntityPoints(result.entity).length
      }
      i = result.next - 1
      continue
    }

    if (tag === "LINE") {
      const entityData = readEntityPairs(pairs, i + 1)
      const entity = parseLine(entityData.pairs, uid("line"))
      if (entity) {
        current.entities.push(entity)
        current.sourceVertexCount += 2
      }
      i = entityData.next - 1
      continue
    }

    if (tag === "TEXT" || tag === "MTEXT") {
      const entityData = readEntityPairs(pairs, i + 1)
      const textEntity = parseText(entityData.pairs, uid("text"))
      if (textEntity) current.texts.push(textEntity)
      i = entityData.next - 1
    }
  }

  finishCurrent()

  const bounds = unionBounds(panels.map(panel => panel.bounds))
  return {
    panels,
    bounds,
    units: "in",
    sourceVertexCount: panels.reduce((sum, panel) => sum + panel.sourceVertexCount, 0),
    simplifiedVertexCount: panels.reduce((sum, panel) => sum + panel.simplifiedVertexCount, 0),
  }
}

function perpendicularDistance(point: CadPoint, start: CadPoint, end: CadPoint) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y)
  return Math.abs(dy * point.x - dx * point.y + end.x * start.y - end.y * start.x) / Math.hypot(dx, dy)
}

export function simplifyPoints(points: CadPoint[], tolerance: number): CadPoint[] {
  if (points.length <= 2 || tolerance <= 0) return points
  let maxDistance = 0
  let index = 0
  const end = points.length - 1
  for (let i = 1; i < end; i += 1) {
    const distance = perpendicularDistance(points[i], points[0], points[end])
    if (distance > maxDistance) {
      index = i
      maxDistance = distance
    }
  }
  if (maxDistance <= tolerance) return [points[0], points[end]]
  return [
    ...simplifyPoints(points.slice(0, index + 1), tolerance).slice(0, -1),
    ...simplifyPoints(points.slice(index), tolerance),
  ]
}

export function distanceToSegment(point: CadPoint, start: CadPoint, end: CadPoint) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y)
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy))
}

/**
 * Find the nearest real CAD vertex.
 *
 * This intentionally does not project onto the middle of a segment. A CAD
 * vertex is the only implicit snap target in the normal measurement flow;
 * callers that explicitly opt into line measurements should use
 * `nearestGeometryLinePoint` instead.
 */
export function nearestGeometryPoint(
  document: CadDocument | null,
  point: CadPoint,
  maxDistance: number,
  panelId?: string,
) {
  if (!document) return null
  let best: { point: CadPoint; panelId: string; distance: number } | null = null
  for (const panel of document.panels) {
    if (panelId && panel.id !== panelId) continue
    for (const entity of panel.entities) {
      const points = getEntityPoints(entity)
      for (const candidatePoint of points) {
        const distance = Math.hypot(point.x - candidatePoint.x, point.y - candidatePoint.y)
        if (!best || distance < best.distance) {
          best = { point: candidatePoint, panelId: panel.id, distance }
        }
      }
    }
  }
  return best && best.distance <= maxDistance ? best : null
}

/**
 * Find the nearest location on CAD geometry, including the interior of a
 * segment. This is reserved for the explicit Shift measurement override so a
 * normal click can never silently land between two CAD vertices.
 */
export function nearestGeometryLinePoint(
  document: CadDocument | null,
  point: CadPoint,
  maxDistance: number,
  panelId?: string,
) {
  if (!document) return null
  let best: { point: CadPoint; panelId: string; distance: number } | null = null
  for (const panel of document.panels) {
    if (panelId && panel.id !== panelId) continue
    for (const entity of panel.entities) {
      for (const segment of getCadEntitySegments(entity)) {
        const candidate = nearestOnSegment(point, segment.p1, segment.p2)
        if (!best || candidate.distance < best.distance) {
          best = { ...candidate, panelId: panel.id }
        }
      }
    }
  }
  return best && best.distance <= maxDistance ? best : null
}

function nearestOnSegment(point: CadPoint, start: CadPoint, end: CadPoint) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (dx === 0 && dy === 0) return { point: start, distance: Math.hypot(point.x - start.x, point.y - start.y) }
  const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)))
  const candidate = { x: start.x + t * dx, y: start.y + t * dy }
  return { point: candidate, distance: Math.hypot(point.x - candidate.x, point.y - candidate.y) }
}

// ---------------------------------------------------------------------------
// Panel connection grouping
//
// CAD exporters split one physical garment panel into several DXF blocks (a
// body plus its hem band, a sleeve plus its cuff, mirrored halves, ...). We
// regroup them by detecting which blocks are physically connected: their
// outline geometry touches or intersects. Bounding-box overlap is NOT used —
// on a packed marker the boxes overlap even when the outlines are far apart.
//
// Pieces the CAD tool drew slightly apart (a gap larger than epsilon) are NOT
// merged here — there is no reliable geometric signal to distinguish "same panel
// drawn with a gap" from "two different panels placed near each other". Those are
// resolved by the user via manual merge in the Panel Manager.
// ---------------------------------------------------------------------------

export type PanelConnectionGroup = { name: string; panelIds: string[] }

function segmentDistance(a1: CadPoint, a2: CadPoint, b1: CadPoint, b2: CadPoint): number {
  // Min distance between two line segments. Cheap approximation via the four
  // point-to-segment distances — exact when segments don't cross, and crossing
  // segments return 0 through one of the endpoint projections in practice at
  // the small epsilons we test against.
  return Math.min(
    distanceToSegment(a1, b1, b2),
    distanceToSegment(a2, b1, b2),
    distanceToSegment(b1, a1, a2),
    distanceToSegment(b2, a1, a2),
  )
}

function panelSegments(panel: CadPanel): Array<[CadPoint, CadPoint]> {
  const segments: Array<[CadPoint, CadPoint]> = []
  for (const entity of panel.entities) {
    if (entity.type === "line") {
      segments.push([entity.p1, entity.p2])
      continue
    }
    const points = entity.points
    for (let i = 1; i < points.length; i += 1) segments.push([points[i - 1], points[i]])
    if (entity.closed && points.length > 2) segments.push([points[points.length - 1], points[0]])
  }
  return segments
}

// Bounds computed from the actual segment geometry. panel.bounds is derived by
// the parser and can be normalized/placeholder (e.g. all panels report the same
// box), so grouping computes its own bounds from the segments it compares.
function segmentsBounds(segments: Array<[CadPoint, CadPoint]>): CadBounds {
  let bounds = emptyBounds()
  for (const [a, b] of segments) {
    bounds = expandBounds(bounds, a)
    bounds = expandBounds(bounds, b)
  }
  return bounds
}

function boundsWithinDistance(a: CadBounds, b: CadBounds, epsilon: number): boolean {
  const gapX = Math.max(0, a.minX - b.maxX, b.minX - a.maxX)
  const gapY = Math.max(0, a.minY - b.maxY, b.minY - a.maxY)
  return gapX <= epsilon && gapY <= epsilon
}

function panelsTouch(
  a: { bounds: CadBounds; segments: Array<[CadPoint, CadPoint]> },
  b: { bounds: CadBounds; segments: Array<[CadPoint, CadPoint]> },
  epsilon: number,
): boolean {
  if (!boundsWithinDistance(a.bounds, b.bounds, epsilon)) return false
  for (const sa of a.segments) {
    for (const sb of b.segments) {
      if (segmentDistance(sa[0], sa[1], sb[0], sb[1]) <= epsilon) return true
    }
  }
  return false
}

/**
 * Group panels that belong to the same physical piece by detecting which panels'
 * outline geometry touches or intersects within `epsilon`.
 *
 * Panels drawn with a gap wider than `epsilon` stay separate (the user merges
 * them manually) — this avoids wrongly gluing distinct pieces that happen to sit
 * close together on the marker.
 *
 * Returns groups in the order their first member appears in `panels`.
 */
export function groupConnectedPanels(panels: CadPanel[], epsilon?: number): PanelConnectionGroup[] {
  const count = panels.length
  if (count === 0) return []

  const prepared = panels.map(panel => {
    const segments = panelSegments(panel)
    return { bounds: segmentsBounds(segments), segments }
  })

  const docBounds = unionBounds(prepared.map(panel => panel.bounds))
  const docSize = Math.max(docBounds.maxX - docBounds.minX, docBounds.maxY - docBounds.minY)
  const eps = epsilon ?? Math.max(docSize * 0.004, 0.1)

  const parent = panels.map((_, index) => index)
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  const union = (i: number, j: number) => {
    const ri = find(i)
    const rj = find(j)
    if (ri !== rj) parent[ri] = rj
  }

  // Primary: geometry touch.
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      if (find(i) === find(j)) continue
      if (panelsTouch(prepared[i], prepared[j], eps)) union(i, j)
    }
  }

  // Collect, preserving first-seen order; name each group after its
  // largest-area member so the label reflects the dominant piece.
  const order: number[] = []
  const members = new Map<number, number[]>()
  for (let i = 0; i < count; i += 1) {
    const root = find(i)
    const list = members.get(root)
    if (list) {
      list.push(i)
    } else {
      members.set(root, [i])
      order.push(root)
    }
  }

  return order.map(root => {
    const indices = members.get(root)!
    const primary = indices.reduce((best, index) => {
      const area = boundsAreaOf(prepared[index].bounds)
      return area > boundsAreaOf(prepared[best].bounds) ? index : best
    }, indices[0])
    return { name: panels[primary].name, panelIds: indices.map(index => panels[index].id) }
  })
}

function boundsAreaOf(bounds: CadBounds): number {
  return Math.max(0, bounds.maxX - bounds.minX) * Math.max(0, bounds.maxY - bounds.minY)
}

// ---------------------------------------------------------------------------
// Point-of-Measure (POM) auto-generation
//
// A single garment panel deserves more than its overall bounding box. From the
// panel geometry we derive a compact, meaningful set of measurements:
//   1. Width + height of each real closed sub-shape (body, hem band, ...).
//   2. Horizontal width of the main body at each level where the outline steps
//      in/out (shoulder, chest/armhole, hem).
//   3. Length of the main outline's significant straight edges (shoulder seam,
//      side seam, hem).
// Exported measurement callouts are excluded from geometry detection. Real
// feature spans are retained without an arbitrary measurement count cap.
// ---------------------------------------------------------------------------

export type GeneratedMeasurementSpec = {
  role: string
  axis: "horizontal" | "vertical"
  kind: "horizontal" | "vertical" | "lshape"
  p1: CadPoint
  p2: CadPoint
}

function polygonSignedArea(points: CadPoint[]): number {
  let area = 0
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    area += a.x * b.y - b.x * a.y
  }
  return area / 2
}

// Left/right x-extent of a contour at a given y (max horizontal span of the
// segments crossing that scan line). Returns null if the line doesn't cross.
function horizontalSpanAtY(points: CadPoint[], y: number): { x1: number; x2: number } | null {
  let minX = Infinity
  let maxX = -Infinity
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    const lo = Math.min(a.y, b.y)
    const hi = Math.max(a.y, b.y)
    if (y < lo || y > hi || lo === hi) continue
    const t = (y - a.y) / (b.y - a.y)
    const x = a.x + t * (b.x - a.x)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
  }
  if (!Number.isFinite(minX) || maxX - minX <= 0) return null
  return { x1: minX, x2: maxX }
}

type ContourDeviation = { point: CadPoint; turn: number }

// Curve-transition detection can isolate tiny DXF tessellation fragments at a
// crown or extremum. They are geometric noise, not useful garment POMs.
const MIN_CURVE_DETAIL_SPAN_IN = 0.1

/**
 * Find real corners in a contour before creating dimensions. DXF curves often
 * contain many closely-spaced vertices, so using every vertex creates noisy
 * POMs. A deviation is a vertex whose incoming and outgoing directions differ
 * materially; straight runs and the small incremental turns used to describe
 * curves are ignored.
 */
function contourDeviations(points: CadPoint[], bounds: CadBounds): ContourDeviation[] {
  if (points.length < 3) return []
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  const minSegment = Math.max(diagonal * 0.001, 0.005)
  const minTurn = Math.PI / 8 // 22.5 degrees
  const deviations: ContourDeviation[] = []

  for (let index = 0; index < points.length; index += 1) {
    const previous = points[(index - 1 + points.length) % points.length]
    const point = points[index]
    const next = points[(index + 1) % points.length]
    const inX = point.x - previous.x
    const inY = point.y - previous.y
    const outX = next.x - point.x
    const outY = next.y - point.y
    const inLength = Math.hypot(inX, inY)
    const outLength = Math.hypot(outX, outY)
    if (inLength < minSegment || outLength < minSegment) continue
    const cosine = Math.max(-1, Math.min(1, (inX * outX + inY * outY) / (inLength * outLength)))
    const turn = Math.acos(cosine)
    // Coarse DXF curves can retain a sustained shoulder transition below the
    // sharp-corner threshold. Require long sections on both sides so ordinary
    // curve tessellation does not turn into a row at every sample.
    const sustainedTransition = turn >= Math.PI / 20 && Math.min(inLength, outLength) >= diagonal * 0.08
    if (turn >= minTurn || sustainedTransition) deviations.push({ point, turn })
  }

  return deviations
}

function widestHorizontalSpan(points: CadPoint[], bounds: CadBounds) {
  const uniqueY = [...new Set(points.map(point => point.y))].sort((a, b) => a - b)
  const candidateY = [...uniqueY]
  for (let index = 1; index < uniqueY.length; index += 1) {
    candidateY.push((uniqueY[index - 1] + uniqueY[index]) / 2)
  }
  candidateY.push((bounds.minY + bounds.maxY) / 2)

  let widest: { y: number; span: { x1: number; x2: number } } | null = null
  for (const y of candidateY) {
    const span = horizontalSpanAtY(points, y)
    if (!span) continue
    if (!widest || span.x2 - span.x1 > widest.span.x2 - widest.span.x1) widest = { y, span }
  }
  return widest
}

function bottomHorizontalEdge(points: CadPoint[], bounds: CadBounds) {
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const diagonal = Math.hypot(width, height)
  const axisTolerance = Math.max(0.002, diagonal * 0.0001)
  const bottomBand = Math.max(height * 0.02, 0.05)
  let longest: { p1: CadPoint; p2: CadPoint; length: number } | null = null

  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]
    const b = points[(index + 1) % points.length]
    if (Math.abs(a.y - b.y) > axisTolerance) continue
    const y = (a.y + b.y) / 2
    if (y > bounds.minY + bottomBand) continue
    const length = Math.abs(b.x - a.x)
    if (length <= axisTolerance || (longest && length <= longest.length)) continue
    longest = {
      p1: { x: Math.min(a.x, b.x), y },
      p2: { x: Math.max(a.x, b.x), y },
      length,
    }
  }

  return longest
}

function bottomVerticalEdge(points: CadPoint[], bounds: CadBounds) {
  const width = bounds.maxX - bounds.minX
  const height = bounds.maxY - bounds.minY
  const diagonal = Math.hypot(width, height)
  const axisTolerance = Math.max(0.002, diagonal * 0.0001)
  const bottomBand = Math.max(height * 0.02, 0.05)
  let longest: { p1: CadPoint; p2: CadPoint; length: number } | null = null

  for (let index = 0; index < points.length; index += 1) {
    const a = points[index]
    const b = points[(index + 1) % points.length]
    if (Math.abs(a.x - b.x) > axisTolerance) continue
    const bottomY = Math.min(a.y, b.y)
    if (bottomY > bounds.minY + bottomBand) continue
    const length = Math.abs(b.y - a.y)
    if (length <= axisTolerance || (longest && length <= longest.length)) continue
    const x = (a.x + b.x) / 2
    longest = {
      p1: { x, y: bottomY },
      p2: { x, y: Math.max(a.y, b.y) },
      length,
    }
  }

  return longest
}

/**
 * Remove vertices that only subdivide one visually straight contour edge.
 * Pattern exporters commonly insert these where an internal construction line
 * meets the outline. They are not shape deviations and must not split one POM
 * into several adjacent measurements.
 */
function mergeCollinearContourPoints(points: CadPoint[]): CadPoint[] {
  if (points.length < 3) return points
  let merged = [...points]
  let changed = true

  while (changed && merged.length >= 3) {
    changed = false
    const next: CadPoint[] = []
    for (let index = 0; index < merged.length; index += 1) {
      const previous = merged[(index - 1 + merged.length) % merged.length]
      const point = merged[index]
      const following = merged[(index + 1) % merged.length]
      const inX = point.x - previous.x
      const inY = point.y - previous.y
      const outX = following.x - point.x
      const outY = following.y - point.y
      const inLength = Math.hypot(inX, inY)
      const outLength = Math.hypot(outX, outY)
      if (!(inLength > 0 && outLength > 0)) {
        changed = true
        continue
      }
      const normalizedCross = Math.abs(inX * outY - inY * outX) / (inLength * outLength)
      const continuesForward = inX * outX + inY * outY > 0
      if (continuesForward && normalizedCross <= 0.002) {
        changed = true
        continue
      }
      next.push(point)
    }
    if (next.length < 3) break
    merged = next
  }

  return merged
}

/**
 * DXF curves arrive as a chain of chords. Measuring every chord as a
 * 90-degree seam produces noisy pairs (for example P/O then R/Q along one
 * armhole). Mark both sides of a gradual sloped-to-sloped turn as curve
 * geometry regardless of chord length: simplification can make legitimate
 * curve chords quite long. Direction reversals are hard boundaries because
 * they are the outermost/innermost anchor points users expect to measure from.
 */
function smoothCurveEdgeIndexes(points: CadPoint[], bounds: CadBounds): Set<number> {
  const curveEdges = new Set<number>()
  if (points.length < 3) return curveEdges
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  const minGradualTurn = Math.PI / 90 // 2 degrees: below this is effectively straight
  const maxGradualTurn = Math.PI / 6 // 30 degrees: above this is a real corner
  const axisTolerance = Math.max(0.002, diagonal * 0.0001)

  const edge = (index: number) => {
    const a = points[(index + points.length) % points.length]
    const b = points[(index + 1 + points.length) % points.length]
    const dx = b.x - a.x
    const dy = b.y - a.y
    return { dx, dy, length: Math.hypot(dx, dy) }
  }
  const isSloped = (candidate: ReturnType<typeof edge>) => (
    Math.abs(candidate.dx) > axisTolerance && Math.abs(candidate.dy) > axisTolerance
  )

  for (let vertex = 0; vertex < points.length; vertex += 1) {
    const incomingIndex = (vertex - 1 + points.length) % points.length
    const outgoingIndex = vertex
    const incoming = edge(incomingIndex)
    const outgoing = edge(outgoingIndex)
    if (!isSloped(incoming) || !isSloped(outgoing)) continue
    // A reversal in X or Y is a local extremum (armhole tip, waist point,
    // neckline peak, etc.). It must split two neighboring point-to-point
    // sections even when the tangent change itself is visually smooth.
    const reversesX = incoming.dx * outgoing.dx < -(axisTolerance * axisTolerance)
    const reversesY = incoming.dy * outgoing.dy < -(axisTolerance * axisTolerance)
    if (reversesX || reversesY) continue
    const cosine = Math.max(-1, Math.min(1,
      (incoming.dx * outgoing.dx + incoming.dy * outgoing.dy) / (incoming.length * outgoing.length),
    ))
    const turn = Math.acos(cosine)
    if (turn < minGradualTurn || turn > maxGradualTurn) continue
    curveEdges.add(incomingIndex)
    curveEdges.add(outgoingIndex)
  }

  return curveEdges
}

function contourExtremumVertexIndexes(points: CadPoint[], bounds: CadBounds): Set<number> {
  const extrema = new Set<number>()
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  const tolerance = Math.max(diagonal * 0.0001, 0.002)
  for (let vertex = 0; vertex < points.length; vertex += 1) {
    const previous = points[(vertex - 1 + points.length) % points.length]
    const point = points[vertex]
    const next = points[(vertex + 1) % points.length]
    const inX = point.x - previous.x
    const inY = point.y - previous.y
    const outX = next.x - point.x
    const outY = next.y - point.y
    if (
      inX * outX < -(tolerance * tolerance) ||
      inY * outY < -(tolerance * tolerance)
    ) extrema.add(vertex)
  }
  return extrema
}

function contiguousCurveRuns(
  edgeIndexes: Set<number>,
  edgeCount: number,
  breakVertices: Set<number>,
): Array<{ start: number; end: number }> {
  if (edgeIndexes.size === 0 || edgeCount === 0) return []
  const marked = Array.from({ length: edgeCount }, (_, index) => edgeIndexes.has(index))
  // Start immediately after an unmarked edge so a run crossing index 0 is
  // returned as one cyclic run rather than two pieces.
  const firstUnmarked = marked.findIndex(value => !value)
  if (firstUnmarked < 0) return [{ start: 0, end: edgeCount - 1 }]

  const runs: Array<{ start: number; end: number }> = []
  let offset = 1
  while (offset <= edgeCount) {
    const index = (firstUnmarked + offset) % edgeCount
    if (!marked[index]) {
      offset += 1
      continue
    }
    const start = index
    let end = index
    while (
      offset + 1 <= edgeCount &&
      marked[(firstUnmarked + offset + 1) % edgeCount] &&
      !breakVertices.has((firstUnmarked + offset + 1) % edgeCount)
    ) {
      offset += 1
      end = (firstUnmarked + offset) % edgeCount
    }
    runs.push({ start, end })
    offset += 1
  }
  return runs
}

/**
 * A useful width must terminate at intentional geometry on both sides. A real
 * contour vertex is an anchor, as is an intersection with a sustained vertical
 * edge. An arbitrary intersection inside a sloped/curved chord is not; widths
 * like that merely cut across a neckline or armhole and have no stable POM.
 */
function horizontalSpanHasFeatureAnchors(
  points: CadPoint[],
  y: number,
  span: { x1: number; x2: number },
  bounds: CadBounds,
): boolean {
  const diagonal = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY)
  const coordinateTolerance = Math.max(diagonal * 0.0002, 0.005)
  const axisTolerance = Math.max(diagonal * 0.0001, 0.002)

  const anchored = (x: number) => {
    if (points.some(point => (
      Math.abs(point.x - x) <= coordinateTolerance && Math.abs(point.y - y) <= coordinateTolerance
    ))) return true

    for (let index = 0; index < points.length; index += 1) {
      const a = points[index]
      const b = points[(index + 1) % points.length]
      if (Math.abs(a.x - b.x) > axisTolerance) continue
      if (y < Math.min(a.y, b.y) - coordinateTolerance || y > Math.max(a.y, b.y) + coordinateTolerance) continue
      if (Math.abs((a.x + b.x) / 2 - x) <= coordinateTolerance) return true
    }
    return false
  }

  return anchored(span.x1) && anchored(span.x2)
}

function closedContours(panel: CadPanel): CadPoint[][] {
  return panel.entities
    .filter((e): e is Extract<CadEntity, { type: "polyline" }> => e.layer !== "MAEKNIT_MEASUREMENTS" && e.type === "polyline" && e.closed && e.points.length >= 3)
    .map(e => e.points)
}

/**
 * Derive every meaningful measurement spec for one panel. Coordinates are in
 * DXF/real-world units. Noise and duplicate seams are filtered geometrically;
 * there is no arbitrary per-panel measurement cap.
 */
export function generatePanelMeasurements(panel: CadPanel): GeneratedMeasurementSpec[] {
  const contours = closedContours(panel)
  const specs: GeneratedMeasurementSpec[] = []
  if (contours.length === 0) {
    // Fallback: no closed contour — use the panel bounding box.
    const b = panel.bounds
    return [
      { role: "bbox:height", axis: "vertical", kind: "vertical", p1: { x: (b.minX + b.maxX) / 2, y: b.minY }, p2: { x: (b.minX + b.maxX) / 2, y: b.maxY } },
      { role: "bbox:width", axis: "horizontal", kind: "horizontal", p1: { x: b.minX, y: (b.minY + b.maxY) / 2 }, p2: { x: b.maxX, y: (b.minY + b.maxY) / 2 } },
    ]
  }

  // Rank contours by absolute area; the largest is the "body".
  const ranked = contours
    .map(points => ({ points, bounds: unionBounds([boundsOfPoints(points)]), area: Math.abs(polygonSignedArea(points)) }))
    .sort((a, b) => b.area - a.area)
  const largestArea = ranked[0].area

  // (1) Width + height of each meaningful closed sub-shape.
  ranked.forEach((contour, index) => {
    // Skip tiny features (< 5% of the largest contour's area).
    if (index > 0 && contour.area < largestArea * 0.05) return
    const b = contour.bounds
    const cx = (b.minX + b.maxX) / 2
    const widest = widestHorizontalSpan(contour.points, b)
    const cy = widest?.y ?? (b.minY + b.maxY) / 2
    const widthSpan = widest?.span ?? { x1: b.minX, x2: b.maxX }
    const tag = index === 0 ? "body" : `shape${index}`
    specs.push({ role: `${tag}:height`, axis: "vertical", kind: "vertical", p1: { x: cx, y: b.minY }, p2: { x: cx, y: b.maxY } })
    specs.push({ role: `${tag}:width`, axis: "horizontal", kind: "horizontal", p1: { x: widthSpan.x1, y: cy }, p2: { x: widthSpan.x2, y: cy } })
  })

  // A cuff/hem rectangle is frequently drawn as part of the main outline, not
  // as its own closed contour. Guarantee its bottom width and one side height
  // when they are distinct from the body's overall dimensions. Add both before
  // optional deviation/seam measurements so bottom features stay prominent.
  const body = ranked[0]
  const pts = mergeCollinearContourPoints(body.points)
  const bottomEdge = bottomHorizontalEdge(pts, body.bounds)
  const bottomSide = bottomVerticalEdge(pts, body.bounds)
  const overallBodyWidth = specs.find(spec => spec.role === "body:width")
  const overallBodyWidthValue = overallBodyWidth
    ? Math.abs(overallBodyWidth.p2.x - overallBodyWidth.p1.x)
    : body.bounds.maxX - body.bounds.minX
  const bottomWidthTolerance = Math.max(overallBodyWidthValue * 0.02, 0.1)
  if (bottomEdge && Math.abs(bottomEdge.length - overallBodyWidthValue) > bottomWidthTolerance) {
    specs.push({
      role: "body:bottom-width",
      axis: "horizontal",
      kind: "horizontal",
      p1: bottomEdge.p1,
      p2: bottomEdge.p2,
    })
  }
  const overallBodyHeight = body.bounds.maxY - body.bounds.minY
  const bottomHeightTolerance = Math.max(overallBodyHeight * 0.02, 0.1)
  if (bottomSide && Math.abs(bottomSide.length - overallBodyHeight) > bottomHeightTolerance) {
    specs.push({
      role: "body:bottom-height",
      axis: "vertical",
      kind: "vertical",
      p1: bottomSide.p1,
      p2: bottomSide.p2,
    })
  }

  // (2) Body width at levels where the outline steps in/out (shoulder, chest, hem).
  const bb = body.bounds
  const height = bb.maxY - bb.minY
  // A physical panel may contain a separate touching hem/cuff contour. Its
  // complete height includes the band, while body:height keeps its own scope.
  // Never use panel.bounds here: imported dimension lines can extend past it.
  const contourGeometry = ranked.map(contour => ({
    bounds: contour.bounds,
    segments: contour.points.map((point, i): [CadPoint, CadPoint] => [point, contour.points[(i + 1) % contour.points.length]]),
  }))
  const connected = new Set([0])
  const queue = [0]
  for (let cursor = 0; cursor < queue.length; cursor += 1) {
    for (let i = 1; i < contourGeometry.length; i += 1) {
      if (!connected.has(i) && panelsTouch(contourGeometry[queue[cursor]], contourGeometry[i], 0.01)) {
        connected.add(i)
        queue.push(i)
      }
    }
  }
  const physicalBounds = unionBounds([...connected].map(i => ranked[i].bounds))
  if (physicalBounds.maxY - physicalBounds.minY > height + 0.05) {
    const x = (physicalBounds.minX + physicalBounds.maxX) / 2
    specs.push({ role: "panel:height", axis: "vertical", kind: "vertical", p1: { x, y: physicalBounds.minY }, p2: { x, y: physicalBounds.maxY } })
  }

  // The highest horizontal opening can sit below one or both crown points.
  // Measure that opening's complete horizontal projection as well as its
  // flat base. This also handles an asymmetric sleeve crown without a name
  // or garment-specific template.
  const featureTolerance = Math.max(Math.hypot(bb.maxX-bb.minX, height) * 0.0001, 0.002)
  const topEdges = pts.map((a, i) => ({ a, b: pts[(i+1)%pts.length], i }))
    .filter(({ a,b }) => Math.abs(a.y-b.y) <= featureTolerance && Math.abs(a.x-b.x) > featureTolerance && a.y > bb.minY + height * 0.75)
    .sort((a,b) => b.a.y-a.a.y)
  const opening = topEdges[0]
  if (opening) {
    const before = pts[(opening.i-1+pts.length)%pts.length]
    const after = pts[(opening.i+2)%pts.length]
    const a = before.y > opening.a.y + featureTolerance ? before : opening.a
    const b = after.y > opening.b.y + featureTolerance ? after : opening.b
    if (a !== opening.a || b !== opening.b) {
      const y = Math.max(a.y,b.y)
      specs.push({ role: "body:top-width", axis: "horizontal", kind: "horizontal", p1: { x: a.x,y }, p2: { x: b.x,y } })
    }
  }

  // Only a full-width, straight internal construction line supplies a fold
  // depth. Grainlines, labels, short marks and exported dimensions do not.
  const bodyWidth = bb.maxX-bb.minX
  for (const entity of panel.entities) {
    if (entity.layer === "MAEKNIT_MEASUREMENTS") continue
    const linePoints = entity.type === "line" ? [entity.p1, entity.p2] : !entity.closed ? entity.points : []
    if (linePoints.length < 2) continue
    const a = linePoints[0], b = linePoints[linePoints.length-1]
    if (linePoints.some(p => Math.abs(p.y-a.y) > featureTolerance)) continue
    if (Math.abs(Math.min(a.x,b.x)-bb.minX) > featureTolerance || Math.abs(Math.max(a.x,b.x)-bb.maxX) > featureTolerance) continue
    if (!(bodyWidth > 0 && a.y > bb.minY+featureTolerance && a.y < bb.maxY-featureTolerance)) continue
    const topSpan = horizontalSpanAtY(body.points,bb.maxY)
    if (!topSpan || Math.abs(topSpan.x1-bb.minX) > featureTolerance || Math.abs(topSpan.x2-bb.maxX) > featureTolerance) continue
    specs.push({ role: `body:fold-depth@${((a.y-bb.minY)/height).toFixed(4)}`, axis: "vertical", kind: "vertical", p1: { x: bb.minX,y: a.y }, p2: { x: bb.minX,y: bb.maxY } })
  }
  if (height > 0) {
    // Detect the outline's actual direction-change points first, then create
    // horizontal spans at those exact Y coordinates. This avoids the old
    // fixed 24-slice sampler, whose endpoints could land visibly above/below a
    // real shoulder, armhole, waist, or hem corner.
    const yTolerance = Math.max(height * 0.0125, 0.04)
    const deviations = contourDeviations(body.points, bb)
      .filter(({ point }) => point.y > bb.minY + yTolerance && point.y < bb.maxY - yTolerance)
      .sort((a, b) => b.turn - a.turn)
    const levels: Array<{ y: number; span: { x1: number; x2: number }; turn: number }> = []
    for (const deviation of deviations) {
      const span = horizontalSpanAtY(body.points, deviation.point.y)
      if (!span) continue
      if (!horizontalSpanHasFeatureAnchors(body.points, deviation.point.y, span, bb)) continue
      const nearbyIndex = levels.findIndex(level => Math.abs(level.y - deviation.point.y) < yTolerance)
      if (nearbyIndex < 0) levels.push({ y: deviation.point.y, span, turn: deviation.turn })
      else if (deviation.turn > levels[nearbyIndex].turn) levels[nearbyIndex] = { y: deviation.point.y, span, turn: deviation.turn }
    }

    const widthAt = (level: { span: { x1: number; x2: number } }) => level.span.x2 - level.span.x1
    // Drop a level only when it is the same width as the overall body POM.
    // Equal widths at different deviation levels remain useful garment POMs.
    const bodyWidth = bb.maxX - bb.minX
    const widthTol = Math.max(bodyWidth * 0.03, 0.25)
    const dedupedLevels: typeof levels = []
    for (const level of levels.sort((a, b) => a.y - b.y)) {
      const w = widthAt(level)
      if (Math.abs(w - bodyWidth) < widthTol) continue // same as overall width
      dedupedLevels.push(level)
    }
    for (const level of dedupedLevels) {
      const frac = (level.y - bb.minY) / height
      specs.push({
        role: `body:width@${frac.toFixed(2)}`,
        axis: "horizontal",
        kind: "horizontal",
        p1: { x: level.span.x1, y: level.y },
        p2: { x: level.span.x2, y: level.y },
      })
    }
  }

  // (3) Significant straight edges of the body outline (shoulder/side/hem seams).
  const perimeterDiag = Math.hypot(bb.maxX - bb.minX, bb.maxY - bb.minY)
  const edgeSpecs: Array<GeneratedMeasurementSpec & { len: number }> = []
  // Only genuinely axis-aligned edges stay single dimensions. The previous
  // 2%-of-panel tolerance treated visibly sloped side seams as vertical and
  // drew the dimension at just one endpoint's X. Any real slope now becomes
  // an exact horizontal + vertical 90° pair.
  const axisTolerance = Math.max(0.002, perimeterDiag * 0.0001)
  const curveEdgeIndexes = smoothCurveEdgeIndexes(pts, bb)
  const curveBreakVertices = contourExtremumVertexIndexes(pts, bb)
  const curveRuns = contiguousCurveRuns(curveEdgeIndexes, pts.length, curveBreakVertices)

  const pushPointToPointSpec = (role: string, a: CadPoint, c: CadPoint) => {
    const dx = Math.abs(c.x - a.x)
    const dy = Math.abs(c.y - a.y)
    const len = Math.hypot(dx, dy)
    const tooShort = role.startsWith("curve-detail:")
      ? len < MIN_CURVE_DETAIL_SPAN_IN
      : len <= axisTolerance
    if (tooShort) return
    const kind = dy <= axisTolerance ? "horizontal" : dx <= axisTolerance ? "vertical" : "lshape"
    edgeSpecs.push({
      role,
      axis: dx >= dy ? "horizontal" : "vertical",
      kind,
      p1: a,
      p2: kind === "horizontal" ? { x: c.x, y: a.y } : kind === "vertical" ? { x: a.x, y: c.y } : c,
      len,
    })
  }

  // A tessellated curve is one point-to-point section: use the first point of
  // its first chord and the last point of its last chord. Its displayed POMs
  // are the horizontal and vertical deltas between those two real endpoints.
  for (const run of curveRuns) {
    const a = pts[run.start]
    const c = pts[(run.end + 1) % pts.length]
    // A small horizontal armhole jog belongs to the full projected armhole
    // span. Extend only the lower endpoint, outward along the same direction;
    // retain the jog's own measurement below.
    const extendLowerJog = (point: CadPoint, neighbor: CadPoint, other: CadPoint) => {
      const jog = Math.abs(neighbor.x-point.x)
      return point.y < other.y && Math.abs(neighbor.y-point.y) <= axisTolerance &&
        jog > axisTolerance && jog <= Math.min(0.75, perimeterDiag * 0.025) &&
        (point.x-other.x)*(neighbor.x-point.x) > 0 ? neighbor : point
    }
    const runA = extendLowerJog(a,pts[(run.start-1+pts.length)%pts.length],c)
    const runC = extendLowerJog(c,pts[(run.end+2)%pts.length],a)
    pushPointToPointSpec(`curve:${run.start}-${run.end}`, runA, runC)

    // A smooth run can contain a meaningful curve-to-long-side transition
    // without an X/Y extremum. Detect the abrupt chord-length change and keep
    // the shorter curved portion as an additional endpoint-to-endpoint detail
    // (the expected F4/G4 and H4/I4 pairs), while retaining the full side POM.
    const runEdges: number[] = []
    let edgeIndex = run.start
    while (true) {
      runEdges.push(edgeIndex)
      if (edgeIndex === run.end) break
      edgeIndex = (edgeIndex + 1) % pts.length
    }
    const edgeLength = (index: number) => Math.hypot(
      pts[(index + 1) % pts.length].x - pts[index].x,
      pts[(index + 1) % pts.length].y - pts[index].y,
    )
    const hasLengthTransition = runEdges.slice(0,-1).some((edge,index) => {
      const before = edgeLength(edge), after = edgeLength(runEdges[index+1])
      return Math.max(before,after)/Math.max(Math.min(before,after),axisTolerance) >= 2.5
    })
    for (let index = 0; index < runEdges.length - 1; index += 1) {
      const before = edgeLength(runEdges[index])
      const after = edgeLength(runEdges[index + 1])
      const ratio = Math.max(before, after) / Math.max(Math.min(before, after), axisTolerance)
      const transitionVertex = runEdges[index + 1]
      const previous = pts[runEdges[index]], transition = pts[transitionVertex], next = pts[(transitionVertex+1)%pts.length]
      const cosine = ((transition.x-previous.x)*(next.x-transition.x)+(transition.y-previous.y)*(next.y-transition.y))/(before*after)
      const sustainedTransition = Math.min(before,after) >= perimeterDiag * 0.08 && Math.acos(Math.max(-1,Math.min(1,cosine))) >= Math.PI / 20
      if (hasLengthTransition && ratio < 2.5) continue
      if (ratio < 2.5 && !sustainedTransition) continue
      const beforeLength = runEdges.slice(0, index + 1).reduce((sum, edge) => sum + edgeLength(edge), 0)
      const afterLength = runEdges.slice(index + 1).reduce((sum, edge) => sum + edgeLength(edge), 0)
      const takeStart = ratio >= 2.5 ? beforeLength <= afterLength : a.y > c.y
      const detailStart = takeStart ? run.start : transitionVertex
      const detailEnd = takeStart ? transitionVertex : (run.end + 1) % pts.length
      pushPointToPointSpec(
        `curve-detail:${run.start}-${run.end}@${transitionVertex}`,
        pts[detailStart],
        pts[detailEnd],
      )
      break
    }
  }

  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]
    const c = pts[(i + 1) % pts.length]
    const adx = Math.abs(c.x - a.x)
    const ady = Math.abs(c.y - a.y)
    const len = Math.hypot(c.x - a.x, c.y - a.y)
    // No diagonal dimension lines: near-axis seams snap to horizontal/vertical;
    // sloped seams (shoulder, armhole, raglan) become 90° L-shapes measured as
    // their horizontal + vertical legs.
    const kind = ady <= axisTolerance ? "horizontal" : adx <= axisTolerance ? "vertical" : "lshape"
    if (kind === "lshape" && curveEdgeIndexes.has(i)) continue
    // Every section between real points is meaningful after collinear cleanup
    // and curve grouping. Only zero-length numerical noise is discarded.
    if (len <= axisTolerance) continue
    edgeSpecs.push({
      role: `seam:${i}`,
      axis: adx >= ady ? "horizontal" : "vertical",
      kind,
      p1: a,
      p2: kind === "horizontal" ? { x: c.x, y: a.y } : kind === "vertical" ? { x: a.x, y: c.y } : c,
      len,
    })
  }
  edgeSpecs.sort((a, b) => b.len - a.len)
  const coordinateTolerance = Math.max(perimeterDiag * 0.0002, 0.005)
  const samePoint = (a: CadPoint, b: CadPoint) => (
    Math.abs(a.x - b.x) <= coordinateTolerance && Math.abs(a.y - b.y) <= coordinateTolerance
  )
  const hasSameGeometry = (candidate: GeneratedMeasurementSpec) => specs.some(existing => (
    existing.kind === candidate.kind && (
      (samePoint(existing.p1, candidate.p1) && samePoint(existing.p2, candidate.p2)) ||
      (samePoint(existing.p1, candidate.p2) && samePoint(existing.p2, candidate.p1))
    )
  ))
  const valueOfSpec = (candidate: GeneratedMeasurementSpec) => candidate.kind === "horizontal"
    ? Math.abs(candidate.p2.x - candidate.p1.x)
    : Math.abs(candidate.p2.y - candidate.p1.y)
  const duplicatesBaselineDimension = (candidate: GeneratedMeasurementSpec) => specs.some(existing => (
    /^(?:body|shape\d+|bbox):(?:width|height|bottom-width|bottom-height)$/.test(existing.role) &&
    existing.kind === candidate.kind &&
    Math.abs(valueOfSpec(existing) - valueOfSpec(candidate)) <= 0.25
  ))
  for (const edge of edgeSpecs) {
    const { len: _len, ...spec } = edge
    if (spec.kind === "lshape") {
      // A sloped seam becomes TWO POMs — its vertical drop and its horizontal
      // run — drawn as the two legs meeting at the corner (p1.x, p2.y), each
      // with its own letter and value (like J/K on a shoulder slope).
      const dx = Math.abs(spec.p2.x - spec.p1.x)
      const dy = Math.abs(spec.p2.y - spec.p1.y)
      const corner = { x: spec.p1.x, y: spec.p2.y }
      const vertical: GeneratedMeasurementSpec = { role: `${spec.role}:h`, axis: "vertical", kind: "vertical", p1: spec.p1, p2: corner }
      const horizontal: GeneratedMeasurementSpec = { role: `${spec.role}:w`, axis: "horizontal", kind: "horizontal", p1: corner, p2: spec.p2 }
      const detail = spec.role.startsWith("curve-detail:")
      const keepVertical = detail ? dy >= MIN_CURVE_DETAIL_SPAN_IN : dy > axisTolerance
      const keepHorizontal = detail ? dx >= MIN_CURVE_DETAIL_SPAN_IN : dx > axisTolerance
      if (keepVertical && !hasSameGeometry(vertical)) specs.push(vertical)
      if (keepHorizontal && !hasSameGeometry(horizontal)) specs.push(horizontal)
      continue
    }
    // Equal values at different locations describe different point-to-point
    // sections and must both survive. Only exact geometric duplicates are removed.
    if (!hasSameGeometry(spec) && !duplicatesBaselineDimension(spec)) specs.push(spec)
  }

  // Different feature detectors can describe the same CAD line with endpoints
  // that differ by only a few hundredths of an inch. Those are visually the
  // same POM and otherwise produce clusters such as J3/L3/N3. Keep the first
  // (higher-priority) spec while preserving equal measurements that genuinely
  // live at different positions, such as matching left/right side seams.
  const visualGeometryTolerance = Math.min(Math.max(perimeterDiag * 0.001, 0.05), 0.1)
  const sameVisualPoint = (a: CadPoint, b: CadPoint) => (
    Math.abs(a.x - b.x) <= visualGeometryTolerance &&
    Math.abs(a.y - b.y) <= visualGeometryTolerance
  )
  const dedupedSpecs: GeneratedMeasurementSpec[] = []
  for (const candidate of specs) {
    const duplicate = dedupedSpecs.some(existing => (
      existing.kind === candidate.kind && (
        (sameVisualPoint(existing.p1, candidate.p1) && sameVisualPoint(existing.p2, candidate.p2)) ||
        (sameVisualPoint(existing.p1, candidate.p2) && sameVisualPoint(existing.p2, candidate.p1))
      )
    ))
    if (!duplicate) dedupedSpecs.push(candidate)
  }
  return dedupedSpecs
}

function boundsOfPoints(points: CadPoint[]): CadBounds {
  let bounds = emptyBounds()
  for (const point of points) bounds = expandBounds(bounds, point)
  return normalizeBounds(bounds)
}

export function resolveMeasurements(points: MeasurementPoint[], measurements: Measurement[]): ResolvedMeasurement[] {
  const pointMap = new Map(points.map(point => [point.id, point]))
  const resolved: ResolvedMeasurement[] = []
  for (const measurement of measurements) {
    const p1 = pointMap.get(measurement.p1)
    const p2 = pointMap.get(measurement.p2)
    if (!p1 || !p2) continue
    const dx = p2.x - p1.x
    const dy = p2.y - p1.y
    const measuredValue =
      measurement.kind === "outline" && measurement.path ? polylineLength(measurement.path)
      : measurement.kind === "auto" ? Math.hypot(dx, dy)
      : measurement.kind === "horizontal" ? Math.abs(dx)
      : measurement.kind === "vertical" ? Math.abs(dy)
      : measurement.kind === "lshape" ? Math.abs(dx) + Math.abs(dy)
      : Math.hypot(dx, dy)
    const valueIn = Number.isFinite(measurement.valueOverrideIn) ? measurement.valueOverrideIn! : measuredValue
    resolved.push({ ...measurement, valueIn, dxIn: dx, dyIn: dy, p1Point: p1, p2Point: p2 })
  }
  return resolved
}

export function polylineLength(points: CadPoint[]) {
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  }
  return total
}

export function nextPointLabel(index: number) {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  if (index < letters.length) return letters[index]
  return `${letters[index % letters.length]}${Math.floor(index / letters.length) + 1}`
}

export function rasterizePanelToBmpDataUrl(panel: CadPanel, stitchesPerInch: number, rowsPerInch: number) {
  const width = Math.max(1, Math.ceil((panel.bounds.maxX - panel.bounds.minX) * stitchesPerInch))
  const height = Math.max(1, Math.ceil((panel.bounds.maxY - panel.bounds.minY) * rowsPerInch))
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext("2d")
  if (!ctx) return ""
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = "#000000"
  ctx.strokeStyle = "#000000"
  ctx.lineWidth = 1

  const polylines = panel.entities.filter((entity): entity is Extract<CadEntity, { type: "polyline" }> => (
    entity.type === "polyline" && entity.points.length > 2
  ))
  const mask = polylines
    .map(entity => ({ entity, score: polygonScore(entity.points) }))
    .sort((a, b) => b.score - a.score)[0]?.entity

  if (mask && mask.type === "polyline") {
    ctx.beginPath()
    const first = mask.points[0]
    ctx.moveTo((first.x - panel.bounds.minX) * stitchesPerInch, (panel.bounds.maxY - first.y) * rowsPerInch)
    for (let i = 1; i < mask.points.length; i += 1) {
      const point = mask.points[i]
      ctx.lineTo((point.x - panel.bounds.minX) * stitchesPerInch, (panel.bounds.maxY - point.y) * rowsPerInch)
    }
    ctx.closePath()
    ctx.fill()
  } else {
    for (const entity of panel.entities) {
      ctx.beginPath()
      if (entity.type === "line") {
        ctx.moveTo((entity.p1.x - panel.bounds.minX) * stitchesPerInch, (panel.bounds.maxY - entity.p1.y) * rowsPerInch)
        ctx.lineTo((entity.p2.x - panel.bounds.minX) * stitchesPerInch, (panel.bounds.maxY - entity.p2.y) * rowsPerInch)
      } else if (entity.points.length > 1) {
        const first = entity.points[0]
        ctx.moveTo((first.x - panel.bounds.minX) * stitchesPerInch, (panel.bounds.maxY - first.y) * rowsPerInch)
        for (let i = 1; i < entity.points.length; i += 1) {
          const point = entity.points[i]
          ctx.lineTo((point.x - panel.bounds.minX) * stitchesPerInch, (panel.bounds.maxY - point.y) * rowsPerInch)
        }
        if (entity.closed) ctx.closePath()
      } else {
        continue
      }
      ctx.stroke()
    }
  }

  const image = ctx.getImageData(0, 0, width, height)
  let hasInk = false
  for (let i = 0; i < image.data.length; i += 4) {
    if (image.data[i] < 245 || image.data[i + 1] < 245 || image.data[i + 2] < 245) {
      hasInk = true
      break
    }
  }
  if (!hasInk) {
    ctx.fillStyle = "#000000"
    ctx.fillRect(0, 0, width, height)
  }

  return canvasToBmpDataUrl(canvas)
}

function polygonScore(points: CadPoint[]) {
  let bounds = emptyBounds()
  let area = 0
  for (let i = 0; i < points.length; i += 1) {
    const point = points[i]
    const next = points[(i + 1) % points.length]
    bounds = expandBounds(bounds, point)
    area += point.x * next.y - next.x * point.y
  }
  const normalized = normalizeBounds(bounds)
  const bboxArea = Math.abs((normalized.maxX - normalized.minX) * (normalized.maxY - normalized.minY))
  return Math.max(Math.abs(area / 2), bboxArea)
}

export function canvasToBmpDataUrl(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return ""
  const width = canvas.width
  const height = canvas.height
  const imageData = ctx.getImageData(0, 0, width, height).data
  const rowSize = Math.floor((24 * width + 31) / 32) * 4
  const pixelArraySize = rowSize * height
  const fileSize = 54 + pixelArraySize
  const buffer = new ArrayBuffer(fileSize)
  const view = new DataView(buffer)
  let offset = 0

  function writeUint16(value: number) {
    view.setUint16(offset, value, true)
    offset += 2
  }

  function writeUint32(value: number) {
    view.setUint32(offset, value, true)
    offset += 4
  }

  view.setUint8(offset++, 0x42)
  view.setUint8(offset++, 0x4d)
  writeUint32(fileSize)
  writeUint16(0)
  writeUint16(0)
  writeUint32(54)
  writeUint32(40)
  writeUint32(width)
  writeUint32(height)
  writeUint16(1)
  writeUint16(24)
  writeUint32(0)
  writeUint32(pixelArraySize)
  writeUint32(2835)
  writeUint32(2835)
  writeUint32(0)
  writeUint32(0)

  for (let y = height - 1; y >= 0; y -= 1) {
    const rowStart = 54 + (height - 1 - y) * rowSize
    for (let x = 0; x < width; x += 1) {
      const src = (y * width + x) * 4
      const dst = rowStart + x * 3
      view.setUint8(dst, imageData[src + 2])
      view.setUint8(dst + 1, imageData[src + 1])
      view.setUint8(dst + 2, imageData[src])
    }
  }

  const bytes = new Uint8Array(buffer)
  let binary = ""
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return `data:image/bmp;base64,${btoa(binary)}`
}
