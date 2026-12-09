import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import {
  groupConnectedPanels,
  parseDxfDocument,
} from "../src/pattern-cad-kernel"

const dxfPath = join(__dirname, "./fixtures/mock-neck-top-all-panels.dxf")
const dxf = readFileSync(dxfPath, "utf8")

describe("groupConnectedPanels — Mock Neck Top", () => {
  const parsed = parseDxfDocument(dxf)
  const nameFor = (panelId: string) =>
    parsed.panels.find(panel => panel.id === panelId)?.name.split(".")[0] ?? ""

  it("parses the 11 raw DXF blocks", () => {
    expect(parsed.panels.length).toBe(11)
  })

  // Restore-on-reload depends on piece ids being stable across parses: saved
  // panel groups reference these ids, so they must match when the DXF is
  // re-parsed on load. Random ids would make groups resolve to nothing (blank).
  it("assigns deterministic piece ids that are stable across re-parses", () => {
    const again = parseDxfDocument(dxf)
    expect(parsed.panels.map(p => p.id)).toEqual(again.panels.map(p => p.id))
    expect(parsed.panels[0].id).toBe("piece-0")
  })

  // Touch-only grouping: 6 of the 7 physical panels are detected automatically.
  // The left sleeve is drawn as two pieces 1.53in apart (they never touch), so
  // it stays split; the user merges it manually. Raising the epsilon to catch it
  // would wrongly glue the pocket (1.14in) to the collar, so 7 is the correct,
  // predictable automatic result for this file.
  it("collapses 11 blocks into 7 connected groups", () => {
    const groups = groupConnectedPanels(parsed.panels)
    expect(groups.length).toBe(7)
  })

  it("attaches each hem band to its body via geometry touch (the 'missing bottom')", () => {
    const groups = groupConnectedPanels(parsed.panels)
    const bodyGroups = groups.filter(group =>
      group.panelIds.some(id => nameFor(id).startsWith("Pattern1")),
    )
    expect(bodyGroups.length).toBe(2)
    for (const group of bodyGroups) {
      const names = group.panelIds.map(nameFor)
      expect(names.some(name => name.startsWith("Pattern1"))).toBe(true) // body
      expect(names.some(name => name.startsWith("Pattern7"))).toBe(true) // hem band
    }
  })

  it("merges the touching right sleeve + cuff into one group", () => {
    const groups = groupConnectedPanels(parsed.panels)
    const group = groups.find(g => g.panelIds.map(nameFor).includes("Pattern3"))
    expect(group).toBeDefined()
    expect(group!.panelIds.map(nameFor)).toContain("Pattern7")
  })

  it("keeps the non-touching left sleeve as two separate groups", () => {
    const groups = groupConnectedPanels(parsed.panels)
    const leftBand = groups.find(g => g.panelIds.map(nameFor).includes("Pattern7 Mirror 1"))
    const leftSleeve = groups.find(g => g.panelIds.map(nameFor).includes("Pattern3 Mirror 1"))
    expect(leftBand).toBeDefined()
    expect(leftSleeve).toBeDefined()
    expect(leftBand!.panelIds).not.toEqual(leftSleeve!.panelIds)
  })

  it("does not chain distinct same-prefix hems together (front hem vs back hem)", () => {
    const groups = groupConnectedPanels(parsed.panels)
    const frontHem = groups.find(g => g.panelIds.map(nameFor).includes("Pattern7 Copy 1"))
    const backHem = groups.find(g => g.panelIds.map(nameFor).includes("Pattern7 Copy 3"))
    expect(frontHem).toBeDefined()
    expect(backHem).toBeDefined()
    // They must be in different groups (different physical panels: front vs back).
    expect(frontHem!.panelIds).not.toEqual(backHem!.panelIds)
  })

  it("assigns every raw block to exactly one group", () => {
    const groups = groupConnectedPanels(parsed.panels)
    const assigned = groups.flatMap(group => group.panelIds)
    expect(assigned.length).toBe(parsed.panels.length)
    expect(new Set(assigned).size).toBe(parsed.panels.length)
  })
})
