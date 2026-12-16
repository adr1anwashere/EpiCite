# EpiCite — Demo Video & Motion Graphics Production Blueprint

> **Role:** Senior Video & Motion Graphics Editor for EpiCite
> **Target Event:** SLAY HACKS 2026 (Devpost deadline: Dec 26, 2026 @ 5:00 AM GMT+7)
> **Source Script:** [DEMO_VIDEO_AND_SCREENSHOTS.md](DEMO_VIDEO_AND_SCREENSHOTS.md) & [teleprompter.html](teleprompter.html)
> **Live App Target:** `https://epi-cite.vercel.app`

---

## 1. Creative Direction & `ui.md` Design Alignment

### Visual Direction: *Archival Paper & Oxford Slate* in Motion (100% Aligned with `ui.md`)
Every single title card, PiP frame, callout pill, subtitle bar, and end card in the Remotion video shares the **exact CSS tokens, dot-grid canvas, typography, radii, and flat-elevation rules** of [ui.md](../ui.md) — so the video feels like a seamless extension of `https://epi-cite.vercel.app`, never a mismatched template.

- **Exact `ui.md` Color Tokens (Zero Hardcoded Off-Brand Hexes):**
  - **Surfaces:** `--bg` (`#11141B` Dark / `#F7F5F0` Light) · `--sf` (`#181C26` / `#FCFBF8`) · `--sf2` (`#202635` / `#EFECE4`) · `--bd` (`#272E3F` / `#E4DFD4`) · `--grid` (`#232A3A` / `#DDD6C7` radial dot-grid `1.2px` at `22×22px`)
  - **Ink & Oxford Cobalt:** `--tx` (`#ECEAE4` / `#1B1F26`) · `--mu` (`#8E96A8` / `#646A73`) · `--ac` / `--hl` (`#6B93FF` / `#2B59C3`) · `--acs` (`#222C4D` / `#E3EAF8`)
  - **Sacred 4-Tier Contagion Ramp (`ui.md` §1 #1 — Strictly Reserved for Real Risk/Evidence):**
    - **Compromised (Carmine Ink):** `#F06464` / `#C23B3B` (`--compS`: `#3A1D20` / `#F7E4E0`)
    - **Contested (Burnt Sienna):** `#F0904B` / `#C86428` (`--contS`: `#3A2616` / `#F7E8DC`)
    - **Watchlist (Archival Ochre):** `#E5B84B` / `#A67C1E` (`--watchS`: `#352C14` / `#F5EDD3`)
    - **Verified (Botanical Viridian):** `#45C48E` / `#247A57` (`--verS`: `#14332A` / `#E1F0E8`)
- **Typography (`ui.md` §3 — Serif for Scholarship, Sans for Action, Mono for Evidence):**
  - **Newsreader** (`500`, `600`): `EpiCite` wordmark, intro/outro editorial headlines, paper titles.
  - **Inter** (`400`, `500`, `600`, `700`): Subtitles, chapter labels (`11px` uppercase `.08em` tracking in `--mu`), UI captions.
  - **IBM Plex Mono** (`500`, `600`): Every number, integrity score, DOI, `α` weight, `0.887` ROC-AUC, and `<15 ms` latency pill.
  - **Typographic Punctuation:** Curly quotes `“ ”`, proper apostrophes `’`, true minus `−`, middle dot `·`.
- **Signature `ui.md` Surface & Motion Rules:**
  - **Flat precision elevation:** Cards, browser frames, and lower-thirds use `--sf` over `--bg` dot-grid with crisp `1px solid var(--bd)` borders (no flashy glow or noisy shadows; only the floating PiP & modal overlays use `ui.md` §4.2's single soft modal shadow `0 12px 40px rgb(0 0 0 / .5)`).
  - **Exact radii:** `10px` cards/callout rows, `11px` browser & node frames, `15px` active focus/PiP ring (`2.5px --hl`), `999px` tier & metric pills.
  - **Brand Logo Mark (`EpiCiteMark`):** Three connected dots in `--comp`, `--cont`, `--ver` animated onto the `--bg` dot-grid in both the Intro Title and Outro Lockup.
  - **First-Class Both Themes:** Primary theatrical Dark (*Oxford Slate* `#11141B`) framing with a deliberate Light (*Archival Paper* `#F7F5F0`) showcase moment during the app demo so judges experience both themes cleanly.
  - **Calm Motion Only for Meaning (`ui.md` §1 #5):** Restrained editorial springs (`damping: 20–26`, zero cartoonish bounce), matching the website's `cubic-bezier(0.22, 1, 0.36, 1)` poise.

### Output Master Specification
| Parameter | Target Spec |
| :--- | :--- |
| **Engine** | Remotion (React + `<OffthreadVideo>` + frame-accurate `<Audio>`) + Playwright Chromium (`1440×900` live app B-roll) |
| **Resolution & FPS** | `1920 × 1080` (Full HD 16:9), `30 fps` |
| **Target Runtime** | **`2:45 – 3:20`** (squarely inside SLAY HACKS' `2–4 min` recommendation) |
| **Codec & Container** | H.264 (`libx264`, CRF `18`), AAC `48 kHz` `192 kbps` stereo (`.mp4`, YouTube-ready) |
| **Audio Loudness** | Normalized to **`-14 LUFS`** integrated (YouTube broadcast standard); voice always clearly dominant over BGM & SFX |
| **Git Hygiene** | Raw video takes, Playwright captures, audio stems, and rendered `.mp4` live inside gitignored `demo_assets/` and `video/out/` so GitHub remains lightweight |

---

## 2. Audio & Sound Design Plan (BGM + Tactile UI SFX)

Sound design is what turns a good screen recording into a memorable launch film:

### A. Background Music (BGM)
- **Vibe:** Warm, minimalist investigative documentary bed (soft felt piano / muted rhodes / gentle ambient pulse — zero heavy drums or distracting vocals).
- **Source:** Either a royalty-free `.mp3` you drop into `demo_assets/bgm.*` (e.g., from Pixabay Music or YouTube Audio Library) **OR** a custom synthesized warm minimalist ambient bed generated locally in Python.
- **Dynamic Ducking Envelope:**
  - Intro Title (`0:00–0:04`) & Outro Lockup (last `4s`): **`-11 dB`** (warm swell)
  - Active Narration (A-Roll speaking): smoothly ducked to **`-20 dB` to `-22 dB`** so every syllable stays crisp
  - Chapter Beats / Visual Moments: subtle **`+3 dB`** lift across `0.8s` breaths

### B. Custom Procedural Tactile SFX (Frame-Synced in Remotion)
Synthesized locally into clean `48 kHz` `.wav` stems tuned to EpiCite's calm scientific tone:
1. **`sfx_click.wav`** *(soft damped archival switch)* — synced to Showcase card clicks, `[DOI]` chip clicks, and Upload trigger.
2. **`sfx_hop_1.wav` / `sfx_hop_2.wav` / `sfx_hop_3.wav`** *(3 subtle ascending harmonic bell/marimba pulses)* — synced to each step of **GNN Hop 0 → 1 → 2 → 3 Playback** on Lesné 2006.
3. **`sfx_shockwave.wav`** *(restrained low resonant sub-pulse + soft warning chime)* — hits the exact frame **"Simulate retraction of this paper"** triggers the red contagion ripple across *Attention 2017*.
4. **`sfx_reveal.wav`** *(clean glass-chord chime)* — plays when the Bibliography Audit catches the 2 hidden retracted ancestors and when the **`0.8867` ROC-AUC Model Card** appears.
5. **`sfx_whoosh.wav`** *(whisper-soft filtered air sweep at `-18 dB`)* — bridges section transitions cleanly without jarring cuts.
6. **`sfx_outro_resolve.wav`** *(warm final harmonic cadence)* — lands on *"they should light up the map. That's EpiCite."*

---

## 3. Storyboard & Visual Choreography (5 Acts)

| Act | Target Time | Visual Layout | Key Motion & SFX Moments |
| :--- | :---: | :--- | :--- |
| **Intro & Act 1: The Hook** | `0:00 – 0:30` | Crisp `3s` EpiCite Title Card → **Full-screen Talking Head** (subtle animated bottom-third name/title badge) → transitions to **Live Landing Page (`epi-cite.vercel.app`) + Corner PiP** | Soft whoosh into landing page; smooth subtle zoom on `64,752 retractions indexed` pill; animated Paper A → B → C contagion mini-overlay while explaining the hidden hop problem |
| **Act 2: Lesné 2006 + GNN Hop Playback** | `0:30 – 1:15` | **Live App B-Roll (Full Frame) + Rounded Corner PiP** | `sfx_click` on Lesné card → smooth `1.3×` zoom on **`5.7 · Compromised`** gauge & Forensic Brief `[DOI]` click → zoom down to **GNN Hop Playback** with `sfx_hop_1/2/3` synced to Hop 1 → 2 → 3! |
| **Act 3: The "Whoa" Moment (What-If Simulator)** | `1:15 – 1:58` | **Live App B-Roll + Corner PiP** (PiP dynamically moves left if covering right Inspector!) | Click Hop 1 node on *Attention 2017* (`84.1 Verified`) → zoom on Inspector GNN layer bars & NLI stance → **`sfx_shockwave`** on **Simulate Retraction** → `1.25×` focus on `−Δ` badges rippling live + `<15 ms EpiGNN` floating metric pill |
| **Act 4: Draft Bibliography Audit** | `1:58 – 2:32` | **Live App B-Roll + Corner PiP** | `sfx_click` on **Upload PDF or .bib** → **Try sample bibliography** (speed-ramped `2.5×` during the 4s network wait so momentum never stalls!) → **`sfx_reveal`** as `2 retracted ancestors` flag + Export `.md` highlight |
| **Act 5: PyTorch Model Card + Mic-Drop Outro** | `2:32 – 3:15` | **Model Card Modal B-Roll** (`1.3×` zoom on ablation table) → **Full-Screen Talking Head** for the personal researcher closer → **Editorial End Card** | Highlight callout **`0.887 ROC-AUC · 100% Monotonicity`** vs `0.560` baselines + **`Unverified / Metadata Only`** Responsible AI pill → `sfx_outro_resolve` + animated EpiCite mark & **`epi-cite.vercel.app`** |

---

## 4. Checkpointed Video Production Phases

### Video Phase 0: Workspace Setup, Tooling & Asset Intake
**Goal:** Prepare the local Remotion workspace, verify FFmpeg & Playwright Chromium, and safely gitignore heavy video assets.
- [x] Add `Demo video/`, `demo_assets/`, `video/out/`, and `video/public/media/` to `.gitignore`.
- [x] Scaffold `video/` Remotion TypeScript project (`remotion`, `@remotion/cli`, `@remotion/media-utils`, `@remotion/captions`, `playwright`, exact `ui.md` `theme.ts`) + verify `ffmpeg`/`ffprobe` and macOS Google Chrome executable.
- [x] Inspect all 3 raw talking-head recordings in `Demo video/Videos/` (`1920×1080` `60 fps` H.264, `48 kHz` stereo, ~`4m 10s` each) + verify framing & 2-second Remotion smoke-test render (`video/out/smoke_test.mp4`, `8.05s`).

> **CHECKPOINT 0 (Gate):**
> - Remotion successfully renders a 2-second smoke-test MP4 locally on macOS.
> - Every raw user take in `demo_assets/` is verified readable (`ffprobe` clean, audio track present).

---

### Video Phase 1: A-Roll Audio Cleanup, Transcription & Take Selection ("The Spine")
**Goal:** Turn your raw multi-take recording(s) into one tight, studio-clean spoken narration track with exact word timestamps — honoring all your natural improvs.
- [x] Run non-destructive FFmpeg vocal cleanup on all 3 takes (`highpass=85`, `afftdn`, vocal clarity EQ, soft compressor, `-14 LUFS` loudness match: `mean −18.0 dB`, `max −1.5 dB`) → `demo_assets/audio/clean_takes/`.
- [x] Transcribe all 3 takes locally via `faster-whisper` (`small.en` int8) with word-level timestamps, select the sharpest delivery for every act, trim dead air/stumbles, apply subtle `1.07×` broadcast pacing, and generate **`video/src/cutlist.json`** (`80` aligned subtitle phrases, total runtime **`3m 54.0s`** incl. intro/outro).
- [x] Export stitched **A-Roll Audio Rough Cut (`demo_assets/audio/aroll_rough.mp3`)** for user Checkpoint 1 review.

> **CHECKPOINT 1 (Gate):**
> - You approve the selected takes, stitched flow, and total runtime (`<3:30`) before we lock B-roll timing and motion graphics.

---

### Video Phase 2: Automated Live-App Capture (`https://epi-cite.vercel.app`) & 6 Devpost Screenshots
**Goal:** Capture pixel-perfect, real live footage of EpiCite plus all 6 Devpost gallery screenshots — zero manual screen recording required.
- [x] Write & run Playwright capture script (`video/scripts/capture_app.mjs`) against `https://epi-cite.vercel.app` at `1440×900` with custom editorial cursor & click ripple:
  - Recorded all 5 live B-roll clips (`clip1_landing`, `clip2_lesne`, `clip3_whatif`, `clip4_bib`, `clip5_modelcard`) + millisecond event manifest (`demo_assets/broll/events.json`).
  - Captured & visually verified all **6 high-res `1440×900` Devpost gallery PNGs** in `demo_assets/screenshots/01..06.png`.
- [x] Transcoded all 5 B-roll captures + 9 denoised, color-lifted talking-head clips to constant `30 fps` H.264 `.mp4` in `video/public/media/`.

> **CHECKPOINT 2 (Gate):**
> - All 5 live B-roll `.mp4` clips and all 6 Devpost `.png` screenshots are visually inspected — sharp text, real animations working, zero blank frames or layout clipping.

---

### Video Phase 3: Sound Design — Background Music & Procedural UI SFX
**Goal:** Craft a cohesive, calm academic-documentary soundscape that enhances every key UI interaction without ever competing with your voice.
- [x] Synthesized warm minimalist investigative documentary BGM bed (`D minor / F major`, `72 BPM` felt-piano & soft low-pass pad, exact `233.57s` resolving chord on outro) with dynamic voice-aware ducking (`video/public/media/audio/bgm_bed.wav`).
- [x] Synthesized 8 restrained tactile UI SFX stems (`sfx_click`, `sfx_hop_1/2/3`, `sfx_shockwave`, `sfx_reveal`, `sfx_whoosh`, `sfx_outro_resolve`) via `video/scripts/generate_audio.py`.
- [x] Placed `19` frame-accurate SFX cues (`video/src/audio_cues.json`) and mastered final stereo track to `-14 LUFS` (`mean −17.4 dB`, peak `−1.5 dB`) → `video/public/media/audio/master_mix.wav` + `demo_assets/audio/mix_preview.mp3`.

> **CHECKPOINT 3 (Gate):**
> - Quick mixed audio preview (`demo_assets/audio/mix_preview.mp3`) confirms speech is crisp and dominant (`-14 LUFS`), BGM ducks smoothly under voice, and SFX feel tactile and subtle.

---

### Video Phase 4: Remotion Composition, Motion Graphics & Draft Preview
**Goal:** Assemble the complete edited video in Remotion with editorial motion design, smart PiP positioning, smooth zooms, and synced subtitles.
- [x] Built modular `ui.md`-tokenized Remotion scenes (`video/src/theme.ts`, `fonts.css`, `ContagionDiagram.tsx`, `SubtitleBar.tsx`, `EpiCiteDemo.tsx`, `Root.tsx`) with animated Intro/Outro, Paper A→B→C contagion diagram, smart corner-avoiding PiP, restrained spring zooms (`1.08×–1.18×`), monospaced callout pills, closer map illumination, and 78 synced editorial subtitles.
- [x] Visually verified 6 keyframe stills (`demo_assets/stills/01..06.png`) and rendered full `1440×810` (`810p`) `30 fps` H.264 draft preview with mastered audio (`video/out/draft_preview.mp4`, `3m 53.6s`, `40 MB`) for Checkpoint 4 review.

> **CHECKPOINT 4 (Gate):**
> - You watch `video/out/draft_720p.mp4` and give any revision notes (e.g., trim a pause, adjust BGM volume, tweak a zoom or caption word).

---

### Video Phase 5: Revisions, Final 1080p Master Render & YouTube/Devpost Delivery
**Goal:** Apply polish tweaks and render the final judge-ready Full HD master video.
- [x] Draft preview (`video/out/draft_preview.mp4`) approved by user with burned-in `ui.md` editorial subtitles.
- [x] Rendered final **`1920×1080` `30 fps` `CRF 18` H.264 Master MP4**: `video/out/EpiCite_Demo_SLAY_HACKS_2026.mp4` (`101.9 MB`, `3m 53.6s`, AAC `48 kHz` stereo, `-14 LUFS` mastered) + companion `.srt` captions.
- [x] Verified A/V streams via `ffprobe` (`1920×1080`, `30/1 fps`, `48 kHz` stereo, `233.58s`) and packaged all deliverables (Master MP4, `.srt`, 6 `1440×900` screenshots, and `DEVPOST_SUBMISSION.md`) into `demo_assets/SUBMISSION_PACKAGE/`.

> **CHECKPOINT 5 (Final Video Gate):**
> - `EpiCite_Demo_SLAY_HACKS_2026.mp4` plays cleanly in QuickTime/VLC with tight lip-sync, rich sound design, sharp readable UI, and runtime under `3:30`.
> - All 6 `1440×900` screenshots in `demo_assets/screenshots/` are ready to drop into Devpost.
