import type { MusicalPosition, MusicalTimeline } from '../music/types'
import { positionAt } from '../music/musicxml-parser'

export type PlaybackState = 'stopped' | 'playing' | 'paused' | 'finished'

export class PlaybackEngine {
  private context: AudioContext | undefined
  private anchor = 0
  private pausedAt = 0
  private start = 0
  private end: number
  private countIn = 0
  private loop = false
  iteration = 0
  countingIn = false
  state: PlaybackState = 'stopped'

  constructor(private timeline: MusicalTimeline, private createAudioContext: () => AudioContext = () => new AudioContext()) { this.end = timeline.durationSeconds }

  setTimeline(timeline: MusicalTimeline): void { this.pause(); this.timeline = timeline; this.setRange(0, timeline.measures.length - 1, false, false) }
  setRange(first: number, last: number, loop: boolean, countIn: boolean): void {
    const measures = this.timeline.measures
    const starts = [0]
    for (const measure of measures) {
      starts.push(starts[starts.length - 1] + measure.durationQuarter * 60 / measure.tempo.quarterBpm)
    }
    const { tempo, timeSignature } = measures[first]
    this.start = starts[first]
    this.end = starts[last + 1]
    this.countIn = countIn ? timeSignature.numerator * 4 / timeSignature.denominator * 60 / tempo.quarterBpm : 0
    this.loop = loop
    this.reset()
  }

  async play(): Promise<void> {
    if (this.state === 'playing') return
    this.context ??= this.createAudioContext()
    if (this.context.state === 'suspended') await this.context.resume()
    if (this.state === 'finished' || this.state === 'stopped') this.pausedAt = this.start - this.countIn
    this.anchor = this.context.currentTime - this.pausedAt
    this.state = 'playing'
  }
  pause(): void {
    if (this.state !== 'playing') return
    this.pausedAt = this.elapsed()
    this.state = 'paused'
  }
  reset(): void {
    this.pausedAt = this.start
    this.iteration = 0
    this.countingIn = false
    this.state = 'stopped'
  }
  position(): MusicalPosition {
    let time = this.state === 'playing' ? this.elapsed() : this.pausedAt
    if (this.state === 'playing' && this.loop && time >= this.end) {
      const cycle = this.end - this.start + this.countIn
      const cycles = 1 + Math.floor((time - this.end) / cycle)
      this.iteration += cycles
      this.anchor += cycles * cycle
      time = this.elapsed()
    }
    this.countingIn = this.state !== 'stopped' && time < this.start
    if (this.countingIn) {
      const position = positionAt(this.timeline, this.start)
      const beatDuration = this.countIn / position.timeSignature.numerator
      const beat = Math.max(0, (time - this.start + this.countIn) / beatDuration)
      return { ...position, beatIndex: Math.floor(beat), beatProgress: beat % 1 }
    }
    if (this.state === 'playing' && time >= this.end) {
      this.pausedAt = this.end
      this.state = 'finished'
      return positionAt(this.timeline, this.end < this.timeline.durationSeconds ? this.end - 1e-8 : this.end)
    }
    return positionAt(this.timeline, time)
  }
  dispose(): void { this.pause(); void this.context?.close(); this.context = undefined }
  private elapsed(): number { return (this.context?.currentTime ?? 0) - this.anchor }
}
