# Research demos: browser experiments and data-quality code

Zekun Sun, Ph.D. · [zekun-sun.github.io](https://zekun-sun.github.io/)

Demo versions of browser-based behavioral experiments I built and ran with
thousands of participants recruited online, plus the R pipeline I use to check
data quality before analysis.

**Live demos:** `https://<your-github-username>.github.io/research-demos/`

| Folder | What it shows | Data type |
|---|---|---|
| [`drawing-task/`](drawing-task/) | Participants watch a novel symbol being written, then copy it with the mouse or trackpad | Hand-movement trajectories (x, y, t) |
| [`speech-task/`](speech-task/) | Participants describe novel shapes out loud | Audio recordings + timing |
| [`data-quality/`](data-quality/) | Predefined exclusion criteria applied automatically in R, with an audit log | Response times + accuracy |

The demos run entirely in the browser. **No data are collected or sent
anywhere**: at the end of each task you can look at and download your own data.

---

## Drawing task (symbol copying)

From a motor-learning study at Yale. Each trial plays an animated demo of a
novel symbol (45 symbols, some shown rotated), then the participant copies it.

- **Movement recording:** uses the Pointer Lock API and raw `movementX/Y`
  values, so the trace isn't affected by cursor acceleration jumps or the screen edge.
  Each sample is stored with a millisecond timestamp relative to the end of the demo.
- **Frame-rate independent playback:** the demo advances by elapsed time, not
  by frames, so it runs at the same speed on 60 Hz and 120 Hz displays.
- **Shape scoring:** each copy is compared with its target using Procrustes
  analysis (paths resampled by arc length, then aligned for position, size and
  rotation). 0 = same shape, 1 = unrelated.
- **Per-trial quality flags:** too few samples, movement too short, trace
  mostly outside the drawing box, or shape unrelated to the target.

## Speech task (shape description)

From a study of how verbal description length reflects visual complexity
(Sun & Firestone, 2022, *JEP: General*). Participants described each shape so
that someone else could draw it; recordings were later transcribed with
speech-to-text and analyzed with word embeddings.

- **Recording:** `MediaRecorder` with a codec chosen for the browser
  (WebM/Opus in Chrome and Firefox, MP4 in Safari), auto-stop at 60 s, and re-record before accepting.
- **Microphone check:** a live input-level meter before the task starts.
- **Timing:** shape onset, latency to start speaking, recording duration and
  number of attempts are logged on every trial.
- **Per-trial quality flags:** recording too short, likely silent (RMS
  loudness computed from the decoded audio), long latency, or hit the time limit.
- *Demo note:* shapes are generated on the fly; the study used a fixed set of 160 polygon images.

## Data-quality pipeline (R)

[`data-quality/`](data-quality/) is an analysis for a change-detection
(visual working memory) experiment, restructured as reusable functions and
run on **simulated** data.

```
data-quality/
├── R/quality_checks.R    # validation, participant/trial checks, audit log, analysis helpers
├── simulate_data.R       # fake data with planted problem participants
├── analysis.Rmd          # runs the pipeline and the analysis
├── report.html           # rendered report
├── data/                 # simulated raw data
└── output/               # clean data, participant flags, exclusion log
```

Steps:
1. **Validate** structure: required columns, binary accuracy, missing or negative RTs, duplicate rows.
2. **Participant checks** (criteria fixed in advance): accuracy < 85% on the
   easiest condition, or > 20% of responses faster than 200 ms.
3. **Trial checks:** responses faster than 200 ms are removed.
4. **Audit trail:** participant and trial counts at each step, plus every
   participant's check values and exclusion reason, written to CSV.

In practice I write these checks for each study's data type and design;
this folder shows the pattern on one example.

Run it:
```bash
cd data-quality
Rscript simulate_data.R
Rscript -e 'rmarkdown::render("analysis.Rmd", output_file = "report.html")'
```
Requires R with `dplyr`, `tidyr`, `ggplot2` and `rmarkdown`.

---

## Running the demos locally

The drawing task loads its symbol files with `fetch`, which browsers block for
pages opened directly from disk. Start a local server from the repo folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

The microphone works on `localhost` and on HTTPS sites such as GitHub Pages.

## What changed from the original study code

- Removed everything tied to the live studies: recruitment-platform redirects and
  completion codes, server upload endpoints, participant-ID capture, and server-side scripts.
- Rewrote both tasks in modern JavaScript without jQuery. The speech task uses
  `MediaRecorder` in place of a deprecated `ScriptProcessorNode` recorder.
- Loaded each symbol file once, in parallel (the original fetched them one at a time, once per trial).
- Added in-browser quality flags and a results screen with downloadable JSON.
- Replaced `plyr` with `dplyr`, moved the exclusion logic into tested functions,
  added an exclusion log, and fixed a denominator error in one capacity-estimate variant.
