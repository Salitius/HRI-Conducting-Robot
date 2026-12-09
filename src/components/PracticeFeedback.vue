<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { t, type MessageKey } from '../i18n'
import type { PlaybackState } from '../conductor/playback-engine'
import type { MusicalTimeline } from '../music/types'
import { detectPitch } from '../practice/pitch'
import { noteLabel, practiceNotes, PracticeSession, type MeasureReview } from '../practice/practice-session'

const props = defineProps<{
  timeline: MusicalTimeline
  resetCount: number
  firstMeasure: number
  lastMeasure: number
  loop: boolean
  speed: number
  follow: boolean
  iteration: number
  countingIn: boolean
  playbackState: PlaybackState
}>()
const emit = defineEmits<{
  retryMeasure: [measure: number]
  tempoEstimate: [ratio: number | null]
  matchedNotes: [count: number, iteration: number]
}>()
const review = shallowRef<MeasureReview[]>([])
let session: PracticeSession | undefined

const notes = computed(() => practiceNotes(props.timeline).filter(
  note => note.measure > props.firstMeasure && note.measure <= props.lastMeasure + 1,
))
const source = ref<'microphone' | 'file'>('microphone')
const fileMode = computed(() => source.value === 'file')
const audioFile = shallowRef<File>()
const state = ref<'idle' | 'requesting' | 'listening' | 'complete' | 'ended'>('idle')
const busy = computed(() => state.value === 'requesting' || state.value === 'listening')
const status = computed<MessageKey>(() => {
  if (error.value) return error.value
  if (state.value === 'requesting') return fileMode.value ? 'fileLoading' : 'micWaiting'
  if (state.value === 'complete') return fileMode.value ? 'filePhraseComplete' : 'phraseComplete'
  if (state.value === 'ended') return 'fileEnded'
  if (state.value === 'idle') return fileMode.value ? 'fileReady' : 'micOff'
  if (props.loop && result.value?.accepted && result.value.index === notes.value.length - 1) return 'loopComplete'
  if (!fileMode.value) return 'micOn'
  return waitingForConductor() ? 'fileWaiting' : 'filePlaying'
})
const error = ref<MessageKey>()
const result = shallowRef<{
  index: number
  accepted: boolean
  detected: number | null
  tempoRatio: number | null
  octaveOffset?: number
  cents: number | null
}>()
let context: AudioContext | undefined
let stream: MediaStream | undefined
let filePlayer: AudioBufferSourceNode | undefined
let frame = 0
let request = 0

const target = computed(() => notes.value[result.value?.index ?? 0])
const upcoming = computed(() => result.value?.accepted ? notes.value[result.value.index + 1] : undefined)
const cents = computed(() => result.value?.cents ?? null)
const octaveOffset = computed(() => result.value?.octaveOffset ?? 0)
const pitch = computed(() => {
  const offset = cents.value
  if (offset === null || result.value?.detected == null) return t('pitchWaiting')
  if (Math.abs(offset) >= 50) return t('wrongPitch', { note: noteLabel(result.value.detected) })
  if (Math.abs(offset) <= 20) return t('inTune')
  return t(offset > 0 ? 'sharp' : 'flat', { cents: Math.round(Math.abs(offset)) })
})
const tempo = computed(() => {
  const ratio = result.value?.tempoRatio
  if (ratio == null) return t('waitingNotes')
  return tempoLabel(ratio)
})
function tempoLabel(ratio: number | null): string {
  if (ratio === null) return t('noTiming')
  const percent = Math.round(100 * (ratio - 1))
  return Math.abs(percent) <= 8 ? t('onTempo') : t(percent > 0 ? 'fast' : 'slow', { percent: Math.abs(percent) })
}
const tip = computed(() => {
  const offset = cents.value
  const ratio = result.value?.tempoRatio
  if (offset !== null && Math.abs(offset) >= 50) return t('retryNote')
  if (offset !== null && Math.abs(offset) > 20) return t(offset > 0 ? 'lowerTip' : 'higherTip')
  if (ratio != null && ratio > 1.08) return t('spaceTip')
  if (ratio != null && ratio < 0.92) return t('shortPhraseTip')
  if (state.value === 'complete') return t('repeatPhraseTip')
  return t('singleNoteTip')
})

