<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { language, t, type MessageKey } from './i18n'
import { ScoreError } from './music/score-error'
import ConductorRobot from './components/ConductorRobot.vue'
import PracticeFeedback from './components/PracticeFeedback.vue'
import SheetMusicViewer from './components/SheetMusicViewer.vue'
import { nextFollowRatio } from './conductor/follow-tempo'
import { PlaybackEngine, type PlaybackState } from './conductor/playback-engine'
import { listScoreParts, selectScorePart, type ScorePart } from './music/score-parts'
import { readScoreFile } from './music/score-file'
import { parseMusicXML } from './music/musicxml-parser'
import type { MusicalPosition, MusicalTimeline } from './music/types'
import { practiceNotes } from './practice/practice-session'

const xml = ref('')
const parts = ref<ScorePart[]>([])
const selectedPart = ref('')
const instrumentOffset = ref<number | null>(null)
let fullScore = ''
let scoreName = ''
const scoreTitle = ref('')
const titleStatus = ref<'loadingDemo' | 'chooseMusicXml'>('loadingDemo')
const title = computed(() => scoreTitle.value || t(titleStatus.value))
const timeline = ref<MusicalTimeline>()
const playbackState = ref<PlaybackState>('stopped')
const notice = ref<MessageKey>()
const message = computed(() => notice.value ? t(notice.value) : '')
const resetCount = ref(0)
const firstMeasure = ref(0)
const lastMeasure = ref(0)
const loop = ref(false)
const countIn = ref(false)
const speed = ref(100)
const metronome = ref(false)
const follow = ref(false)
const following = ref(false)
const waitingForNote = ref(false)
let matchedNotes = 0
let followRatio = 1
let lastEstimate = 0
const countingIn = ref(false)
const iteration = ref(0)
const position = ref<MusicalPosition>({ elapsedSeconds: 0, measureIndex: 0, measureNumber: '1', beatIndex: 0, beatProgress: 0, bpm: 100, timeSignature: { numerator: 4, denominator: 4 }, quarterPosition: 0 })
let engine: PlaybackEngine | undefined
let frame = 0
let scoreRequest = 0

const playing = computed(() => playbackState.value === 'playing')
const followOnsets = computed(() => timeline.value
  ? practiceNotes(timeline.value)
    .filter(note => note.measure > firstMeasure.value && note.measure <= lastMeasure.value + 1)
    .map(note => note.seconds)
  : [])
const measureCount = computed(() => {
  const count = timeline.value?.measures.length ?? 0
  return t(count === 1 ? 'oneMeasure' : 'measureCount', { count })
})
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
    xml.value = practiceScore; timeline.value = parsed; scoreTitle.value = parsed.title || fallbackName
    engine?.dispose(); engine = new PlaybackEngine(parsed)
    firstMeasure.value = 0
    lastMeasure.value = parsed.measures.length - 1
    configureRange()
    engine.setMetronome(metronome.value)
    notice.value = parsed.initialTempo.isDefault
      ? (parsed.defaultedMeter ? 'defaultTempoAndMeter' : 'defaultTempo')
      : (parsed.defaultedMeter ? 'defaultMeter' : undefined)
  } catch (cause) {
    notice.value = cause instanceof ScoreError ? cause.key : 'loadFailed'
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
    if (request === scoreRequest) notice.value = cause instanceof ScoreError ? cause.key : 'readFailed'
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
      notice.value = undefined
    } catch {
      if (current !== engine) return
      notice.value = 'audioUnavailable'
    }
  }
  tick()
}
function configureRange(): void {
  if (lastMeasure.value < firstMeasure.value) lastMeasure.value = firstMeasure.value
  engine?.setRange(firstMeasure.value, lastMeasure.value, loop.value, countIn.value)
  resetCount.value++
  matchedNotes = 0
  configureFollow()
}

