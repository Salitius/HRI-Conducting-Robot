# Conductron

Conductron is a client-side virtual robot conductor. It reads intended tempo and meter from a MusicXML score, conducts at the score tempo or adapts to the performer, and displays the notation alongside a 3D conductor.

## Implemented

- Load `.musicxml`, `.xml`, and `.mxl` files in the browser, or try the bundled Little Robot Waltz.
- Choose a part in a multi-part score and parse its measures, meter, metronome tempo, and note onsets/durations into a shared timeline.
- Render the uploaded score with OpenSheetMusicDisplay.
- Animate a programmatic Three.js robot with 2/4, 3/4, and 4/4 patterns.
- Practice a selected measure range with looping, an optional one-bar count-in, adjustable speed, and an accented metronome. The robot and notation cursor use the same score timeline.
- Listen to a melody through the microphone and compare its pitch and recent playing speed with the score. Feedback and audio processing stay in the browser.
- Static Vite production build; no backend or external service is required.

## Development

Requires Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. Use the header language selector to switch between English and Traditional Chinese. The browser remembers your choice. Use **Open score** to load a `.xml`, `.musicxml`, or `.mxl` file. Playback starts only after a user gesture because browsers gate AudioContext access. The bundled demo loads automatically when served through Vite.

## Microphone practice

Select **Start microphone** in **Live practice**, grant permission, and play the selected part from the selected start measure, one note at a time. The panel shows the current target and compares the detected pitch against it. After three matched notes it compares recent note spacing with the score and offers a practice tip. The practice review shows first-try pitch matches and recent timing by measure, and lets you select a measure to retry. In loop mode, the microphone starts a new comparison at each pass. Otherwise it turns off after the final matched note. Use headphones with the audible metronome to keep clicks out of the microphone.

To try adaptive conducting, choose **Follow performance** under **Practice tempo**, start the microphone and conductor, and play the selected part. After three matched notes the conductor starts adjusting gradually from the selected speed. It returns to that speed when a new loop begins or if estimates stop arriving. **Score tempo** keeps the selected speed fixed.

## Commands

```sh
npm run typecheck
npm test
npm run build
npm run lint
```

## Technology

Vue 3, TypeScript, Vite, Three.js, OpenSheetMusicDisplay, Vitest, and the browser Web Audio API.

## Limitations

- The parser currently targets individual parts in partwise scores and supports basic divisions, notes/rests, meter changes, and metronome tempo changes. Repeats, endings, polymeter, pickup measure interpretation, and expressive markings are not interpreted.
- Score cursor movement follows the shared measure/beat timeline, but complex voices/chords may not map one-to-one to cursor entries.
- Meters other than 2/4, 3/4, and 4/4 use the 4-beat gesture as a fallback.
- Live practice requires localhost or HTTPS and a quiet input with a single melody. The supported sounding range is B♭1–A♭6. Use a straight-through selected part without chords, ties, or repeat instructions. Rearticulate repeated pitches clearly. The tempo reading reflects the timing between matched notes and can include time spent correcting a note.
- WebGL and Web Audio API support are required for the full experience. A clear fallback is shown if WebGL setup fails.
- The current production JavaScript is about 474 KB gzipped because the score renderer and 3D engine are included; code splitting is a useful follow-up.

See [PLAN.md](./PLAN.md) for architecture, milestones, risks, and implementation progress.