function saveReview(): void {
  const rows = session?.summarize()
  if (rows?.length) review.value = rows
}

function stopFile(): void {
  if (!filePlayer) return
  filePlayer.onended = null
  filePlayer.stop()
  filePlayer.disconnect()
  filePlayer = undefined
}

function waitingForConductor(): boolean {
  return props.countingIn || ((props.loop || props.follow) && props.playbackState !== 'playing')
}

function stop(next: 'idle' | 'complete' | 'ended' = 'idle'): void {
  request++
  cancelAnimationFrame(frame)
  stopFile()
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  if (context) void context.close().catch(() => {})
  context = undefined
  state.value = next
  if (next !== 'complete') emit('tempoEstimate', null)
}

function chooseFile(event: Event): void {
  const input = event.target as HTMLInputElement
  audioFile.value = input.files?.[0]
  input.value = ''
}

async function toggle(): Promise<void> {
  if (busy.value) {
    saveReview()
    stop()
    return
  }
  error.value = undefined
  result.value = undefined
  review.value = []
  session = undefined
  const file = fileMode.value ? audioFile.value : undefined
  if (fileMode.value && !file) return
  if (!window.AudioContext || (!file && !navigator.mediaDevices?.getUserMedia)) {
    state.value = 'idle'
    error.value = file ? 'audioUnavailable' : 'micUnavailable'
    return
  }

  const current = ++request
  state.value = 'requesting'
  try {
    const audio = new AudioContext()
    context = audio
    await audio.resume()
    if (current !== request) return
    const analyser = audio.createAnalyser()
    analyser.fftSize = 4096
    const recording = file ? await audio.decodeAudioData(await file.arrayBuffer()) : undefined
    if (current !== request) return
    if (recording) {
      analyser.connect(audio.destination)
    } else {
      const input = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      if (current !== request) {
        input.getTracks().forEach(track => track.stop())
        return
      }
      stream = input
      for (const track of input.getAudioTracks()) {
        track.addEventListener('ended', () => {
          if (current !== request) return
          stop()
          error.value = 'micDisconnected'
        })
      }
      audio.createMediaStreamSource(input).connect(analyser)
    }
    const samples = new Float32Array(analyser.fftSize)
    const difference = new Float32Array(samples.length / 2)
    session = new PracticeSession(notes.value, props.speed)
    let iteration = props.iteration
    let lastSample = -Infinity
    let fileOffset = 0
    let fileStartedAt = 0
    state.value = 'listening'
    emit('matchedNotes', 0, iteration)

    const update = () => {
      if (!session) return
      if (iteration !== props.iteration) {
        saveReview()
        stopFile()
        fileOffset = 0
        lastSample = -Infinity
        iteration = props.iteration
        session = new PracticeSession(notes.value, props.speed, session.octaveOffset)
        result.value = undefined
      }
      const waiting = waitingForConductor()
      const audioTime = audio.currentTime
      if (recording) {
        if (filePlayer && (waiting || session.complete)) {
          fileOffset += audioTime - fileStartedAt
          stopFile()
        }
        if (!filePlayer && !waiting && !session.complete) {
          if (fileOffset >= recording.duration) {
            saveReview()
            stop('ended')
            return
          }
          const player = audio.createBufferSource()
          player.buffer = recording
          player.connect(analyser)
          player.onended = () => {
            saveReview()
            stop('ended')
          }
          player.start(audioTime, fileOffset)
          filePlayer = player
          fileStartedAt = audioTime
        }
      }
      const now = recording ? fileOffset + audioTime - fileStartedAt : audioTime
      if (!waiting && !session.complete && now - lastSample >= 0.024) {
        lastSample = now
        analyser.getFloatTimeDomainData(samples)
        const { midi, level } = detectPitch(samples, audio.sampleRate, difference)
        const acceptedIndex = session.accepted ? session.index : -1
        session.sample(now, midi, level)
        if (session.accepted && session.index !== acceptedIndex) {
          if (props.follow && session.tempoRatio !== null) emit('tempoEstimate', session.tempoRatio)
          emit('matchedNotes', session.index + 1, iteration)
        }
        result.value = {
          index: session.index,
          accepted: session.accepted,
          detected: session.detected,
          tempoRatio: session.tempoRatio,
          octaveOffset: session.octaveOffset,
          cents: session.detected === null ? null : session.pitchError(session.detected) * 100,
        }
        if (session.complete) {
          saveReview()
          if (!props.loop) {
            stop('complete')
            return
          }
        }
      }
      frame = requestAnimationFrame(update)
    }
    update()
  } catch (cause) {
    if (current !== request) return
    stop()
    error.value = file ? 'fileFailed' : cause instanceof DOMException && cause.name === 'NotAllowedError'
      ? 'micDenied'
      : 'micFailed'
  }
}

