"""Synthesize warm minimalist investigative documentary BGM, 6 tactile UI SFX, and -14 LUFS master mix."""

from __future__ import annotations

import json
import subprocess
import wave
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
CUTLIST_PATH = ROOT / "video" / "src" / "cutlist.json"
CUE_MAP_PATH = ROOT / "video" / "src" / "audio_cues.json"
AROLL_WAV = ROOT / "demo_assets" / "audio" / "aroll_master.wav"
AUDIO_OUT = ROOT / "video" / "public" / "media" / "audio"
PREVIEW_MP3 = ROOT / "demo_assets" / "audio" / "mix_preview.mp3"

SR = 48000


def read_wav_stereo(path: Path) -> np.ndarray:
    with wave.open(str(path), "rb") as wf:
        ch = wf.getnchannels()
        sr = wf.getframerate()
        assert sr == SR, f"Expected {SR}Hz, got {sr}Hz"
        raw = wf.readframes(wf.getnframes())
    arr = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if ch == 1:
        return np.stack([arr, arr], axis=1)
    return arr.reshape(-1, ch)[:, :2]


def write_wav_stereo(path: Path, data: np.ndarray) -> None:
    clipped = np.clip(data, -0.98, 0.98)
    pcm = (clipped * 32767.0).astype(np.int16)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())


def one_pole_lowpass(x: np.ndarray, cutoff_hz: float) -> np.ndarray:
    """Gentle warm analog low-pass filter using FFT brick/rolloff."""
    n = len(x)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    # Smooth 2nd-order Butterworth-like magnitude rolloff
    h = 1.0 / np.sqrt(1.0 + (freqs / cutoff_hz) ** 4)
    if x.ndim == 2:
        out = np.empty_like(x)
        for c in range(2):
            out[:, c] = np.fft.irfft(np.fft.rfft(x[:, c]) * h, n=n)
        return out
    return np.fft.irfft(np.fft.rfft(x) * h, n=n)


def bandpass(x: np.ndarray, low_hz: float, high_hz: float) -> np.ndarray:
    n = len(x)
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    h_hi = 1.0 / np.sqrt(1.0 + (low_hz / np.maximum(freqs, 1.0)) ** 4)
    h_lo = 1.0 / np.sqrt(1.0 + (freqs / high_hz) ** 4)
    h = h_hi * h_lo
    return np.fft.irfft(np.fft.rfft(x) * h, n=n).astype(np.float32)


def felt_note(freq: float, dur_s: float, amp: float = 0.25, pan: float = 0.0) -> np.ndarray:
    """Warm felt-piano / muted Rhodes note with soft attack and organic decay."""
    n = int(dur_s * SR)
    t = np.linspace(0.0, dur_s, n, endpoint=False, dtype=np.float32)
    env = (1.0 - np.exp(-t / 0.018)) * np.exp(-t / (dur_s * 0.42))
    # Warm fundamental + gentle 2nd & subtle 3rd harmonic with micro-detune
    sig = (
        0.72 * np.sin(2 * np.pi * freq * t)
        + 0.20 * np.sin(2 * np.pi * (freq * 2.001) * t) * np.exp(-t / 0.65)
        + 0.08 * np.sin(2 * np.pi * (freq * 3.0) * t) * np.exp(-t / 0.30)
    ) * env * amp
    # Stereo placement
    l_gain = np.sqrt(0.5 * (1.0 - pan))
    r_gain = np.sqrt(0.5 * (1.0 + pan))
    return np.stack([sig * l_gain, sig * r_gain], axis=1).astype(np.float32)


def add_at(buf: np.ndarray, clip: np.ndarray, start_s: float, gain: float = 1.0) -> None:
    idx = int(round(start_s * SR))
    if idx < 0 or idx >= len(buf):
        return
    end = min(len(buf), idx + len(clip))
    buf[idx:end] += clip[: end - idx] * gain


