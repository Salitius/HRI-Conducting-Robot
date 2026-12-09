<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../i18n'
import { OpenSheetMusicDisplay, TransposeCalculator } from 'opensheetmusicdisplay'
import { writtenToSoundingOffset } from '../music/musicxml-parser'
import type { MusicalPosition } from '../music/types'

const props = defineProps<{ xml: string; instrumentOffset: number | null; position: MusicalPosition; playing: boolean }>()
const host = ref<HTMLDivElement>()
const error = ref(false)
let osmd: OpenSheetMusicDisplay | undefined
let cursorReady = false
let lastTargetTimestamp = 0
let nextCursorTimestamp: number | undefined

function resetScoreCursor(): void {
  osmd?.cursor.reset()
  lastTargetTimestamp = 0
  nextCursorTimestamp = undefined
}

function syncScoreCursor(quarterPosition: number): void {
  if (!osmd) return
  // The app's timeline is in quarter notes; OSMD timestamps are whole-note fractions.
  const targetTimestamp = Math.max(0, quarterPosition) / 4
  const epsilon = 1e-7

  // Playback can restart from the end of a score. Rewind the iterator before seeking.
  if (targetTimestamp + epsilon < lastTargetTimestamp) resetScoreCursor()

  // Avoid moving the DOM cursor every animation frame between note onsets.
  if (nextCursorTimestamp !== undefined && targetTimestamp + epsilon < nextCursorTimestamp) {
    lastTargetTimestamp = targetTimestamp
    return
  }

  const iterator = osmd.cursor.iterator
  let nextTimestamp: number | undefined
  let steps = 0
  while (!iterator.EndReached && steps++ < 10000) {
    const timestamp = iterator.currentTimeStamp?.RealValue ?? 0
    if (timestamp > targetTimestamp + epsilon) {
      nextTimestamp = timestamp
      osmd.cursor.previous()
      break
    }
    osmd.cursor.next()
  }

  if (iterator.EndReached) {
    osmd.cursor.previous()
    nextCursorTimestamp = Number.POSITIVE_INFINITY
  } else {
    nextCursorTimestamp = nextTimestamp
  }
  lastTargetTimestamp = targetTimestamp
}

async function render(): Promise<void> {
  if (!host.value || !props.xml) return
  error.value = false
  cursorReady = false
  osmd?.clear()
  const source = props.xml
  const instrumentOffset = props.instrumentOffset
  const display = new OpenSheetMusicDisplay(host.value, { autoResize: true, drawTitle: true, drawPartNames: false, followCursor: false, backend: 'svg' })
  osmd = display
  try {
    const document = new DOMParser().parseFromString(source, 'application/xml')
    await display.load(document)
    if (display !== osmd) return
    if (instrumentOffset !== null) {
      const transposition = document.querySelector('part > measure > attributes > transpose, part > measure > note > pitch')
      const sourceOffset = transposition?.localName === 'transpose' ? writtenToSoundingOffset(transposition) : 0
      const shift = sourceOffset + instrumentOffset
      if (shift) {
        display.TransposeCalculator = new TransposeCalculator()
        display.Sheet.Transpose = shift
        display.updateGraphic()
      }
    }
    display.render()
    display.cursor.show()
    resetScoreCursor()
    cursorReady = true
    syncScoreCursor(props.position.quarterPosition)
  } catch {
    if (display !== osmd) return
    error.value = true
  }
}

onMounted(() => { void render() })
watch(() => [props.xml, props.instrumentOffset], async () => { await render() })
watch(() => [props.position.quarterPosition, props.playing], ([quarterPosition]) => {
  if (!cursorReady) return
  syncScoreCursor(Number(quarterPosition))
}, { flush: 'post' })

onBeforeUnmount(() => { osmd?.clear(); osmd = undefined })
</script>

<template>
  <div class="score-wrap">
    <div
      v-if="error"
      class="score-error"
    >
      {{ t('renderFailed') }}
    </div>
    <div
      v-show="!error"
      ref="host"
      class="score-canvas"
      :aria-label="t('scorePreview')"
    />
  </div>
</template>
