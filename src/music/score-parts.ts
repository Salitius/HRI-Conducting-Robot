export interface ScorePart {
  id: string
  name: string
}

function partElements(root: Element): Element[] {
  return root.localName === 'score-partwise' ? Array.from(root.querySelectorAll(':scope > part')) : []
}

export function listScoreParts(xml: string): ScorePart[] {
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
  const names = new Map(Array.from(root.querySelectorAll('part-list > score-part'), part => [
    part.getAttribute('id'),
    part.querySelector('part-name')?.textContent?.trim(),
  ]))
  return partElements(root).flatMap((part, index) => {
    const id = part.getAttribute('id')
    return id ? [{ id, name: names.get(id) || `Part ${index + 1}` }] : []
  })
}

export function selectScorePart(xml: string, id: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const parts = partElements(root)
  const selected = parts.find(part => part.getAttribute('id') === id)
  if (!selected) throw new Error('The selected part was not found in the score.')
  if (parts.length === 1) return xml

  const first = parts[0]
  if (selected !== first) {
    const firstMeasures = first.querySelectorAll(':scope > measure')
    Array.from(selected.querySelectorAll(':scope > measure')).forEach((measure, index) => {
      const reference = firstMeasures[index]
      if (!reference) return
      if (!measure.querySelector('attributes > time')) {
        const meter = reference.querySelector('attributes > time')
        if (meter) {
          let attributes = measure.querySelector('attributes')
          if (!attributes) {
            attributes = doc.createElement('attributes')
            measure.prepend(attributes)
          }
          const before = Array.from(attributes.children).find(child =>
            !['footnote', 'level', 'divisions', 'key'].includes(child.localName))
          attributes.insertBefore(meter.cloneNode(true), before ?? null)
        }
      }
      if (!measure.querySelector('direction metronome, direction sound[tempo]')) {
        const metronome = reference.querySelector('direction metronome')
        const tempo = reference.querySelector('direction sound[tempo]')
        if (metronome || tempo) {
          const direction = doc.createElement('direction')
          const type = doc.createElement('direction-type')
          const words = doc.createElement('words')
          words.textContent = 'Tempo'
          type.append(metronome?.cloneNode(true) ?? words)
          direction.append(type)
          if (tempo) {
            const sound = doc.createElement('sound')
            sound.setAttribute('tempo', tempo.getAttribute('tempo')!)
            direction.append(sound)
          }
          measure.insertBefore(direction, measure.querySelector(':scope > note'))
        }
      }
    })
  }

  for (const part of parts) if (part !== selected) part.remove()
  for (const entry of root.querySelectorAll('part-list > score-part, part-list > part-group')) {
    if (entry.localName !== 'score-part' || entry.getAttribute('id') !== id) entry.remove()
  }
  return new XMLSerializer().serializeToString(doc)
}