watch([() => props.timeline, () => props.resetCount, () => props.speed, source, audioFile], () => {
  stop()
  session = undefined
  result.value = undefined
  review.value = []
  error.value = undefined
  emit('matchedNotes', 0, props.iteration)
})
onBeforeUnmount(() => stop())
</script>

<template>
  <section
    class="practice-panel"
    aria-labelledby="practice-title"
  >
    <h3 id="practice-title">
      {{ t('livePractice') }}
    </h3>
    <p v-if="!notes.length">
      {{ t('micRange') }}
    </p>
    <template v-else>
      <div class="practice-source">
        <label>{{ t('audioSource') }}
          <select v-model="source" :disabled="busy">
            <option value="microphone">{{ t('microphone') }}</option>
            <option value="file">{{ t('audioFileTest') }}</option>
          </select>
        </label>
        <label v-if="fileMode">{{ t('chooseAudioFile') }}
          <input type="file" accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac" :disabled="busy" @change="chooseFile">
        </label>
        <p v-if="fileMode && audioFile" class="practice-filename">{{ audioFile.name }}</p>
      </div>
      <p v-if="fileMode">{{ t(loop || follow ? 'fileSyncHelp' : 'fileHelp') }}</p>
      <p v-else>{{ t('startFirstNote') }} {{ loop || follow ? t('syncHelp') : t('visualHelp') }}</p>
      <button
        class="practice-button"
        type="button"
        :disabled="fileMode && !audioFile"
        @click="toggle"
      >
        {{ state === 'requesting' ? t('cancel') : state === 'listening' ? t(fileMode ? 'stopFile' : 'stopMic') : t(fileMode ? 'startFile' : 'startMic') }}
      </button>
      <p
        class="practice-status"
        role="status"
      >
        {{ t(status) }}
      </p>
      <template v-if="state === 'listening' || result">
        <dl class="practice-readings">
          <div><dt>{{ t('target') }}</dt><dd>{{ t('noteMeasure', { note: noteLabel(target.midi + octaveOffset), measure: target.measure }) }}</dd></div>
          <div v-if="upcoming">
            <dt>{{ t('nextNote') }}</dt><dd>{{ t('noteMeasure', { note: noteLabel(upcoming.midi + octaveOffset), measure: upcoming.measure }) }}</dd>
          </div>
          <div><dt>{{ t('pitch') }}</dt><dd>{{ pitch }}</dd></div>
          <div><dt>{{ t('tempo') }}</dt><dd>{{ tempo }}</dd></div>
        </dl>
        <p>{{ tip }}</p>
      </template>
    </template>
    <section v-if="review.length" :aria-label="t('review')">
      <h4>{{ t('review') }}</h4>
      <ul class="practice-review">
        <li v-for="row in review" :key="row.measure">
          <button class="practice-button" type="button" @click="emit('retryMeasure', row.measure)">
            {{ t('retryMeasure', { measure: row.measure }) }}
          </button>
          <span>{{ t('reviewRow', { first: row.firstTry, attempted: row.attempted, matched: row.matched, tempo: tempoLabel(row.tempoRatio) }) }}</span>
        </li>
      </ul>
    </section>
  </section>
</template>
