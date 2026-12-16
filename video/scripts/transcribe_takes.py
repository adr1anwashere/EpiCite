"""Fast, word-timestamp transcription of all 3 cleaned takes via faster-whisper (int8, greedy)."""

from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path

import numpy as np
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
CLEAN_DIR = ROOT / "demo_assets" / "audio" / "clean_takes"
OUT_PATH = ROOT / "demo_assets" / "audio" / "transcripts.json"

TAKES = [
    ("take1", "Demo video/Videos/2026-12-16 20-43-46.mov", CLEAN_DIR / "take1.wav"),
    ("take2", "Demo video/Videos/2026-12-16 20-48-58.mov", CLEAN_DIR / "take2.wav"),
    ("take3", "Demo video/Videos/2026-12-16 20-54-12.mov", CLEAN_DIR / "take3.wav"),
]


def load_pcm_16k(wav_path: Path) -> np.ndarray:
    proc = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(wav_path),
            "-ac",
            "1",
            "-ar",
            "16000",
            "-f",
            "f32le",
            "-",
        ],
        capture_output=True,
        check=True,
    )
    return np.frombuffer(proc.stdout, dtype=np.float32)


def main() -> None:
    print("Loading cached faster-whisper small.en (int8, beam=1) ...", flush=True)
    model = WhisperModel("small.en", device="cpu", compute_type="int8", cpu_threads=4)

    results = {}
    for take_id, raw_rel, wav_path in TAKES:
        t0 = time.perf_counter()
        audio = load_pcm_16k(wav_path)
        print(f"=== Transcribing {take_id} ({len(audio)/16000:.1f}s) ===", flush=True)
        segs_iter, info = model.transcribe(
            audio,
            beam_size=1,
            best_of=1,
            word_timestamps=True,
            vad_filter=False,
            condition_on_previous_text=False,
            initial_prompt=(
                "EpiCite, Zotero, OpenAlex, Retraction Watch, PyTorch, NLI, EpiGNN, "
                "Lesne, Alzheimer's, A-beta-star-56, Gemini, Vaswani, Attention Is All You Need, "
                "BibTeX, ROC-AUC, epi-cite.vercel.app."
            ),
        )
        segments = []
        for seg in segs_iter:
            words = [
                {
                    "word": w.word,
                    "start": round(float(w.start), 2),
                    "end": round(float(w.end), 2),
                    "prob": round(float(w.probability), 2),
                }
                for w in (seg.words or [])
            ]
            segments.append(
                {
                    "start": round(float(seg.start), 2),
                    "end": round(float(seg.end), 2),
                    "text": seg.text.strip(),
                    "words": words,
                }
            )
            if len(segments) % 10 == 0:
                print(f"  {take_id}: reached {seg.end:.1f}s ({len(segments)} segs)", flush=True)

        results[take_id] = {
            "take_id": take_id,
            "raw_video": raw_rel,
            "clean_wav": str(wav_path.relative_to(ROOT)),
            "duration_s": round(float(info.duration), 2),
            "segments": segments,
        }
        OUT_PATH.write_text(json.dumps(results, indent=2), encoding="utf-8")
        print(
            f"  DONE [{take_id}] {info.duration:.1f}s -> {len(segments)} segments in {time.perf_counter()-t0:.1f}s",
            flush=True,
        )

    print(f"ALL 3 TAKES TRANSCRIBED -> {OUT_PATH}", flush=True)


if __name__ == "__main__":
    main()