def generate_bgm(total_s: float) -> np.ndarray:
    """Minimalist investigative documentary felt-piano & soft pad bed (D minor / F major, 72 BPM)."""
    n_total = int(np.ceil(total_s * SR))
    buf = np.zeros((n_total, 2), dtype=np.float32)

    beat = 60.0 / 72.0  # 0.8333s per beat
    bar = beat * 4.0    # 3.3333s per bar

    # Progression: Dm9 -> Bbmaj7 -> Fmaj9 -> C6 (classic calm science documentary harmony)
    chords = [
        # (bass, pad_notes, arpeggio_notes)
        (146.83, [220.00, 261.63, 329.63, 349.23], [293.66, 349.23, 440.00, 523.25]),  # Dm9
        (116.54, [233.08, 293.66, 349.23, 440.00], [293.66, 349.23, 440.00, 466.16]),  # Bbmaj7
        (174.61, [220.00, 261.63, 329.63, 392.00], [261.63, 329.63, 392.00, 440.00]),  # Fmaj9
        (130.81, [196.00, 261.63, 329.63, 440.00], [261.63, 329.63, 392.00, 440.00]),  # C6
    ]

    num_bars = int(np.ceil((total_s - 4.0) / bar))
    for b in range(num_bars):
        t0 = b * bar
        bass, pad, arp = chords[b % len(chords)]

        # Soft warm pad chord across the bar
        pad_n = int((bar + 0.6) * SR)
        t = np.linspace(0.0, bar + 0.6, pad_n, endpoint=False, dtype=np.float32)
        p_env = np.sin(np.pi * np.clip(t / (bar + 0.6), 0.0, 1.0)) ** 1.35
        pad_l = np.zeros(pad_n, dtype=np.float32)
        pad_r = np.zeros(pad_n, dtype=np.float32)
        for k, f in enumerate(pad):
            det = 0.0025 if k % 2 == 0 else -0.0025
            pad_l += np.sin(2 * np.pi * f * (1 + det) * t) * 0.042
            pad_r += np.sin(2 * np.pi * f * (1 - det) * t) * 0.042
        # Warm sub bass foundation
        bass_sig = np.sin(2 * np.pi * bass * t) * 0.065
        pad_stereo = np.stack([(pad_l + bass_sig) * p_env, (pad_r + bass_sig) * p_env], axis=1)
        add_at(buf, pad_stereo, t0)

        # Gentle felt-piano pulses on beats 0, 1.5, 2.5, 3.0 (gives subtle investigative momentum)
        arp_pattern = [(0.0, 0, -0.25, 0.11), (1.5 * beat, 2, 0.25, 0.085), (2.5 * beat, 1, -0.15, 0.075), (3.0 * beat, 3, 0.30, 0.08)]
        for offset, note_idx, pan, amp in arp_pattern:
            if t0 + offset < total_s - 4.5:
                add_at(buf, felt_note(arp[note_idx], 2.1, amp=amp, pan=pan), t0 + offset)

    # Final warm resolving Fmaj9 chord at outro
    outro_t = max(0.0, total_s - 5.2)
    for f, pan, amp in [(174.61, 0.0, 0.14), (261.63, -0.25, 0.10), (329.63, 0.25, 0.09), (392.00, -0.15, 0.08), (440.00, 0.15, 0.08)]:
        add_at(buf, felt_note(f, 5.0, amp=amp, pan=pan), outro_t)

    # Smooth low-pass warmth (<1.6 kHz) so BGM stays lush and NEVER fights vocal presence (2-4 kHz)
    buf = one_pole_lowpass(buf, 1650.0)

    # Gentle fade-in (1.2s) & fade-out (2.2s)
    fi = int(1.2 * SR)
    fo = int(2.2 * SR)
    buf[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    buf[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]

    # Normalize BGM peak to -6 dB before dynamic voice ducking
    peak = float(np.max(np.abs(buf))) + 1e-9
    return (buf / peak * 0.50).astype(np.float32)


def generate_sfx_stems() -> dict[str, np.ndarray]:
    rng = np.random.default_rng(42)
    stems: dict[str, np.ndarray] = {}

    # 1. Tactile archival click (90ms)
    n = int(0.09 * SR)
    t = np.linspace(0, 0.09, n, endpoint=False, dtype=np.float32)
    imp = (np.sin(2 * np.pi * 1650 * t) * np.exp(-t / 0.009) + 0.45 * np.sin(2 * np.pi * 620 * t) * np.exp(-t / 0.018))
    noise = bandpass(rng.normal(0, 1, n).astype(np.float32), 1200, 4500) * np.exp(-t / 0.006) * 0.35
    click = (imp + noise) * 0.45
    stems["sfx_click"] = np.stack([click, click], axis=1)

    # 2. 3 ascending warm GNN Hop pulses (D5 -> F5 -> A5)
    for idx, freq in enumerate([587.33, 698.46, 880.00], 1):
        stems[f"sfx_hop_{idx}"] = felt_note(freq, 0.42, amp=0.42, pan=(idx - 2) * 0.22)

    # 3. Restrained resonant What-If shockwave (850ms)
    n = int(0.85 * SR)
    t = np.linspace(0, 0.85, n, endpoint=False, dtype=np.float32)
    # Pitch drop 125Hz -> 58Hz
    phase = 2 * np.pi * (58.0 * t + (125.0 - 58.0) * 0.14 * (1.0 - np.exp(-t / 0.14)))
    sub = np.sin(phase) * (1.0 - np.exp(-t / 0.012)) * np.exp(-t / 0.28) * 0.58
    overtone = np.sin(2 * np.pi * 293.66 * t) * np.exp(-t / 0.22) * 0.18
    air = bandpass(rng.normal(0, 1, n).astype(np.float32), 200, 950) * np.exp(-t / 0.16) * 0.16
    shock = sub + overtone + air
    stems["sfx_shockwave"] = np.stack([shock, shock], axis=1)

    # 4. Clean glass-chord reveal chime (F5 + C6)
    rev = felt_note(698.46, 0.72, amp=0.32, pan=-0.2) + felt_note(1046.50, 0.72, amp=0.22, pan=0.2)
    stems["sfx_reveal"] = rev

    # 5. Whisper-soft air transition whoosh (420ms)
    n = int(0.42 * SR)
    t = np.linspace(0, 0.42, n, endpoint=False, dtype=np.float32)
    env = np.sin(np.pi * t / 0.42) ** 2.2
    w_l = bandpass(rng.normal(0, 1, n).astype(np.float32), 260, 1200) * env * 0.22
    w_r = bandpass(rng.normal(0, 1, n).astype(np.float32), 260, 1200) * env * 0.22
    stems["sfx_whoosh"] = np.stack([w_l, w_r], axis=1)

    # 6. Warm final outro chord resolve (2.2s)
    res = (
        felt_note(174.61, 2.2, amp=0.26, pan=0.0)
        + felt_note(261.63, 2.2, amp=0.22, pan=-0.22)
        + felt_note(440.00, 2.2, amp=0.20, pan=0.22)
        + felt_note(659.25, 2.2, amp=0.14, pan=0.08)
    )
    stems["sfx_outro_resolve"] = res

    return stems


def compute_voice_ducking(voice: np.ndarray) -> np.ndarray:
    """Compute smooth gain curve (0.14 under speech ~ -17dB, 0.46 during intro/outro/pauses)."""
    mono = np.mean(np.abs(voice), axis=1)
    # 50ms block RMS envelope
    hop = int(0.05 * SR)
    n_blocks = int(np.ceil(len(mono) / hop))
    padded = np.pad(mono, (0, n_blocks * hop - len(mono)))
    rms = np.sqrt(np.mean(padded.reshape(n_blocks, hop) ** 2, axis=1))

    # Threshold for active voice (~ -34 dB)
    speaking = (rms > 0.018).astype(np.float32)
    # Smooth attack (fast duck in 150ms) and release (gentle swell over 800ms)
    env = np.zeros_like(speaking)
    val = 0.0
    for i, s in enumerate(speaking):
        if s > val:
            val += (s - val) * 0.45  # fast duck
        else:
            val += (s - val) * 0.09  # smooth swell back
        env[i] = val

    # Target BGM gain: 0.145 during active narration, 0.44 during intro/outro/silences
    gain_blocks = 0.44 * (1.0 - env) + 0.145 * env
    # Upsample cleanly via linear interpolation
    x_blocks = np.linspace(0, len(voice) - 1, n_blocks)
    x_full = np.arange(len(voice))
    return np.interp(x_full, x_blocks, gain_blocks).astype(np.float32)


def main() -> None:
    AUDIO_OUT.mkdir(parents=True, exist_ok=True)
    cutlist = json.loads(CUTLIST_PATH.read_text())
    voice = read_wav_stereo(AROLL_WAV)
    total_s = len(voice) / SR

    print(f"Generating warm minimalist BGM bed ({total_s:.2f}s) ...", flush=True)
    bgm = generate_bgm(total_s)
    # Match exact sample count
    if len(bgm) > len(voice):
        bgm = bgm[: len(voice)]
    elif len(bgm) < len(voice):
        bgm = np.pad(bgm, ((0, len(voice) - len(bgm)), (0, 0)))
    write_wav_stereo(AUDIO_OUT / "bgm_bed.wav", bgm)

    print("Synthesizing 8 tactile UI SFX stems ...", flush=True)
    stems = generate_sfx_stems()
    for name, wav_data in stems.items():
        write_wav_stereo(AUDIO_OUT / f"{name}.wav", wav_data)

    # Exact frame-synced SFX cues aligned to spoken timeline + B-roll beats
    cues = [
        {"tSec": 0.15, "sfx": "sfx_whoosh", "gain": 0.45, "reason": "Intro Title Card reveal"},
        {"tSec": 25.75, "sfx": "sfx_reveal", "gain": 0.34, "reason": "'Therefore, I built EpiCite' -> live app reveal"},
        {"tSec": 45.45, "sfx": "sfx_whoosh", "gain": 0.38, "reason": "Transition into Act 2 (Lesne 2006)"},
        {"tSec": 53.75, "sfx": "sfx_click", "gain": 0.52, "reason": "Lesne 2006 blast radius reveal"},
        {"tSec": 70.65, "sfx": "sfx_click", "gain": 0.48, "reason": "[DOI] citation chip click"},
        {"tSec": 81.60, "sfx": "sfx_hop_1", "gain": 0.42, "reason": "GNN Hop Playback -> Hop 1"},
        {"tSec": 83.40, "sfx": "sfx_hop_2", "gain": 0.45, "reason": "GNN Hop Playback -> Hop 2"},
        {"tSec": 85.20, "sfx": "sfx_hop_3", "gain": 0.48, "reason": "GNN Hop Playback -> Hop 3"},
        {"tSec": 92.35, "sfx": "sfx_whoosh", "gain": 0.38, "reason": "Transition into Act 3 (Attention 2017)"},
        {"tSec": 99.95, "sfx": "sfx_click", "gain": 0.50, "reason": "Click Hop 1 node -> Inspector"},
        {"tSec": 117.65, "sfx": "sfx_shockwave", "gain": 0.55, "reason": "Simulate Retraction shockwave ripple"},
        {"tSec": 131.80, "sfx": "sfx_whoosh", "gain": 0.38, "reason": "Transition into Act 4 (Bibliography Audit)"},
        {"tSec": 141.35, "sfx": "sfx_click", "gain": 0.50, "reason": "Click Try Sample Bibliography"},
        {"tSec": 152.20, "sfx": "sfx_reveal", "gain": 0.40, "reason": "Flags 2 hidden retracted foundations"},
        {"tSec": 161.35, "sfx": "sfx_whoosh", "gain": 0.38, "reason": "Transition into Act 5 (PyTorch Model Card)"},
        {"tSec": 165.10, "sfx": "sfx_reveal", "gain": 0.38, "reason": "PyTorch Model Card opens"},
        {"tSec": 180.50, "sfx": "sfx_hop_3", "gain": 0.36, "reason": "0.887 ROC-AUC highlight"},
        {"tSec": 220.45, "sfx": "sfx_whoosh", "gain": 0.35, "reason": "'They should light up the map' -> full closer"},
        {"tSec": 222.85, "sfx": "sfx_outro_resolve", "gain": 0.42, "reason": "'That's EpiCite' warm harmonic resolve"},
    ]
    CUE_MAP_PATH.write_text(json.dumps({"cues": cues}, indent=2), encoding="utf-8")

    # Mix voice + dynamically ducked BGM + SFX cues
    duck = compute_voice_ducking(voice)
    sfx_bus = np.zeros_like(voice)
    for c in cues:
        add_at(sfx_bus, stems[c["sfx"]], c["tSec"], gain=c["gain"])

    raw_mix = voice * 0.96 + bgm * duck[:, None] + sfx_bus * 0.72
    raw_mix_path = AUDIO_OUT / "master_mix_raw.wav"
    master_wav_path = AUDIO_OUT / "master_mix.wav"
    write_wav_stereo(raw_mix_path, raw_mix)

    # Final broadcast loudness master (-14 LUFS integrated, -1.5 dBTP)
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_mix_path),
            "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
            "-ar", "48000", "-ac", "2",
            str(master_wav_path),
        ],
        check=True,
    )
    raw_mix_path.unlink(missing_ok=True)

    # Export convenient MP3 preview for user review
    subprocess.run(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(master_wav_path),
            "-b:a", "192k", str(PREVIEW_MP3),
        ],
        check=True,
    )

    # Verify loudness stats
    proc = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(master_wav_path), "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    )
    stats = [ln.strip() for ln in proc.stderr.splitlines() if "mean_volume" in ln or "max_volume" in ln]
    print("=== MASTER AUDIO MIX COMPLETE ===")
    print(f"Master WAV: {master_wav_path} ({master_wav_path.stat().st_size/1024/1024:.2f} MB)")
    print(f"Preview MP3: {PREVIEW_MP3} ({PREVIEW_MP3.stat().st_size/1024/1024:.2f} MB)")
    print(f"SFX cues placed: {len(cues)}")
    for s in stats:
        print(" ", s)


if __name__ == "__main__":
    main()
