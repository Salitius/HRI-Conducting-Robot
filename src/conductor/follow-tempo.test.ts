import { expect, it } from 'vitest'
import { nextFollowRatio } from './follow-tempo'

it('approaches the performer gradually and bounds extreme estimates', () => {
  expect(nextFollowRatio(1, 1.1)).toBeCloseTo(1.04)
  expect(nextFollowRatio(1, 2)).toBeCloseTo(1.08)
  expect(nextFollowRatio(1, 0.1)).toBeCloseTo(0.92)
  expect(nextFollowRatio(1.5, 8)).toBe(1.5)
  expect(nextFollowRatio(0.5, 0.1)).toBe(0.5)
})
