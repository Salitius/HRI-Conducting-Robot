<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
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
}>()
const review = shallowRef<MeasureReview[]>([])
let session: PracticeSession | undefined

const notes = computed(() => practiceNotes(props.timeline).filter(
  note => note.measure > props.firstMeasure && note.measure <= props.lastMeasure + 1,
))
const state = ref<'idle' | 'requesting' | 'listening' | 'complete'>('idle')
const error = ref('')
const result = shallowRef<{ index: number; accepted: boolean; detected: number | null; tempoRatio: number | null }>()
let context: AudioContext | undefined
let stream: MediaStream | undefined
let frame = 0
let request = 0

const target = computed(() => notes.value[result.value?.index ?? 0])
const upcoming = computed(() => result.value?.accepted ? notes.value[result.value.index + 1] : undefined)
const cents = computed(() => {
  const detected = result.value?.detected
  return detected == null || !target.value ? null : Math.round((detected - target.value.midi) * 100)
})
const pitch = computed(() => {
  const offset = cents.value
  if (offset === null || result.value?.detected == null) return 'Waiting for a clear note'
  if (Math.abs(offset) >= 50) return `Heard ${noteLabel(result.value.detected)} · Check the note`
  if (Math.abs(offset) <= 20) return 'In tune'
  return `${Math.abs(offset)}¢ ${offset > 0 ? 'sharp' : 'flat'}`
})
const tempo = computed(() => {
  const ratio = result.value?.tempoRatio
  if (ratio == null) return 'Waiting for three notes'
  return tempoLabel(ratio)
})
function tempoLabel(ratio: number | null): string {
  if (ratio === null) return 'No timing sample'
  const percent = Math.round(100 * (ratio - 1))
  return Math.abs(percent) <= 8 ? 'On tempo' : `${Math.abs(percent)}% ${percent > 0 ? 'fast' : 'slow'}`
}
const tip = computed(() => {
  const offset = cents.value
  const ratio = result.value?.tempoRatio
  if (offset !== null && Math.abs(offset) >= 50) return 'Try the target note again to continue.'
  if (offset !== null && Math.abs(offset) > 20) return `Hold a steady note and aim slightly ${offset > 0 ? 'lower' : 'higher'}.`
  if (ratio != null && ratio > 1.08) return 'Leave a little more space between note attacks.'
  if (ratio != null && ratio < 0.92) return 'Practice a short phrase and use the conductor to keep the notes moving.'
  if (state.value === 'complete') return 'Play the phrase again and aim for the same even spacing.'
  return 'Play one note at a time. Give repeated notes a clear new attack.'
})

function saveReview(): void {
  const rows = session?.summarize()
  if (rows?.length) review.value = rows
}

function stop(next: 'idle' | 'complete' = 'idle'): void {
  request++
  cancelAnimationFrame(frame)
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  if (context) void context.close().catch(() => {})
  context = undefined
  state.value = next
  if (next === 'idle') emit('tempoEstimate', null)
}

async function toggle(): Promise<void> {
  if (state.value === 'listening' || state.value === 'requesting') {
    saveReview()
    stop()
    return
  }
  error.value = ''
  result.value = undefined
  review.value = []
  session = undefined
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
    state.value = 'idle'
    error.value = 'Microphone access requires a supported browser on localhost or HTTPS.'
    return
  }

  const current = ++request
  state.value = 'requesting'
  try {
    const audio = new AudioContext()
    context = audio
    await audio.resume()
    if (current !== request) return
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
        error.value = 'The microphone disconnected. Reconnect it and start again.'
      })
    }
    const analyser = audio.createAnalyser()
    analyser.fftSize = 4096
    audio.createMediaStreamSource(input).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const difference = new Float32Array(samples.length / 2)
    session = new PracticeSession(notes.value, props.speed)
    let iteration = props.iteration
    let lastSample = -Infinity
    state.value = 'listening'

    const update = () => {
      if (!session) return
      if (iteration !== props.iteration) {
        saveReview()
        iteration = props.iteration
        session = new PracticeSession(notes.value, props.speed)
        result.value = undefined
      }
      const waiting = props.countingIn || ((props.loop || props.follow) && props.playbackState !== 'playing')
      const now = audio.currentTime
      if (!waiting && !session.complete && now - lastSample >= 0.024) {
        lastSample = now
        analyser.getFloatTimeDomainData(samples)
        const { midi, level } = detectPitch(samples, audio.sampleRate, difference)
        const acceptedIndex = session.accepted ? session.index : -1
        session.sample(now, midi, level)
        if (props.follow && session.accepted && session.index !== acceptedIndex && session.tempoRatio !== null) {
          emit('tempoEstimate', session.tempoRatio)
        }
        result.value = { index: session.index, accepted: session.accepted, detected: session.detected, tempoRatio: session.tempoRatio }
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
    error.value = cause instanceof DOMException && cause.name === 'NotAllowedError'
      ? 'Allow microphone access in your browser and try again.'
      : 'Could not start the microphone. Check that a microphone is connected and available.'
  }
}

watch(() => [props.timeline, props.resetCount, props.speed, props.follow], () => {
  stop()
  session = undefined
  result.value = undefined
  review.value = []
  error.value = ''
})
onBeforeUnmount(() => stop())
</script>

<template>
  <section
    class="practice-panel"
    aria-labelledby="practice-title"
  >
    <h3 id="practice-title">
      Live practice
    </h3>
    <p v-if="!notes.length">
      Use a single melody in the selected part, between B♭1 and A♭6, for microphone feedback.
    </p>
    <template v-else>
      <p>Start at the first note in the selected range. {{ loop || follow ? 'Start the conductor to begin synchronized microphone practice.' : 'Start the conductor for a visual tempo guide.' }}</p>
      <button
        class="practice-button"
        type="button"
        @click="toggle"
      >
        {{ state === 'requesting' ? 'Cancel' : state === 'listening' ? 'Stop microphone' : 'Start microphone' }}
      </button>
      <p
        class="practice-status"
        role="status"
      >
        {{ error || (state === 'requesting' ? 'Waiting for microphone access…' : state === 'listening' ? (loop && result?.accepted && result.index === notes.length - 1 ? 'Phrase complete · Waiting for the next pass' : 'Microphone on') : state === 'complete' ? 'Phrase complete · Microphone off' : 'Microphone off') }}
      </p>
      <template v-if="state === 'listening' || result">
        <dl class="practice-readings">
          <div><dt>Target</dt><dd>{{ noteLabel(target.midi) }} · Measure {{ target.measure }}</dd></div>
          <div v-if="upcoming">
            <dt>Next</dt><dd>{{ noteLabel(upcoming.midi) }} · Measure {{ upcoming.measure }}</dd>
          </div>
          <div><dt>Pitch</dt><dd>{{ pitch }}</dd></div>
          <div><dt>Tempo</dt><dd>{{ tempo }}</dd></div>
        </dl>
        <p>{{ tip }}</p>
      </template>
    </template>
    <section v-if="review.length" aria-label="Practice review">
      <h4>Practice review</h4>
      <ul class="practice-review">
        <li v-for="row in review" :key="row.measure">
          <button class="practice-button" type="button" @click="emit('retryMeasure', row.measure)">
            Retry measure {{ row.measure }}
          </button>
          <span>{{ row.firstTry }}/{{ row.attempted }} on first try · {{ row.matched }} matched · {{ tempoLabel(row.tempoRatio) }}</span>
        </li>
      </ul>
    </section>
  </section>
</template>
