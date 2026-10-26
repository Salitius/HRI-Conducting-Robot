"""Follow a performance recording against a MusicXML score."""

import argparse
import datetime
import shutil
import subprocess
import warnings
from pathlib import Path
from typing import Iterator

# Keep Matchmaker/Partitura setup warnings from cluttering the position display.
warnings.filterwarnings(
    "ignore", message="Be advised that the 'ignore_invisible_objects'"
)
warnings.filterwarnings(
    "ignore", message="Trying to estimate tuning from empty frequency set"
)

from matchmaker import Matchmaker


ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_SCORE_FILE = ROOT_DIR / "C_Major_Scale.musicxml"
DEFAULT_AUDIO_FILE = ROOT_DIR / "Cmaj.mp3"
DEFAULT_METHOD = "arzt"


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
    return parser.parse_args()


def display_positions(positions: Iterator[float]) -> None:
    """Print Matchmaker's estimated beat position as it becomes available."""
    for position in positions:
        timestamp = datetime.datetime.now().strftime("%H:%M:%S.%f")[:-3]
        print(
            f"\r[{timestamp}] Current beat position: {position:.2f}",
            end="",
            flush=True,
        )
    print()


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
        display_positions(matchmaker.run(verbose=False))
    finally:
        if player is not None:
            stop_playback(player)


if __name__ == "__main__":
    main()
