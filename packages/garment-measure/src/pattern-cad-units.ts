export type MeasurementUnit = 'in' | 'cm'

// Geometry, overrides, and stitch calculations always use unrounded inches.
export function inchesToUnit(valueIn: number, unit: MeasurementUnit) {
  return unit === 'cm' ? valueIn * 2.54 : valueIn
}

export function unitToInches(value: number, unit: MeasurementUnit) {
  return unit === 'cm' ? value / 2.54 : value
}

export function displayMeasurement(valueIn: number, unit: MeasurementUnit) {
  const value = inchesToUnit(valueIn, unit)
  if (unit === 'in') return Math.round(value * 8) / 8
  return Math.round(value * 2) / 2
}

export function formatMeasurement(valueIn: number, unit: MeasurementUnit = 'in') {
  return String(displayMeasurement(valueIn, unit))
}
