import { describe, expect, it } from 'vitest'
import { PlaybackEngine } from './playback-engine'
import { parseMusicXML } from '../music/musicxml-parser'

const timeline = parseMusicXML('<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>Test</part-name></score-part></part-list><part id="P1"><measure><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>120</per-minute></metronome></direction-type></direction><note><rest/><duration>4</duration></note></measure></part></score-partwise>')

describe('PlaybackEngine state', () => {
  it('holds at each unmatched note and resumes from the held position', async () => {
    let now = 0
    const fake = { get currentTime() { return now }, state: 'running' } as AudioContext
    const engine = new PlaybackEngine(timeline, () => fake)
    engine.setFollowOnsets([0, 0.5, 1])
    await engine.play()
    now = 3
    expect(engine.position().elapsedSeconds).toBe(0)
    expect(engine.waitingForNote).toBe(true)
    engine.matchNotes(1)
    now = 3.25
    expect(engine.position().elapsedSeconds).toBe(0.25)
    now = 4
    expect(engine.position().elapsedSeconds).toBe(0.5)
    engine.matchNotes(2)
    engine.matchNotes(3)
    expect(engine.position().elapsedSeconds).toBe(1)
    expect(engine.waitingForNote).toBe(false)
  })

  it('waits for the first note again after a count-in on each loop', async () => {
    let now = 0
    const fake = { get currentTime() { return now }, state: 'running' } as AudioContext
    const engine = new PlaybackEngine(timeline, () => fake)
    engine.setRange(0, 0, true, true)
    engine.setFollowOnsets([0])
    await engine.play()
    engine.position()
    expect(engine.countingIn).toBe(true)
    now = 2
    engine.position()
    expect(engine.waitingForNote).toBe(true)
    engine.matchNotes(1)
    now = 6
    expect(engine.position().elapsedSeconds).toBe(0)
    expect(engine.iteration).toBe(1)
    expect(engine.waitingForNote).toBe(true)
  })

  it('supports play, pause, resume, and reset without losing elapsed score time', async () => {
    let now = 0
    const fake = { get currentTime() { return now }, state: 'running', resume: async () => {}, close: async () => {} } as unknown as AudioContext
    const engine = new PlaybackEngine(timeline, () => fake)
    expect(engine.state).toBe('stopped')
    expect(engine.position().beatIndex).toBe(0)
    await engine.play()
    now = 0.75
    expect(engine.state).toBe('playing')
    expect(engine.position().beatIndex).toBe(1)
    engine.pause()
    expect(engine.state).toBe('paused')
    now = 2
    await engine.play()
    now = 2.25
    expect(engine.position().beatIndex).toBe(2)
    engine.reset()
    expect(engine.state).toBe('stopped')
    expect(engine.position().elapsedSeconds).toBe(0)
  })
  it('scales the count-in and changes speed without jumping in the score', async () => {
    let now = 0
    const fake = { get currentTime() { return now }, state: 'running' } as AudioContext
    const engine = new PlaybackEngine(timeline, () => fake)
    engine.setRange(0, 0, true, true)
    engine.setRate(0.5)
    await engine.play()
    now = 3
    expect(engine.position().beatIndex).toBe(3)
    expect(engine.countingIn).toBe(true)
    now = 5
    expect(engine.position().quarterPosition).toBe(1)
    engine.setRate(1)
    expect(engine.position().quarterPosition).toBe(1)
    now = 6.5
    expect(engine.position().beatIndex).toBe(0)
    expect(engine.iteration).toBe(1)
    expect(engine.countingIn).toBe(true)
  })

  it('uses parsed tempo for the score duration', () => { expect(timeline.durationSeconds).toBe(2) })
})
