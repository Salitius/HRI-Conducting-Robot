<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import ConductorRobot from './components/ConductorRobot.vue'
import PracticeFeedback from './components/PracticeFeedback.vue'
import SheetMusicViewer from './components/SheetMusicViewer.vue'
import { nextFollowRatio } from './conductor/follow-tempo'
import { PlaybackEngine, type PlaybackState } from './conductor/playback-engine'
import { listScoreParts, selectScorePart, type ScorePart } from './music/score-parts'
import { readScoreFile } from './music/score-file'
import { parseMusicXML } from './music/musicxml-parser'
import type { MusicalPosition, MusicalTimeline } from './music/types'

const xml = ref('')
const parts = ref<ScorePart[]>([])
const selectedPart = ref('')
let fullScore = ''
let scoreName = ''
const title = ref('Loading demo…')
const timeline = ref<MusicalTimeline>()
const playbackState = ref<PlaybackState>('stopped')
const message = ref('')
const resetCount = ref(0)
const firstMeasure = ref(0)
const lastMeasure = ref(0)
const loop = ref(false)
const countIn = ref(false)
const speed = ref(100)
const metronome = ref(false)
const follow = ref(false)
const following = ref(false)
let followRatio = 1
let lastEstimate = 0
const countingIn = ref(false)
const iteration = ref(0)
const position = ref<MusicalPosition>({ elapsedSeconds: 0, measureIndex: 0, measureNumber: '1', beatIndex: 0, beatProgress: 0, bpm: 100, timeSignature: { numerator: 4, denominator: 4 }, quarterPosition: 0 })
let engine: PlaybackEngine | undefined
let frame = 0
let scoreRequest = 0

const playing = computed(() => playbackState.value === 'playing')
const meterLabel = computed(() => `${position.value.timeSignature.numerator}/${position.value.timeSignature.denominator}`)
const displayedBpm = computed(() => Math.round(position.value.bpm))
const elapsedLabel = computed(() => formatTime(position.value.elapsedSeconds))
const durationLabel = computed(() => formatTime(timeline.value?.durationSeconds ?? 0))
function formatTime(seconds: number): string { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` }

function loadScore(source: string, fallbackName: string, partId?: string): void {
  try {
    const available = listScoreParts(source)
    const part = partId ?? available[0]?.id
    const practiceScore = part && available.length > 1 ? selectScorePart(source, part) : source
    const parsed = parseMusicXML(practiceScore)
    fullScore = source
    scoreName = fallbackName
    parts.value = available
    selectedPart.value = part ?? ''
    xml.value = practiceScore; timeline.value = parsed; title.value = parsed.title || fallbackName
    engine?.dispose(); engine = new PlaybackEngine(parsed)
    firstMeasure.value = 0
    lastMeasure.value = parsed.measures.length - 1
    configureRange()
    engine.setMetronome(metronome.value)
    const defaults = [parsed.initialTempo.isDefault ? 'tempo · 100 BPM' : '', parsed.defaultedMeter ? 'meter · 4/4' : ''].filter(Boolean)
    message.value = defaults.length ? `Using default ${defaults.join(' and ')}` : ''
  } catch (cause) {
    message.value = cause instanceof Error ? cause.message : 'Could not load this MusicXML file.'
  }
}

function changePart(event: Event): void {
  const select = event.target as HTMLSelectElement
  loadScore(fullScore, scoreName, select.value)
  select.value = selectedPart.value
}

async function upload(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  input.value = ''
  const request = ++scoreRequest
  try {
    const source = await readScoreFile(file)
    if (request === scoreRequest) loadScore(source, file.name)
  } catch (cause) {
    if (request === scoreRequest) message.value = cause instanceof Error ? cause.message : 'Could not read this file.'
  }
}

async function togglePlayback(): Promise<void> {
  if (!engine) return
  const current = engine
  if (playing.value) current.pause()
  else {
    try {
      await current.play()
      if (current !== engine) return
      message.value = ''
    } catch {
      if (current !== engine) return
      message.value = 'Audio playback is unavailable. Try a current desktop browser.'
    }
  }
  tick()
}
function configureRange(): void {
  if (lastMeasure.value < firstMeasure.value) lastMeasure.value = firstMeasure.value
  engine?.setRange(firstMeasure.value, lastMeasure.value, loop.value, countIn.value)
  resetCount.value++
  clearFollowTempo()
  tick()
}

function retryMeasure(measure: number): void {
  firstMeasure.value = measure - 1
  lastMeasure.value = measure - 1
  configureRange()
}

function applyRate(): void {
  engine?.setRate(speed.value / 100 * followRatio)
}

function clearFollowTempo(): void {
  followRatio = 1
  following.value = false
  applyRate()
}

function followPerformance(measured: number | null): void {
  if (measured === null) {
    clearFollowTempo()
    return
  }
  if (!follow.value || !playing.value || countingIn.value) return
  followRatio = nextFollowRatio(followRatio, measured)
  lastEstimate = performance.now()
  following.value = true
  applyRate()
}

function configureTempo(): void {
  clearFollowTempo()
  tick()
}

function reset(): void {
  resetCount.value++
  engine?.reset()
  clearFollowTempo()
  tick()
}

function tick(): void {
  cancelAnimationFrame(frame)
  const update = () => {
    if (!engine) return
    position.value = engine.position(); playbackState.value = engine.state
    countingIn.value = engine.countingIn
    if (iteration.value !== engine.iteration
      || (following.value && (engine.state !== 'playing' || performance.now() - lastEstimate > 6000))) {
      clearFollowTempo()
    }
    iteration.value = engine.iteration
    if (engine.state === 'playing') frame = requestAnimationFrame(update)
  }
  update()
}

onMounted(async () => {
  const request = ++scoreRequest
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}examples/waltz.musicxml`)
    if (!response.ok) throw new Error()
    const source = await response.text()
    if (request === scoreRequest) loadScore(source, 'Little Robot Waltz')
  } catch {
    if (request !== scoreRequest) return
    title.value = 'Choose a MusicXML score'
    message.value = 'The bundled demo could not be loaded.'
  }
})
onBeforeUnmount(() => { scoreRequest++; cancelAnimationFrame(frame); engine?.dispose() })
</script>

