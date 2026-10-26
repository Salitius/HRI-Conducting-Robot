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
python score_following.py
```

The demo defaults to `C_Major_Scale.musicxml` and `Cmaj.mp3`, follows the recording with Matchmaker's `arzt` method, and displays the estimated score position in beats. Override either file by passing its path:

```bash
python score_following.py --score path/to/score.musicxml --audio path/to/performance.mp3
```

To choose another method supported by your Matchmaker installation, pass its name with `--method`. Use `--no-playback` to run score following without launching `ffplay`.

```bash
python score_following.py --method dixon --no-playback
```

Run `python score_following.py --help` to see all command-line options.
