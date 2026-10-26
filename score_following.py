"""Follow a performance recording against a MusicXML score."""

import argparse
import datetime
import shutil
import subprocess
import warnings
from pathlib import Path
from typing import Iterator
import math
import time
import matplotlib.pyplot as plt

# Keep Matchmaker/Partitura setup warnings from cluttering the position display.
warnings.filterwarnings(
    "ignore", message="Be advised that the 'ignore_invisible_objects'"
)
warnings.filterwarnings(
    "ignore", message="Trying to estimate tuning from empty frequency set"
)

from matchmaker import Matchmaker


ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_SCORE_FILE = ROOT_DIR / "new_score.musicxml"
DEFAULT_AUDIO_FILE = ROOT_DIR / "new_audio.mp3"
DEFAULT_METHOD = "outerhmm"


def existing_file(value: str) -> Path:
    """Return a file path, raising an argparse error if it does not exist."""
    path = Path(value).expanduser()
    if not path.is_file():
        raise argparse.ArgumentTypeError(f"file does not exist: {path}")
    return path.resolve()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Follow an audio performance against a score with Matchmaker."
    )
    parser.add_argument(
        "--score",
        type=existing_file,
        default=DEFAULT_SCORE_FILE,
        metavar="PATH",
        help=f"MusicXML score file (default: {DEFAULT_SCORE_FILE.name})",
    )
    parser.add_argument(
        "--audio",
        type=existing_file,
        default=DEFAULT_AUDIO_FILE,
        metavar="PATH",
        help=f"performance audio file (default: {DEFAULT_AUDIO_FILE.name})",
    )
    parser.add_argument(
        "--method",
        default=DEFAULT_METHOD,
        metavar="NAME",
        help=f"score following method (default: {DEFAULT_METHOD})",
    )
    parser.add_argument(
        "--no-playback",
        action="store_true",
        help="do not play the audio through ffplay while following the score",
    )
    parser.add_argument(
    "--target-bpm",
    type=float,
    required=True,
    metavar="BPM",
    help="desired tempo in quarter-note beats per minute",
    )
    return parser.parse_args()


def display_positions(
    positions: Iterator[float],
    target_bpm: float,
) -> None:
    """Print positions and estimate BPM for continuous one-beat advances."""
    tolerance = 2.0
    max_position_step = 1.0

    plt.ion()
    figure, axis = plt.subplots()
    bpm_line, = axis.plot([], [], marker="o", label="Estimated BPM")

    axis.axhline(
        target_bpm,
        color="green",
        linestyle="--",
        label=f"Target: {target_bpm:.1f} BPM",
    )
    axis.axhspan(
        target_bpm - tolerance,
        target_bpm + tolerance,
        color="green",
        alpha=0.12,
        label="Within ±2 BPM",
    )
    axis.set_xlabel("Score beat")
    axis.set_ylabel("BPM")
    axis.set_title("Estimated tempo")
    axis.legend()
    plt.show(block=False)

    beat_numbers: list[int] = []
    bpm_values: list[float] = []

    previous_position: float | None = None
    previous_time: float | None = None
    previous_beat_time: float | None = None
    next_whole_beat: int | None = None

    for position in positions:
        now = time.perf_counter()
        timestamp = datetime.datetime.now().strftime("%H:%M:%S.%f")[:-3]

        print(f"[{timestamp}] Current beat position: {position:.2f}", flush=True)

        if previous_position is None:
            next_whole_beat = math.floor(position) + 1

        elif position > previous_position and next_whole_beat is not None:
            jump_size = position - previous_position

            # Do not invent separate beat times when Matchmaker jumps across
            # a rest, sustained note, or uncertain alignment region.
            if jump_size > max_position_step:
                print(
                    f"    Alignment jump: {previous_position:.2f} "
                    f"→ {position:.2f}; BPM was not calculated.",
                    flush=True,
                )
                previous_beat_time = None
                next_whole_beat = math.floor(position) + 1

            else:
                while next_whole_beat <= math.floor(position):
                    if next_whole_beat > previous_position:
                        progress = (
                            (next_whole_beat - previous_position)
                            / (position - previous_position)
                        )
                        beat_time = previous_time + progress * (now - previous_time)

                        if previous_beat_time is not None:
                            seconds_per_beat = beat_time - previous_beat_time
                            estimated_bpm = 60.0 / seconds_per_beat

                            if estimated_bpm > target_bpm + tolerance:
                                status = " — too fast"
                            elif estimated_bpm < target_bpm - tolerance:
                                status = " — too slow"
                            else:
                                status = ""

                            print(
                                f"    Beat {next_whole_beat}: "
                                f"{estimated_bpm:.1f} BPM{status}",
                                flush=True,
                            )

                            beat_numbers.append(next_whole_beat)
                            bpm_values.append(estimated_bpm)

                            bpm_line.set_data(beat_numbers, bpm_values)
                            axis.relim()
                            axis.autoscale_view()
                            figure.canvas.draw_idle()
                            figure.canvas.flush_events()
                            plt.pause(0.001)

                        previous_beat_time = beat_time

                    next_whole_beat += 1

        previous_position = position
        previous_time = now

    plt.ioff()
    plt.show()        


def start_playback(audio_file: Path) -> subprocess.Popen[bytes]:
    ffplay = shutil.which("ffplay")
    if ffplay is None:
        raise RuntimeError(
            "ffplay was not found on PATH; install FFmpeg or use --no-playback"
        )
    return subprocess.Popen(
        [ffplay, "-nodisp", "-autoexit", "-loglevel", "quiet", str(audio_file)]
    )


def stop_playback(player: subprocess.Popen[bytes]) -> None:
    """Stop ffplay if score following ended before the recording did."""
    if player.poll() is None:
        player.terminate()
        try:
            player.wait(timeout=5)
        except subprocess.TimeoutExpired:
            player.kill()
            player.wait()


def main() -> None:
    args = parse_args()
    print(f"Running Matchmaker with score: {args.score}")
    print(f"Following audio: {args.audio}")
    print(f"Method: {args.method}")
    print("-" * 50)

    player = start_playback(args.audio) if not args.no_playback else None
    try:
        matchmaker = Matchmaker(
            score_file=args.score,
            performance_file=args.audio,
            input_type="audio",
            method=args.method,
            wait=True,
        )
        display_positions( matchmaker.run(verbose=False), target_bpm=args.target_bpm,)
    finally:
        if player is not None:
            stop_playback(player)


if __name__ == "__main__":
    main()