<template>
  <main class="app-shell">
    <header class="topbar">
      <a
        class="brand"
        href="/"
        aria-label="Conductron home"
      >
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M7 5v10.5a2.5 2.5 0 1 1-2-2.45V7l12-2v9.5a2.5 2.5 0 1 1-2-2.45V3L7 5Z" /></svg>
        </span>
        <span class="brand-name">conductron</span>
      </a>
      <div class="topbar-tools">
        <span class="workspace-mode"><span class="mode-dot" />Music practice</span>
        <label class="upload-button">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5V19h14v-4.5" /></svg>
          <span>Open score</span>
          <input
        type="file"
        accept=".xml,.musicxml,.mxl,application/xml,text/xml,application/vnd.recordare.musicxml"
        @change="upload"
          >
        </label>
      </div>
    </header>

    <section class="studio-intro" aria-label="Practice studio introduction">
      <div class="intro-copy">
        <div class="eyebrow"><span class="eyebrow-index">01</span> VIRTUAL CONDUCTOR PRACTICE</div>
        <h1>Conduct along with<br><em>your score.</em></h1>
        <p>A beat-by-beat guide for every measure.</p>
      </div>
      <div class="intro-mark" aria-hidden="true">
        <svg viewBox="0 0 120 64" fill="none"><path d="M2 34h16l8-22 14 43 12-34 10 20h12l7-13 8 10h29" /></svg>
        <span>SCORE · TEMPO · GESTURE</span>
      </div>
    </section>

    <section class="workspace" aria-label="Conducting workspace">
      <div class="score-column">
        <div class="score-heading">
          <div class="score-title-group">
            <div class="eyebrow"><span class="eyebrow-line" /> NOW REHEARSING</div>
            <h2>{{ title }}</h2>
          </div>
          <div class="score-meta" aria-label="Score tempo and meter">
            <span class="meta-chip"><span class="meta-symbol">♩</span>{{ displayedBpm }} BPM</span>
            <span class="meta-chip">{{ meterLabel }} <span class="meta-label">METER</span></span>
          </div>
        </div>
        <label v-if="parts.length > 1" class="score-part">
          Practice part
          <select :value="selectedPart" @change="changePart">
            <option v-for="part in parts" :key="part.id" :value="part.id">{{ part.name }}</option>
          </select>
        </label>
        <SheetMusicViewer
          v-if="timeline"
          :xml="xml"
          :position="position"
          :playing="playing"
        />
        <div
          v-else
          class="empty-score"
        >
          <div class="empty-score-content">
            <span class="empty-score-icon" aria-hidden="true">
              <svg viewBox="0 0 32 32" fill="none"><path d="M8 5h11l6 6v16H8V5Z" /><path d="M19 5v7h6M12 17h9M12 21h9" /></svg>
            </span>
            <strong>Your score will appear here</strong>
            <span>Open a MusicXML file to start a rehearsal.</span>
            <label class="empty-upload">Choose a score
              <input type="file" accept=".xml,.musicxml,.mxl,application/xml,text/xml,application/vnd.recordare.musicxml" @change="upload">
            </label>
          </div>
        </div>
        <div class="score-footer">
          <span class="measure-count"><span class="tiny-bars" aria-hidden="true"><i /><i /><i /><i /></span>{{ timeline?.measures.length ?? 0 }} measures</span>
          <span class="score-time"><span>{{ elapsedLabel }}</span><span class="time-divider">/</span><span>{{ durationLabel }}</span></span>
        </div>
      </div>

      <aside class="conductor-column">
        <div class="conductor-label">
          <span
            class="live-dot"
            :class="{ active: playing }"
          />{{ playing ? 'IN SESSION' : 'READY WHEN YOU ARE' }}
        </div>
        <div class="conductor-heading">
          <div><span class="panel-kicker">YOUR CONDUCTOR</span><h2>Keep the beat</h2></div>
          <span class="session-meter">{{ meterLabel }}</span>
        </div>
        <ConductorRobot
          :position="position"
          :playing="playing"
        />
        <fieldset v-if="timeline" class="practice-options">
          <legend>Practice range</legend>
          <label>From measure
            <select v-model.number="firstMeasure" @change="configureRange">
              <option v-for="measure in timeline.measures" :key="measure.index" :value="measure.index">
                {{ measure.index + 1 }}
              </option>
            </select>
          </label>
          <label>Through measure
            <select v-model.number="lastMeasure" @change="configureRange">
              <option v-for="measure in timeline.measures.slice(firstMeasure)" :key="measure.index" :value="measure.index">
                {{ measure.index + 1 }}
              </option>
            </select>
          </label>
          <label><input v-model="countIn" type="checkbox" @change="configureRange"> One-bar count-in</label>
          <label><input v-model="loop" type="checkbox" @change="configureRange"> Loop range</label>
          <p v-if="countingIn" class="count-in">Count-in · {{ position.beatIndex + 1 }}/{{ position.timeSignature.numerator }}</p>
        </fieldset>
        <fieldset v-if="timeline" class="practice-options">
          <legend>Practice tempo</legend>
          <label>Speed
            <select v-model.number="speed" @change="configureTempo">
              <option v-for="percent in [40, 60, 80, 100, 120]" :key="percent" :value="percent">
                {{ percent }}%
              </option>
            </select>
          </label>
          <label><input v-model="metronome" type="checkbox" @change="engine?.setMetronome(metronome)"> Audible metronome</label>
          <label>Conductor timing
            <select v-model="follow" @change="configureTempo">
              <option :value="false">Score tempo</option>
              <option :value="true">Follow performance</option>
            </select>
          </label>
          <p v-if="follow" class="count-in">
            {{ following ? `Following at ${displayedBpm} BPM` : 'Start the microphone and conductor, then play at least three notes.' }}
          </p>
          <p v-if="metronome" class="count-in">Use headphones when practicing with the microphone.</p>
        </fieldset>
        <div class="transport">
          <button
            class="transport-reset"
            aria-label="Reset to start measure"
            title="Reset"
            @click="reset"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4.5 11a7.5 7.5 0 1 1 .8 4.5M4.5 11V5.5M4.5 11H10" /></svg>
          </button>
          <button
            class="transport-play"
            :aria-label="playing ? 'Pause' : 'Start conducting'"
            @click="togglePlayback"
          >
            <span
              v-if="playing"
              class="pause-icon"
            ><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M9 6v12M15 6v12" /></svg></span><span
            v-else
            class="play-icon"
          ><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="m9 5 10 7-10 7V5Z" /></svg></span>
          </button>
          <span class="transport-hint">{{ playing ? 'PAUSE' : playbackState === 'paused' ? 'RESUME' : 'START' }}</span>
        </div>
        <p
          v-if="message"
          class="notice"
          role="status"
        >
          {{ message }}
        </p>
        <PracticeFeedback
          v-if="timeline"
          :timeline="timeline"
          :reset-count="resetCount"
          :first-measure="firstMeasure"
          :last-measure="lastMeasure"
          :loop="loop"
          :iteration="iteration"
          :counting-in="countingIn"
          :playback-state="playbackState"
          :speed="speed / 100"
          :follow="follow"
          @tempo-estimate="followPerformance"
          @retry-measure="retryMeasure"
        />
        <div class="source-note">
          {{ follow ? 'Gestures adapt to your recent playing tempo' : 'Gestures follow the selected practice tempo' }}
        </div>
      </aside>
    </section>
    <footer class="page-footer">
      <span class="footer-brand">CONDUCTRON <span class="footer-separator">/</span> PRACTICE MODE</span><span>{{ follow ? 'Performance-led timing' : 'Score-led timing' }}</span>
    </footer>
  </main>
</template>
