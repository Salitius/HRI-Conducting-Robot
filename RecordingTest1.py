import argparse
import datetime
import warnings
from pathlib import Path
import subprocess

# Matchmaker/Partitura emit informational warnings during score and audio
# feature setup. Keep the position display readable while experimenting.
warnings.filterwarnings("ignore", message="Be advised that the 'ignore_invisible_objects'")
warnings.filterwarnings("ignore", message="Trying to estimate tuning from empty frequency set")

from matchmaker import Matchmaker




ROOT_DIR = Path(__file__).parent
SCORE_FILE = ROOT_DIR / "C_Major_Scale.musicxml"
PERFORMANCE_AUDIO_FILE = ROOT_DIR / "Cmaj.mp3"

def main():
    # Parse command line arguments
    parser = argparse.ArgumentParser(
        description="Run Matchmaker and evaluate the results (only in simulation mode)"
    )
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--audio", action="store_true", help="Use audio input mode")
    # group.add_argument("--midi", action="store_true", help="Use MIDI input mode")
    parser.add_argument(
        "--method",
        type=str,
        default=None,
        help="Score following method (e.g., arzt, dixon, outerhmm, audio_outerhmm)",
    )
    args = parser.parse_args()

    input_mode = "audio"
    performance_file = PERFORMANCE_AUDIO_FILE

    print(f"Running matchmaker with the score file ({SCORE_FILE})...")
    print("-" * 50)

    if args.method is not None:
        method = args.method
    else:
        method = "pthmm" if input_mode == "midi" else "arzt"

    audio_player = subprocess.Popen(
        [
            "ffplay",
            "-nodisp",
            "-autoexit",
            "-loglevel",
            "quiet",
            str(PERFORMANCE_AUDIO_FILE),
        ]
    )

    try:
        mm = Matchmaker(
            score_file=SCORE_FILE,
            performance_file=performance_file,
            input_type=input_mode,
            method=method,
            wait=True,
        )

        # Run score following at the recording's playback speed.
        # Disable Matchmaker's progress bar so it does not overwrite the
        # position display in the terminal.
        for current_position in mm.run(verbose=False):
            timestamp = datetime.datetime.now().strftime("%H:%M:%S.%f")[:-3]
            print(
                f"\r[{timestamp}] Current beat position: {current_position:.2f}",
                end="",
                flush=True,
            )
        print()
    finally:
        audio_player.wait()


if __name__ == "__main__":
    main()
