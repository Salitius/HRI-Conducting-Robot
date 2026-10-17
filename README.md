# HRI Conducting Robot

## Requirements

- Python 3.10–3.13
- FFmpeg with `ffplay` available on your system `PATH` (the script uses it to play the MP3)
- The Python dependency listed in `requirements.txt`

Matchmaker's audio simulation mode also requires Fluidsynth. Install it using your operating system's package manager; for Conda, use:

```bash
conda install -c conda-forge fluidsynth
```

## Setup

Create and activate a virtual environment, then install the Python dependency:

```bash
python -m venv .venv
```

On Windows:

```powershell
.venv\Scripts\Activate.ps1
```

On macOS or Linux:

```bash
source .venv/bin/activate
```

Then, on any platform:

```bash
python -m pip install -r requirements.txt
```

Install FFmpeg separately and confirm that `ffplay` can be run from a terminal.

## Run

From the project directory:

```bash
python RecordingTest1.py
```

The demo uses `C_Major_Scale.musicxml`, follows `Cmaj.mp3` with Matchmaker's `arzt` method, and displays the estimated score position in beats. To choose another method supported by your Matchmaker installation, pass its name:

```bash
python RecordingTest1.py --method dixon
```

Run `python RecordingTest1.py --help` to see the command-line options.
