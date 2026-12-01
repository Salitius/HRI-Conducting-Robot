import { expect, it } from 'vitest'
import { parseMusicXML } from './musicxml-parser'
import { listScoreParts, selectScorePart } from './score-parts'

it('isolates the selected part and inherits a shared meter and tempo from the first part', () => {
  const xml = `<score-partwise>
    <part-list>
      <score-part id="P1"><part-name>Flute</part-name></score-part>
      <score-part id="P2"><part-name>Clarinet</part-name></score-part>
    </part-list>
    <part id="P1"><measure>
      <attributes><time><beats>3</beats><beat-type>4</beat-type></time></attributes>
      <direction><sound tempo="90"/></direction>
      <note><rest/><duration>3</duration></note>
    </measure></part>
    <part id="P2"><measure>
      <attributes><divisions>2</divisions><transpose><chromatic>-2</chromatic></transpose></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>2</duration></note>
    </measure></part>
  </score-partwise>`
  expect(listScoreParts(xml).map(part => part.name)).toEqual(['Flute', 'Clarinet'])
  const selected = selectScorePart(xml, 'P2')
  expect(listScoreParts(selected)).toEqual([{ id: 'P2', name: 'Clarinet' }])
  const timeline = parseMusicXML(selected)
  expect(timeline.initialTimeSignature.numerator).toBe(3)
  expect(timeline.initialTempo.quarterBpm).toBe(90)
  expect(timeline.notes[0]).toMatchObject({ midi: 60, duration: 1 })
})
