import type { MusicalTimeline } from '../music/types'

export interface PracticeNote {
  midi: number
  seconds: number
  measure: number
}

export function practiceNotes(timeline: MusicalTimeline): PracticeNote[] {
  if (timeline.practiceCompatible === false || !timeline.notes.length) return []

  let elapsed = 0
  const starts = timeline.measures.map((measure) => {
    const start = elapsed
    elapsed += measure.durationQuarter * 60 / measure.tempo.quarterBpm
    return start
  })

  const notes: PracticeNote[] = []
  for (const note of timeline.notes) {
    if (note.midi === undefined || note.midi < 34 || note.midi > 92 || note.duration <= 0) return []
    const measure = timeline.measures[note.measureIndex]
    const seconds = starts[note.measureIndex] + (note.onset - measure.startQuarter) * 60 / measure.tempo.quarterBpm
    if (notes.length && seconds <= notes[notes.length - 1].seconds) return []
    notes.push({ midi: note.midi, seconds, measure: note.measureIndex + 1 })
  }
  return notes
}

export interface MeasureReview {
  measure: number
  matched: number
  attempted: number
  firstTry: number
  tempoRatio: number | null
}

interface NoteReview {
  matched: boolean
  missedFirst: boolean
  ratio?: number
}

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']

export function noteLabel(midi: number): string {
  const rounded = Math.round(midi)
  return NAMES[(rounded % 12 + 12) % 12] + (Math.floor(rounded / 12) - 1)
}

export class PracticeSession {
  index = 0
  detected: number | null = null
  tempoRatio: number | null = null
  accepted = false
  private pendingAt = 0
  private candidate: number | null = null
  private candidateAt = 0
  private previousPitch: number | null = null
  private previousOnset: number | undefined
  private quietSince: number | undefined
  private envelope = 0
  private lastAttack = -Infinity
  private intervals: number[] = []
  private reviews = new Map<number, NoteReview>()

  constructor(private notes: PracticeNote[], private speed = 1, private lockedOctaveOffset?: number) {}

  get target() { return this.notes[this.index] }
  get complete() { return this.index === this.notes.length - 1 && this.accepted }
  get octaveOffset() { return this.lockedOctaveOffset }

  pitchError(midi: number): number {
    const difference = midi - this.target.midi
    return difference - (this.lockedOctaveOffset ?? 12 * Math.round(difference / 12))
  }

  summarize(): MeasureReview[] {
    const measures = new Map<number, { matched: number; attempted: number; firstTry: number; ratios: number[] }>()
    for (const [index, review] of this.reviews) {
      const measure = this.notes[index].measure
      const row = measures.get(measure) ?? { matched: 0, attempted: 0, firstTry: 0, ratios: [] }
      row.attempted++
      if (review.matched) row.matched++
      if (review.matched && !review.missedFirst) row.firstTry++
      if (review.ratio !== undefined) row.ratios.push(review.ratio)
      measures.set(measure, row)
    }
    return Array.from(measures, ([measure, { ratios, ...row }]) => ({
      measure,
      ...row,
      tempoRatio: ratios.length ? median(ratios) : null,
    }))
  }

  sample(time: number, midi: number | null, level: number): void {
    const accent = this.envelope > 0 && level > Math.max(0.008, this.envelope * 2.5)
    this.envelope = 0.75 * this.envelope + 0.25 * level
    if (midi === null) {
      this.quietSince ??= time
      this.candidate = null
      if (time - this.quietSince >= 0.06) {
        this.previousPitch = null
        this.detected = null
      }
      return
    }
    this.quietSince = undefined
    if (this.candidate === null || Math.abs(midi - this.candidate) > 0.5) {
      this.candidate = midi
      this.candidateAt = time
      return
    }
    this.detected = midi
    const changed = this.previousPitch === null || Math.abs(midi - this.previousPitch) >= 0.55
    if ((changed || accent) && time - this.lastAttack >= 0.09) {
      this.lastAttack = time
      this.previousPitch = midi
      this.pendingAt = changed ? this.candidateAt : time
      if (this.accepted && !this.complete) {
        this.index++
        this.accepted = false
      }
    }

    if (this.accepted || this.lastAttack === -Infinity) return
    const review = this.reviews.get(this.index) ?? { matched: false, missedFirst: false }
    this.reviews.set(this.index, review)
    const pitchError = this.pitchError(midi)
    if (Math.abs(pitchError) >= 0.5) {
      review.missedFirst = true
      return
    }
    this.lockedOctaveOffset ??= 12 * Math.round((midi - this.target.midi) / 12)
    review.matched = true
    if (this.previousOnset !== undefined && this.index > 0) {
      const expected = this.target.seconds - this.notes[this.index - 1].seconds
      const actual = this.pendingAt - this.previousOnset
      if (actual > 0) {
        review.ratio = expected / (actual * this.speed)
        this.intervals = [...this.intervals.slice(-2), review.ratio]
        if (this.intervals.length >= 2) this.tempoRatio = median(this.intervals)
      }
    }
    this.previousOnset = this.pendingAt
    this.accepted = true
  }
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return (sorted[middle] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2
}
