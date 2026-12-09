import type { MusicalPosition, MusicalTimeline } from '../music/types'
import { positionAt } from '../music/musicxml-parser'

export type PlaybackState = 'stopped' | 'playing' | 'paused' | 'finished'

export class PlaybackEngine {
  private context: AudioContext | undefined
  private playRequest = 0
  private anchor = 0
  private anchorPosition = 0
  private rate = 1
  private metronome = false
  private clickTimer: ReturnType<typeof setInterval> | undefined
  private clicks = new Set<OscillatorNode>()
  private nextClick = -Infinity
  private pausedAt = 0
  private start = 0
  private end: number
  private countIn = 0
  private loop = false
  private followOnsets: readonly number[] = []
  private matchedNotes = 0
  get waitingForNote(): boolean {
    return this.state === 'playing' && this.elapsed() === this.followOnsets[this.matchedNotes]
  }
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

  setRate(rate: number): void {
    if (this.rate === rate) return
    if (this.state === 'playing') this.reanchor(this.elapsed())
    this.rate = rate
    this.restartMetronome()
  }

  setFollowOnsets(onsets: readonly number[], matchedNotes = 0): void {
    const time = this.state === 'playing' ? this.elapsed() : this.pausedAt
    this.followOnsets = onsets
    this.matchedNotes = matchedNotes
    this.reanchor(Math.min(time, this.followOnsets[this.matchedNotes] ?? Infinity))
    this.restartMetronome()
  }

  matchNotes(count: number): void {
    if (!this.followOnsets.length || count <= this.matchedNotes) return
    const time = this.elapsed()
    this.matchedNotes = count
    this.reanchor(Math.max(time, this.followOnsets[count - 1] ?? time))
    this.restartMetronome()
  }

  private reanchor(time: number): void {
    if (this.state === 'playing') {
      this.anchorPosition = time
      this.anchor = this.context!.currentTime
    } else {
      this.pausedAt = time
    }
  }

  setMetronome(enabled: boolean): void {
    this.metronome = enabled
    this.restartMetronome()
  }

  async play(): Promise<void> {
    if (this.state === 'playing') return
    const request = ++this.playRequest
    const context = this.context ??= this.createAudioContext()
    if (context.state === 'suspended') await context.resume()
    if (request !== this.playRequest) return
    if (this.state === 'finished' || this.state === 'stopped') {
      if (this.state === 'finished' && this.followOnsets.length) {
        this.matchedNotes = 0
        this.iteration++
      }
      this.pausedAt = this.start - this.countIn
    }
    this.anchor = context.currentTime
    this.anchorPosition = this.pausedAt
    this.state = 'playing'
    this.restartMetronome()
  }
  pause(): void {
    if (this.state !== 'playing') return
    this.pausedAt = this.elapsed()
    this.state = 'paused'
    this.stopMetronome()
  }
  reset(): void {
    this.playRequest++
    this.stopMetronome()
    this.pausedAt = this.start
    this.matchedNotes = 0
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
      this.matchedNotes = 0
      this.anchorPosition -= cycles * cycle
      time = this.elapsed()
    }
    this.countingIn = this.state !== 'stopped' && time < this.start
    if (this.countingIn) {
      const position = positionAt(this.timeline, this.start)
      const beatDuration = this.countIn / position.timeSignature.numerator
      const beat = Math.max(0, (time - this.start + this.countIn) / beatDuration)
      return { ...position, bpm: position.bpm * this.rate, beatIndex: Math.floor(beat), beatProgress: beat % 1 }
    }
    if (this.state === 'playing' && time >= this.end) {
      this.pausedAt = this.end
      this.state = 'finished'
      this.stopMetronome()
      return this.scaledPosition(this.end < this.timeline.durationSeconds ? this.end - 1e-8 : this.end)
    }
    return this.scaledPosition(time)
  }
  dispose(): void {
    this.playRequest++
    this.pause()
    void this.context?.close().catch(() => {})
    this.context = undefined
  }
  private scaledPosition(time: number): MusicalPosition {
    const position = positionAt(this.timeline, time)
    return { ...position, bpm: position.bpm * this.rate }
  }

  private elapsed(): number {
    const time = this.anchorPosition + ((this.context?.currentTime ?? 0) - this.anchor) * this.rate
    return Math.min(time, this.followOnsets[this.matchedNotes] ?? Infinity)
  }

  private restartMetronome(): void {
    this.stopMetronome()
    if (!this.metronome || !this.context || this.state !== 'playing') return
    this.nextClick = this.context.currentTime - 0.002
    this.scheduleClicks()
    this.clickTimer = setInterval(() => this.scheduleClicks(), 25)
  }

  private stopMetronome(): void {
    clearInterval(this.clickTimer)
    this.clickTimer = undefined
    for (const click of this.clicks) click.stop()
    this.clicks.clear()
  }

  private scheduleClicks(): void {
    const context = this.context!
    const now = context.currentTime
    const position = this.position()
    if (this.state !== 'playing' || this.waitingForNote) return
    const { tempo, timeSignature } = this.timeline.measures[position.measureIndex]
    const beatSeconds = 60 / (tempo.quarterBpm * this.rate) * 4 / timeSignature.denominator
    const nextBeat = now + (1 - position.beatProgress) * beatSeconds
    const beatStart = nextBeat - beatSeconds
    const limit = Math.min(this.end, this.followOnsets[this.matchedNotes] ?? Infinity)
    const rangeEnd = now + (limit - this.elapsed()) / this.rate
    if (beatStart >= this.nextClick && now - beatStart < 0.045) {
      this.clickAt(now, position.beatIndex === 0)
      this.nextClick = now + 0.002
    }
    if (nextBeat < now + 0.065 && nextBeat < rangeEnd - 0.005 && nextBeat > this.nextClick) {
      this.clickAt(nextBeat, position.beatIndex + 1 === position.timeSignature.numerator)
      this.nextClick = nextBeat + 0.002
    }
  }

  private clickAt(time: number, accent: boolean): void {
    const context = this.context!
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.frequency.value = accent ? 1560 : 1040
    gain.gain.setValueAtTime(accent ? 0.15 : 0.08, time)
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.04)
    oscillator.connect(gain).connect(context.destination)
    this.clicks.add(oscillator)
    oscillator.onended = () => {
      this.clicks.delete(oscillator)
      oscillator.disconnect()
      gain.disconnect()
    }
    oscillator.start(time)
    oscillator.stop(time + 0.04)
  }
}
