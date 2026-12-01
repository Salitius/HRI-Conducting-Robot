import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { readScoreFile } from './score-file'

it('opens the MusicXML entry declared in a compressed score manifest', async () => {
  const zip = new JSZip()
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="scores/waltz.xml"/></rootfiles></container>')
  const xml = '<score-partwise><movement-title>Valsé</movement-title></score-partwise>'
  zip.file('scores/waltz.xml', xml)
  zip.file('other.xml', '<unrelated/>')
  const data = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })
  const file = { name: 'waltz.MXL', size: data.byteLength, arrayBuffer: async () => data, text: async () => '' }
  await expect(readScoreFile(file)).resolves.toBe(xml)
})

it('requires a manifest in compressed MusicXML files', async () => {
  const data = await new JSZip().generateAsync({ type: 'arraybuffer' })
  await expect(readScoreFile({
    name: 'missing.mxl', size: data.byteLength, arrayBuffer: async () => data, text: async () => '',
  })).rejects.toThrow('missing META-INF/container.xml')
})
