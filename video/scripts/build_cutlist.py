"""Build the Master A-Roll cutlist, stitched audio rough cut, and aligned captions."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TRANSCRIPTS_PATH = ROOT / "demo_assets" / "audio" / "transcripts.json"
CUTLIST_PATH = ROOT / "video" / "src" / "cutlist.json"
AROLL_WAV = ROOT / "demo_assets" / "audio" / "aroll_master.wav"
AROLL_MP3 = ROOT / "demo_assets" / "audio" / "aroll_rough.mp3"
CLIPS_DIR = ROOT / "demo_assets" / "audio" / "aroll_clips"

# Carefully selected cleanest delivery for each act across Takes 1, 2, and 3
# Tempo 1.07x gives crisp, confident pacing and keeps the entire video (incl. intro/outro) comfortably under 3:55
TEMPO = 1.07
INTRO_PAD_S = 2.5
OUTRO_PAD_S = 3.5

CLIPS = [
    {
        "id": "act1_hook",
        "act": 1,
        "label": "Act 1 · The Hook",
        "take": "take3",
        "start": 5.30,
        "end": 51.18,
        "pause_after": 0.35,
        "note": "Take 3: crisp natural 'like, let's say, Zotero', clean 64,752 Retraction Watch & pure-PyTorch GNN.",
    },
    {
        "id": "act2a_lesne_intro",
        "act": 2,
        "label": "Act 2 · Lesné 2006 Intro",
        "take": "take1",
        "start": 49.55,
        "end": 57.90,
        "pause_after": 0.20,
        "note": "Take 1: cleanest '2006 Nature Alzheimer's A-beta-star-56 paper retracted in 2024'.",
    },
    {
        "id": "act2b_lesne_playback",
        "act": 2,
        "label": "Act 2 · Blast Radius, Brief & Hop Playback",
        "take": "take2",
        "start": 62.75,
        "end": 103.90,
        "pause_after": 0.40,
        "note": "Take 2: zero-stumble '5.7 out of 100 Compromised', Gemini Forensic Brief, and GNN Hop Playback.",
    },
    {
        "id": "act3_whatif",
        "act": 3,
        "label": "Act 3 · Attention 2017 & Live What-If Simulator",
        "take": "take3",
        "start": 98.95,
        "end": 140.75,
        "pause_after": 0.45,
        "note": "Take 3: complete healthy control 84.1 Verified, Inspector alpha/NLI, and <15ms Simulate Retraction.",
    },
    {
        "id": "act4_bibliography",
        "act": 4,
        "label": "Act 4 · Draft Bibliography Audit",
        "take": "take1",
        "start": 139.60,
        "end": 170.70,
        "pause_after": 0.45,
        "note": "Take 1: clearest 'BibTeX bibliography', 'hidden retracted foundations', and print-ready PDF report.",
    },
    {
        "id": "act5a_model_card",
        "act": 5,
        "label": "Act 5 · PyTorch Model Card & Responsible AI",
        "take": "take3",
        "start": 172.20,
        "end": 231.90,
        "pause_after": 0.25,
        "note": "Take 3: cleanest 198 real subgraphs, 0.887 ROC-AUC, 100% monotonicity, metadata_fallback, & reflection.",
    },
    {
        "id": "act5b_footnotes",
        "act": 5,
        "label": "Act 5 · Closer — Footnotes",
        "take": "take1",
        "start": 229.65,
        "end": 232.42,
        "pause_after": 0.18,
        "note": "Take 1: crystal-clear 'Retractions shouldn't vanish quietly into footnotes'.",
    },
    {
        "id": "act5c_lightup",
        "act": 5,
        "label": "Act 5 · Closer — Light Up the Map",
        "take": "take3",
        "start": 235.25,
        "end": 237.45,
        "pause_after": 0.22,
        "note": "Take 3: punchy 'they should light up the map itself'.",
    },
    {
        "id": "act5d_cta",
        "act": 5,
        "label": "Act 5 · Closer — EpiCite CTA",
        "take": "take1",
        "start": 237.55,
        "end": 245.35,
        "pause_after": 0.0,
        "note": "Take 1: cleanest 'That's EpiCite. Try it live at epi-cite.vercel.app and see what your citations are really built on.'",
    },
]

# Domain-term spelling fixes for clean on-screen subtitles (only fixes Whisper mishearings!)
SUBTITLE_FIXES = [
    ("Epicide", "EpiCite"),
    ("EpiSight", "EpiCite"),
    ("Ebbesite", "EpiCite"),
    ("Episite", "EpiCite"),
    ("episode", "EpiCite"),
    ("epi-site.vercel.app", "epi-cite.vercel.app"),
    ("FPGNN", "EpiGNN"),
    ("MPGNN", "EpiGNN"),
    ("APQNN", "EpiGNN"),
    ("IPGNN", "EpiGNN"),
    ("retractional records", "Retraction Watch records"),
    ("index retractional", "indexed Retraction Watch"),
    ("index-retraction watch", "indexed Retraction Watch"),
    ("forward interference", "forward inference"),
    ("delta batch", "delta badge"),
    ("Delta batch", "delta badge"),
    ("a Beta Star 56", "Aβ*56"),
    ("Beta Star 56", "Aβ*56"),
    ("Trisample Bibliography", "Try Sample Bibliography"),
    ("bib text", "BibTeX"),
    ("Bibtex", "BibTeX"),
    ("open-allex", "OpenAlex"),
    ("open ALEX", "OpenAlex"),
    ("ROCAUC", "ROC-AUC"),
    ("torch.NN", "torch.nn"),
    ("meta data", "Metadata"),
    ("never gets its stance", "never guesses stance"),
    ("sense probabilities", "stance probabilities"),
    ("foundational option", "foundational upstream"),
    ("verified note", "verified node"),
    ("citation ship", "citation chip"),
    ("That's it for this EpiCite.", "That's EpiCite."),
    ("This should light up the map itself.", "They should light up the map itself."),
    ("index Retraction Watch", "indexed Retraction Watch"),
    ("NLI sense", "NLI stance"),
    ("contagious shockwave", "contagion shockwave"),
    ("a Aβ*56", "Aβ*56"),
    ("existed it on", "existed on"),
    ("NR-64752", "and our 64,752"),
    ("64752", "64,752"),
]


def clean_caption_text(text: str) -> str:
    out = text.strip()
    for bad, good in SUBTITLE_FIXES:
        out = out.replace(bad, good)
    return out


def main() -> None:
    transcripts = json.loads(TRANSCRIPTS_PATH.read_text())
    CLIPS_DIR.mkdir(parents=True, exist_ok=True)

    timeline_cursor = INTRO_PAD_S
    cutlist_clips = []
    captions = []
    concat_inputs: list[Path] = []

    # Leading intro silence so A-Roll WAV aligns 1:1 with the Remotion timeline from 0.00s!
    intro_sil = CLIPS_DIR / "00_intro_silence.wav"
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
            "-t", f"{INTRO_PAD_S:.3f}", str(intro_sil),
        ],
        check=True,
    )
    concat_inputs.append(intro_sil)

    for idx, c in enumerate(CLIPS, 1):
        t = transcripts[c["take"]]
        wav_in = ROOT / t["clean_wav"]
        raw_dur = c["end"] - c["start"]
        out_dur = raw_dur / TEMPO

        clip_wav = CLIPS_DIR / f"{idx:02d}_{c['id']}.wav"
        # Trim + gentle 1.07x tempo + 25ms fade-in/out for clickless joins
        fade_out_start = max(0.05, out_dur - 0.025)
        af = f"atempo={TEMPO},afade=t=in:st=0:d=0.025,afade=t=out:st={fade_out_start:.3f}:d=0.025"
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{c['start']:.3f}", "-to", f"{c['end']:.3f}",
                "-i", str(wav_in),
                "-af", af,
                "-ar", "48000", "-ac", "2",
                str(clip_wav),
            ],
            check=True,
        )
        # Measure exact encoded clip duration so timeline stays sample-accurate
        actual_dur = float(
            subprocess.check_output(
                [
                    "ffprobe", "-v", "error",
                    "-show_entries", "format=duration",
                    "-of", "default=noprint_wrappers=1:nokey=1",
                    str(clip_wav),
                ],
                text=True,
            ).strip()
        )
        concat_inputs.append(clip_wav)

        # Extract aligned captions from Whisper segments overlapping [start, end]
        clip_text_parts = []
        for seg in t["segments"]:
            if seg["end"] <= c["start"] + 0.1 or seg["start"] >= c["end"] - 0.1:
                continue
            words_in = [
                w for w in seg["words"]
                if w["end"] > c["start"] + 0.05 and w["start"] < c["end"] - 0.05
            ]
            if not words_in:
                continue
            # Group words into clean ~7-9 word editorial subtitle phrases
            group = []
            for w in words_in:
                group.append(w)
                ends_sentence = w["word"].strip().endswith((".", "?", "!", "—"))
                if len(group) >= 9 or (ends_sentence and len(group) >= 4):
                    gs = max(c["start"], group[0]["start"])
                    ge = min(c["end"], group[-1]["end"])
                    txt = clean_caption_text("".join(x["word"] for x in group))
                    if txt:
                        captions.append(
                            {
                                "act": c["act"],
                                "startSec": round(timeline_cursor + (gs - c["start"]) / TEMPO, 2),
                                "endSec": round(timeline_cursor + (ge - c["start"]) / TEMPO, 2),
                                "text": txt,
                            }
                        )
                        clip_text_parts.append(txt)
                    group = []
            if group:
                gs = max(c["start"], group[0]["start"])
                ge = min(c["end"], group[-1]["end"])
                txt = clean_caption_text("".join(x["word"] for x in group))
                if txt:
                    captions.append(
                        {
                            "act": c["act"],
                            "startSec": round(timeline_cursor + (gs - c["start"]) / TEMPO, 2),
                            "endSec": round(timeline_cursor + (ge - c["start"]) / TEMPO, 2),
                            "text": txt,
                        }
                    )
                    clip_text_parts.append(txt)

        cutlist_clips.append(
            {
                "id": c["id"],
                "act": c["act"],
                "label": c["label"],
                "take": c["take"],
                "rawVideo": t["raw_video"],
                "sourceStartSec": c["start"],
                "sourceEndSec": c["end"],
                "tempo": TEMPO,
                "timelineStartSec": round(timeline_cursor, 3),
                "timelineEndSec": round(timeline_cursor + actual_dur, 3),
                "durationSec": round(actual_dur, 3),
                "note": c["note"],
                "transcript": " ".join(clip_text_parts),
            }
        )
        timeline_cursor += actual_dur

        if c["pause_after"] > 0:
            gap_wav = CLIPS_DIR / f"{idx:02d}_gap.wav"
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
                    "-t", f"{c['pause_after']:.3f}", str(gap_wav),
                ],
                check=True,
            )
            concat_inputs.append(gap_wav)
            timeline_cursor += c["pause_after"]

    # Trailing outro silence
    outro_sil = CLIPS_DIR / "99_outro_silence.wav"
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
            "-t", f"{OUTRO_PAD_S:.3f}", str(outro_sil),
        ],
        check=True,
    )
    concat_inputs.append(outro_sil)
    total_duration = round(timeline_cursor + OUTRO_PAD_S, 3)

    # Concatenate into master A-Roll WAV + listenable MP3 rough cut
    concat_txt = CLIPS_DIR / "concat.txt"
    concat_txt.write_text("\n".join(f"file '{p.resolve()}'" for p in concat_inputs) + "\n")
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-f", "concat", "-safe", "0", "-i", str(concat_txt),
            "-c:a", "pcm_s16le", "-ar", "48000", "-ac", "2",
            str(AROLL_WAV),
        ],
        check=True,
    )
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(AROLL_WAV),
            "-b:a", "192k", str(AROLL_MP3),
        ],
        check=True,
    )

    # Compute act boundaries for B-Roll & Remotion choreography
    acts = {}
    for clip in cutlist_clips:
        a = str(clip["act"])
        if a not in acts:
            acts[a] = {"act": clip["act"], "startSec": clip["timelineStartSec"], "endSec": clip["timelineEndSec"]}
        else:
            acts[a]["endSec"] = clip["timelineEndSec"]

    payload = {
        "fps": 30,
        "tempo": TEMPO,
        "introPadSec": INTRO_PAD_S,
        "outroPadSec": OUTRO_PAD_S,
        "totalDurationSec": total_duration,
        "totalFrames": int(round(total_duration * 30)),
        "acts": list(acts.values()),
        "clips": cutlist_clips,
        "captions": captions,
    }
    CUTLIST_PATH.write_text(json.dumps(payload, indent=2), encoding="utf-8")

    print(f"=== MASTER A-ROLL BUILT ===")
    print(f"Total Runtime (incl. {INTRO_PAD_S}s intro + {OUTRO_PAD_S}s outro): {total_duration:.2f}s ({int(total_duration//60)}m {total_duration%60:04.1f}s)")
    print(f"Total Frames @ 30fps: {payload['totalFrames']}")
    print(f"Captions generated: {len(captions)}")
    for a in payload["acts"]:
        print(f"  Act {a['act']}: {a['startSec']:6.2f}s -> {a['endSec']:6.2f}s ({a['endSec']-a['startSec']:.1f}s)")
    print(f"Rough Cut MP3: {AROLL_MP3} ({AROLL_MP3.stat().st_size/1024/1024:.2f} MB)")


if __name__ == "__main__":
    main()
