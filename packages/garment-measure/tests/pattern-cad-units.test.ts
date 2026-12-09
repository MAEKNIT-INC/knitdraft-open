import { describe, expect, it } from 'vitest'
import { displayMeasurement, formatMeasurement, inchesToUnit, unitToInches } from '../src/pattern-cad-units'

describe('Panel CAD measurement units', () => {
  it.each([[1.27, 1.25], [6.76, 6.75], [7.98, 8], [5.23, 5.25], [5.33, 5.375], [0.0625, 0.125], [0, 0]])('rounds %s inches to %s', (input, expected) => {
    expect(displayMeasurement(input, 'in')).toBe(expected)
  })

  it('rounds cm to the nearest half centimetre', () => {
    expect(displayMeasurement(unitToInches(13.1, 'cm'), 'cm')).toBe(13)
    expect(displayMeasurement(unitToInches(13.5, 'cm'), 'cm')).toBe(13.5)
    expect(displayMeasurement(unitToInches(13, 'cm'), 'cm')).toBe(13)
    expect(displayMeasurement(unitToInches(13.3, 'cm'), 'cm')).toBe(13.5)
    expect(displayMeasurement(unitToInches(13.25, 'cm'), 'cm')).toBe(13.5)
    expect(displayMeasurement(0, 'cm')).toBe(0)
  })

  it('converts edits without applying display rounding to stored inches', () => {
    const inches = 5.33123456789
    expect(unitToInches(inchesToUnit(inches, 'cm'), 'cm')).toBeCloseTo(inches, 12)
    expect(unitToInches(13.1, 'cm')).toBe(13.1 / 2.54)
    expect(unitToInches(inches, 'in')).toBe(inches)
    expect(formatMeasurement(inches, 'in')).toBe('5.375')
    expect(formatMeasurement(7.98, 'in')).toBe('8')
  })
})
