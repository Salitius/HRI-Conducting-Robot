"""Follow live audio against a MusicXML score."""

import argparse
import datetime
import warnings
from pathlib import Path
from typing import Iterator

warnings.filterwarnings(
    "ignore", message="Be advised that the 'ignore_invisible_objects'"
)
warnings.filterwarnings(
    "ignore", message="Trying to estimate tuning from empty frequency set"
)

from matchmaker import Matchmaker


ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_SCORE_FILE = ROOT_DIR / "C_Major_Scale.musicxml"
DEFAULT_METHOD = "arzt"


def existing_file(value: str) -> Path:
    """Return a file path, raising an argparse error if it does not exist."""
    path = Path(value).expanduser()
    if not path.is_file():
        raise argparse.ArgumentTypeError(f"file does not exist: {path}")
    return path.resolve()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Follow live audio against a MusicXML score."
    )
    parser.add_argument(
        "--score",
        type=existing_file,
        default=DEFAULT_SCORE_FILE,
        metavar="PATH",
        help=f"MusicXML score file (default: {DEFAULT_SCORE_FILE.name})",
    )
    parser.add_argument(
        "--device",
        metavar="NAME_OR_INDEX",
        help=(
            "audio input device to listen to; use the device name or index. "
            "If omitted, Matchmaker uses the default input device."
        ),
    )
    parser.add_argument(
        "--method",
        default=DEFAULT_METHOD,
        metavar="NAME",
        help=f"score following method (default: {DEFAULT_METHOD})",
    )
    return parser.parse_args()


def display_positions(positions: Iterator[float]) -> None:
    """Print every estimated score position on a new line."""
    for position in positions:
        timestamp = datetime.datetime.now().strftime("%H:%M:%S.%f")[:-3]
        print(f"[{timestamp}] Current beat position: {position:.2f}", flush=True)


def main() -> None:
    args = parse_args()

    print(f"Running Matchmaker with score: {args.score}")
    print(f"Listening to device: {args.device or 'system default input'}")
    print(f"Method: {args.method}")
    print("Press Ctrl+C to stop.")
    print("-" * 50)

    matchmaker = Matchmaker(
        score_file=args.score,
        performance_file=None,  # None activates live device input.
        input_type="audio",
        method=args.method,
        device_name_or_index=args.device,
    )
    display_positions(matchmaker.run(verbose=False))


if __name__ == "__main__":
    main()