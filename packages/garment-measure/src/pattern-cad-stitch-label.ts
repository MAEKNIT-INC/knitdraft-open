import type { Measurement } from "./pattern-cad-kernel"

// Conversions use the displayed measurement length, including overrides.
export function formatStitchLabel(valueIn: number, needlesPerInch: number, rowsPerInch: number, measurement?: Pick<Measurement, "kind" | "generatedRole">): string {
  const needles = Math.round(Math.abs(valueIn) * needlesPerInch)
  const rows = Math.round(Math.abs(valueIn) * rowsPerInch)
  // The 90-degree tool stores its two legs as seam dimensions.
  if (measurement?.generatedRole?.startsWith("seam:")) {
    if (measurement.kind === "horizontal") return `(${needles} Needles)`
    if (measurement.kind === "vertical") return `(${rows} Rows)`
  }
  return `(${needles} Needles, ${rows} Rows)`
}
