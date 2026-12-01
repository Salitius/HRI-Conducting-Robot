import type { JSZipObject } from 'jszip'

const MAX_ARCHIVE_BYTES = 16 * 1024 * 1024
const MAX_SCORE_BYTES = 32 * 1024 * 1024

// JSZip exposes internalStream in browsers, but its declarations only list Node streams.
interface BrowserZipEntry extends JSZipObject {
  internalStream(type: 'uint8array'): {
    on(event: 'data', handler: (chunk: Uint8Array) => void): void
    on(event: 'error', handler: (error: Error) => void): void
    on(event: 'end', handler: () => void): void
    pause(): void
    resume(): void
  }
}

function readEntry(entry: JSZipObject, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let bytes = 0
    const decoder = new TextDecoder()
    const chunks: string[] = []
    const stream = (entry as BrowserZipEntry).internalStream('uint8array')
    stream.on('data', (chunk) => {
      bytes += chunk.byteLength
      if (bytes > limit) {
        stream.pause()
        reject(new Error('The compressed MusicXML entry is too large.'))
        return
      }
      chunks.push(decoder.decode(chunk, { stream: true }))
    })
    stream.on('error', reject)
    stream.on('end', () => resolve(chunks.join('') + decoder.decode()))
    stream.resume()
  })
}

export async function readScoreFile(file: Pick<File, 'name' | 'size' | 'text' | 'arrayBuffer'>): Promise<string> {
  if (!/\.mxl$/i.test(file.name)) return file.text()
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error('The compressed MusicXML file is too large.')

  const { default: JSZip } = await import('jszip')
  const archive = await JSZip.loadAsync(await file.arrayBuffer())
  const container = archive.file('META-INF/container.xml')
  if (!container) throw new Error('This .mxl file is missing META-INF/container.xml.')

  const manifest = new DOMParser().parseFromString(await readEntry(container, 64 * 1024), 'application/xml')
  const roots = Array.from(manifest.querySelectorAll('rootfile[full-path]'))
  const root = roots.find(item => item.getAttribute('media-type') === 'application/vnd.recordare.musicxml+xml') ?? roots[0]
  const path = root?.getAttribute('full-path')
  const score = path ? archive.file(path) : null
  if (!score) throw new Error('The MusicXML score listed in this .mxl file could not be found.')
  return readEntry(score, MAX_SCORE_BYTES)
}
