// Ratios compare the performer's recent tempo with the selected practice tempo.
export function nextFollowRatio(current: number, measured: number): number {
  const target = Math.min(1.5, Math.max(0.5, measured))
  const step = Math.min(0.08, Math.max(-0.08, (target - current) * 0.4))
  return current + step
}
