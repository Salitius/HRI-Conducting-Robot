import { describe, expect, it } from 'vitest'
import { parseMusicXML } from '../music/musicxml-parser'
import { detectPitch } from './pitch'
import { practiceNotes, PracticeSession } from './practice-session'

describe('microphone practice', () => {
  it.each([58.27, 440, 1661.22])('detects a note 30 cents sharp at %s Hz and rejects silence', (frequency) => {
    const sampleRate = 48000
    const shifted = frequency * 2 ** (30 / 1200)
    const samples = Float32Array.from({ length: 4096 }, (_, i) =>
      0.15 * Math.sin(2 * Math.PI * i * shifted / sampleRate)
      + 0.1 * Math.sin(4 * Math.PI * i * shifted / sampleRate),
    )
    const difference = new Float32Array(samples.length / 2)
    expect(detectPitch(samples, sampleRate, difference).midi).toBeCloseTo(69 + 12 * Math.log2(shifted / 440), 1)
    samples.fill(0)
    expect(detectPitch(samples, sampleRate, difference).midi).toBeNull()
  })

  it('uses sounding pitch and each measure’s score tempo', () => {
    const score = `<score-partwise><part id="P1">
      <measure number="1">
        <attributes><transpose><chromatic>-2</chromatic></transpose></attributes>
        <direction><sound tempo="120"/></direction>
        <note><pitch><step>D</step><alter>1</alter><octave>4</octave></pitch><duration>1</duration></note>
      </measure>
      <measure number="2">
        <direction><sound tempo="60"/></direction>
        <note><rest/><duration>1</duration></note>
        <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration></note>
      </measure>
    </part></score-partwise>`
    expect(practiceNotes(parseMusicXML(score))).toEqual([
      { midi: 61, seconds: 0, measure: 1 },
      { midi: 65, seconds: 3, measure: 2 },
    ])
    expect(practiceNotes(parseMusicXML(score.replace(
      '<note><pitch><step>G', '<note><chord/><pitch><step>G',
    )))).toEqual([])
  })

  it.each([0.8, 1, 1.2])('measures a tempo ratio of %s without a conductor clock', (ratio) => {
    const notes = [60, 62, 64].map((midi, seconds) => ({ midi, seconds, measure: 1 }))
    const session = new PracticeSession(notes)
    notes.forEach(({ midi, seconds }) => {
      session.sample(5 + seconds / ratio, midi, 0.1)
      session.sample(5.03 + seconds / ratio, midi, 0.1)
    })
    expect(session.tempoRatio).toBeCloseTo(ratio)
    expect(session.complete).toBe(true)
  })

  it('lets a player retry a wrong note and separates repeated pitches after silence', () => {
    const notes = [60, 60, 64].map((midi, seconds) => ({ midi, seconds, measure: 1 }))
    const session = new PracticeSession(notes)
    session.sample(0, 60, 0.1)
    session.sample(0.03, 60, 0.1)
    session.sample(0.5, 60, 0.1)
    expect(session.index).toBe(0)
    session.sample(0.8, null, 0)
    session.sample(0.9, null, 0)
    session.sample(1, 60, 0.1)
    session.sample(1.03, 60, 0.1)
    expect(session.index).toBe(1)
    session.sample(2, 65, 0.1)
    session.sample(2.03, 65, 0.1)
    expect(session.index).toBe(2)
    expect(session.detected).toBe(65)
    expect(session.summarize()[0]).toMatchObject({ matched: 2, attempted: 3, firstTry: 2 })
    expect(session.complete).toBe(false)
    session.sample(2.2, 64, 0.1)
    session.sample(2.23, 64, 0.1)
    expect(session.complete).toBe(true)
    expect(session.summarize()[0]).toMatchObject({ matched: 3, attempted: 3, firstTry: 2 })
  })
})
