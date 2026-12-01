// Normalized difference with the first clear trough, to favor the fundamental
// over octave multiples. A fixed window keeps the lag comparisons comparable.
export function detectPitch(samples: Float32Array, sampleRate: number, difference: Float32Array) {
  const window = samples.length >> 1
  let energy = 0
  for (const sample of samples) energy += sample * sample
  const level = Math.sqrt(energy / samples.length)
  if (level < 0.003) return { level, midi: null }

  const maxLag = Math.min(window - 1, difference.length - 1, Math.ceil(sampleRate / 55))
  const minLag = Math.max(2, Math.floor(sampleRate / 1800))
  let sum = 0
  difference[0] = 1
  for (let lag = 1; lag <= maxLag; lag++) {
    let distance = 0
    for (let i = 0; i < window; i++) {
      const delta = samples[i] - samples[i + lag]
      distance += delta * delta
    }
    sum += distance
    difference[lag] = sum > 0 ? distance * lag / sum : 1
    if (lag > minLag && difference[lag - 1] < 0.16 && difference[lag] >= difference[lag - 1]) {
      const center = difference[lag - 1]
      const left = difference[lag - 2]
      const right = difference[lag]
      const offset = (left - right) / (2 * (left + right - 2 * center) || 1)
      const frequency = sampleRate / (lag - 1 + offset)
      return { level, midi: 69 + 12 * Math.log2(frequency / 440) }
    }
  }
  return { level, midi: null }
}