function configureFollow(): void {
  clearFollowTempo()
  engine?.setFollowOnsets(follow.value ? followOnsets.value : [], matchedNotes)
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

function updateMatchedNotes(count: number, pass: number): void {
  if (!engine || pass !== engine.iteration) return
  matchedNotes = count
  if (!follow.value) return
  if (count === 0) engine.setFollowOnsets(followOnsets.value)
  else engine.matchNotes(count)
  tick()
}

function configureTempo(): void {
  clearFollowTempo()
  tick()
}

function reset(): void {
  resetCount.value++
  matchedNotes = 0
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
    waitingForNote.value = engine.waitingForNote
    if (iteration.value !== engine.iteration) matchedNotes = 0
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
    const response = await fetch(`${import.meta.env.BASE_URL}examples/default.musicxml`)
    if (!response.ok) throw new Error()
    const source = await response.text()
    if (request === scoreRequest) loadScore(source, 'Little Robot Waltz')
  } catch {
    if (request !== scoreRequest) return
    titleStatus.value = 'chooseMusicXml'
    notice.value = 'demoFailed'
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
        :aria-label="t('home')"
      >
        <span class="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none"><path d="M7 5v10.5a2.5 2.5 0 1 1-2-2.45V7l12-2v9.5a2.5 2.5 0 1 1-2-2.45V3L7 5Z" /></svg>
        </span>
        <span class="brand-name">conductron</span>
      </a>
      <div class="topbar-tools">
        <select
          v-model="language"
          class="language-select"
          :aria-label="t('language')"
        >
          <option value="en" lang="en">English</option>
          <option value="zh-Hant" lang="zh-Hant">繁體中文</option>
        </select>
        <span class="workspace-mode"><span class="mode-dot" />{{ t('musicPractice') }}</span>
        <label class="upload-button">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5V19h14v-4.5" /></svg>
          <span>{{ t('openScore') }}</span>
          <input
        type="file"
        accept=".xml,.musicxml,.mxl,application/xml,text/xml,application/vnd.recordare.musicxml"
        @change="upload"
          >
        </label>
      </div>
    </header>

    <section class="studio-intro" :aria-label="t('introRegion')">
      <div class="intro-copy">
        <div class="eyebrow"><span class="eyebrow-index">01</span> {{ t('virtualPractice') }}</div>
        <h1>{{ t('heroLead') }}<br><em>{{ t('heroEmphasis') }}</em></h1>
        <p>{{ t('intro') }}</p>
      </div>
      <div class="intro-mark" aria-hidden="true">
        <svg viewBox="0 0 120 64" fill="none"><path d="M2 34h16l8-22 14 43 12-34 10 20h12l7-13 8 10h29" /></svg>
        <span>{{ t('introMark') }}</span>
      </div>
    </section>

    <section class="workspace" :aria-label="t('workspace')">
      <div class="score-column">
        <div class="score-heading">
          <div class="score-title-group">
            <div class="eyebrow"><span class="eyebrow-line" /> {{ t('rehearsing') }}</div>
            <h2>{{ title }}</h2>
          </div>
          <div class="score-meta" :aria-label="t('scoreMeta')">
            <span class="meta-chip"><span class="meta-symbol">♩</span>{{ displayedBpm }} BPM</span>
            <span class="meta-chip">{{ meterLabel }} <span class="meta-label">{{ t('meter') }}</span></span>
          </div>
        </div>
        <label v-if="parts.length > 1" class="score-part">
          {{ t('part') }}
          <select :value="selectedPart" @change="changePart">
            <option v-for="(part, index) in parts" :key="part.id" :value="part.id">{{ part.name || t('unnamedPart', { number: index + 1 }) }}</option>
          </select>
        </label>
        <label v-if="timeline" class="score-part">
          {{ t('instrumentKey') }}
          <select v-model="instrumentOffset">
            <option :value="null">{{ t('originalNotation') }}</option>
            <option :value="0">{{ t('concertPitch') }}</option>
            <option :value="2">{{ t('bFlatInstrument') }}</option>
            <option :value="14">{{ t('bFlatTenorSax') }}</option>
            <option :value="3">{{ t('aInstrument') }}</option>
            <option :value="9">{{ t('eFlatInstrument') }}</option>
            <option :value="21">{{ t('eFlatBaritoneSax') }}</option>
            <option :value="7">{{ t('fInstrument') }}</option>
          </select>
        </label>
        <SheetMusicViewer
          v-if="timeline"
          :xml="xml"
          :instrument-offset="instrumentOffset"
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
            <strong>{{ t('emptyTitle') }}</strong>
            <span>{{ t('emptyHelp') }}</span>
            <label class="empty-upload">{{ t('chooseScore') }}
              <input type="file" accept=".xml,.musicxml,.mxl,application/xml,text/xml,application/vnd.recordare.musicxml" @change="upload">
            </label>
          </div>
        </div>
        <div class="score-footer">
          <span class="measure-count"><span class="tiny-bars" aria-hidden="true"><i /><i /><i /><i /></span>{{ measureCount }}</span>
          <span class="score-time"><span>{{ elapsedLabel }}</span><span class="time-divider">/</span><span>{{ durationLabel }}</span></span>
        </div>
      </div>

      <aside class="conductor-column">
        <div class="conductor-label">
          <span
            class="live-dot"
            :class="{ active: playing }"
          />{{ playing ? t('inSession') : t('ready') }}
        </div>
        <div class="conductor-heading">
          <div><span class="panel-kicker">{{ t('yourConductor') }}</span><h2>{{ t('keepTheBeat') }}</h2></div>
          <span class="session-meter">{{ meterLabel }}</span>
        </div>
        <ConductorRobot
          :position="position"
          :playing="playing"
        />
        <fieldset v-if="timeline" class="practice-options">
          <legend>{{ t('range') }}</legend>
          <label>{{ t('fromMeasure') }}
            <select v-model.number="firstMeasure" @change="configureRange">
              <option v-for="measure in timeline.measures" :key="measure.index" :value="measure.index">
                {{ measure.index + 1 }}
              </option>
            </select>
          </label>
          <label>{{ t('throughMeasure') }}
            <select v-model.number="lastMeasure" @change="configureRange">
              <option v-for="measure in timeline.measures.slice(firstMeasure)" :key="measure.index" :value="measure.index">
                {{ measure.index + 1 }}
              </option>
            </select>
          </label>
          <label><input v-model="countIn" type="checkbox" @change="configureRange"> {{ t('oneBarCountIn') }}</label>
          <label><input v-model="loop" type="checkbox" @change="configureRange"> {{ t('loopRange') }}</label>
          <p v-if="countingIn" class="count-in">{{ t('countIn', { beat: position.beatIndex + 1, beats: position.timeSignature.numerator }) }}</p>
        </fieldset>
        <fieldset v-if="timeline" class="practice-options">
          <legend>{{ t('practiceTempo') }}</legend>
          <label>{{ t('speed') }}
            <select v-model.number="speed" @change="configureTempo">
              <option v-for="percent in [40, 60, 80, 100, 120]" :key="percent" :value="percent">
                {{ percent }}%
              </option>
            </select>
          </label>
          <label><input v-model="metronome" type="checkbox" @change="engine?.setMetronome(metronome)"> {{ t('metronome') }}</label>
          <label>{{ t('conductorTiming') }}
            <select v-model="follow" @change="configureFollow">
              <option :value="false">{{ t('scoreTempo') }}</option>
              <option :value="true">{{ t('followPerformance') }}</option>
            </select>
          </label>
          <p v-if="follow" class="count-in">
            {{ !followOnsets.length ? t('micRange') : waitingForNote ? t('waitingForPerformedNote') : following ? t('followingAt', { bpm: displayedBpm }) : t('followHelp') }}
          </p>
          <p v-if="metronome" class="count-in">{{ t('headphones') }}</p>
        </fieldset>
        <div class="transport">
          <button
            class="transport-reset"
            :aria-label="t('resetMeasure')"
            :title="t('reset')"
            @click="reset"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4.5 11a7.5 7.5 0 1 1 .8 4.5M4.5 11V5.5M4.5 11H10" /></svg>
          </button>
          <button
            class="transport-play"
            :aria-label="playing ? t('pause') : t('startConducting')"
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
          <span class="transport-hint">{{ playing ? t('pauseHint') : playbackState === 'paused' ? t('resumeHint') : t('startHint') }}</span>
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
          @matched-notes="updateMatchedNotes"
          @tempo-estimate="followPerformance"
          @retry-measure="retryMeasure"
        />
        <div class="source-note">
          {{ follow ? t('adaptiveGestures') : t('fixedGestures') }}
        </div>
      </aside>
    </section>
    <footer class="page-footer">
      <span class="footer-brand">CONDUCTRON <span class="footer-separator">/</span> {{ t('practiceMode') }}</span><span>{{ follow ? t('adaptiveTiming') : t('fixedTiming') }}</span>
    </footer>
  </main>
</template>
