# SignalCheck

**A fast, privacy-first data quality inspector for wearable and motion-sensor CSV recordings — from smartphones, smartwatches, IMUs, or any logging device.**

[![CI](https://github.com/BemnetMussa/SignalCheck/actions/workflows/ci.yml/badge.svg)](https://github.com/BemnetMussa/SignalCheck/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-slate.svg)](./LICENSE)
[![Processing: 100% Local](https://img.shields.io/badge/Processing-100%25%20local%20in%20browser-059669.svg)](#privacy-guarantee)

Drop a CSV file, confirm the timestamp column and sensor channels, and immediately see whether your recording is usable for analysis or machine learning — **no scripts, no install, and zero data uploads.**

**Live app (zero install):** https://bemnetmussa.github.io/SignalCheck/ *(enable GitHub Pages in repo Settings → Pages → Source: GitHub Actions if not yet live)*

---

## Why SignalCheck?

Collecting accelerometer, gyroscope, or motion-sensor data from **smartphones, wearables, or embedded devices** often produces silently broken recordings: dropped intervals, jittery OS timestamps, frozen sensors, duplicate rows, or extreme spikes. Finding out *after* building a pipeline or training a model wastes hours.

SignalCheck sits right before your analysis pipeline as a **10-second pre-flight check**:

- **Device-agnostic CSVs** — works with smartphone sensor loggers, wearable exports, and generic IMU CSVs as long as there is a timestamp column and numeric signal channels.
- **No programming required** — built for researchers, students, and ML engineers alike.
- **Non-destructive** — inspects your recording without modifying or overwriting your original file.
- **Transparent findings** — no black-box quality scores; every finding explains *what* happened, *why* it matters, and the exact rule/threshold used.

## Privacy Guarantee

All CSV parsing, timestamp detection, quality checks, interactive plotting, and HTML report generation run **100% locally in your browser**.

There is no backend server, no database, and no telemetry. Your participant or device recordings never leave your machine — you can verify zero outbound requests after page load in your browser's DevTools Network tab.

---

## What It Checks

| Category | Check | Method | Why It Matters |
|---|---|---|---|
| **Completeness** | Missing & invalid values | Strict finite-number parsing (empty, `NaN`, `Infinity`, text) + unparseable timestamp check | Prevents NaN propagation and broken filters/FFTs |
| **Timing & Sampling** | Unordered timestamps | Checks raw row order (`curr < prev`) | Out-of-order rows corrupt derivatives, windows, and resampling |
| **Timing & Sampling** | Duplicate timestamps | Counts `Δt = 0` pairs on sorted timeline | Signals logging glitches/retransmits and biases rate estimates |
| **Timing & Sampling** | Missing intervals (gaps) | Flags `Δt > gapFactor × expectedPeriod` (default `2.5×`) | Breaks continuous-time assumptions in sliding windows |
| **Timing & Sampling** | Sampling rate & jitter | Compares median rate against optional expected Hz + non-gap CV | Detects mismatched rates and irregular phone OS scheduling |
| **Signal Stability** | Flatlined channels | Flags `N+` consecutive samples within `±epsilon` of anchor (preset-aware; default `10`, `±1e-6`) | Catches frozen sensor buffers, saturation, or repeated cached reads |
| **Spike Candidates** | Extreme values | Robust Modified Z-score via MAD (`0.6745 × (x − median) / MAD`, default `|Mz| > 6`, guarded for `MAD = 0`) | Highlights glitches or high-impact events for human review |
| **Range Bounds** *(optional)* | Out-of-range values | Checks finite values against user/preset min & max bounds (e.g., `30–220 bpm` for heart rate) | Catches sentinel dropouts (`0`, `-1`), encoding glitches, or wrong units |

> **Note on unordered data:** When backwards timestamps are detected, SignalCheck reports them on the raw file order, then runs gap, flatline, and spike checks on an in-memory chronologically sorted view (your CSV is never mutated) and explicitly discloses that in the finding.

---

## Key Features

- **Automatic timestamp detection:** ISO 8601 date/time, Unix epoch (ms / s), and monotonic elapsed seconds — always overridable.
- **Raw CSV preview:** Collapsible 5-row preview table with `time` / `channel` tags so you can confirm column mapping before trusting results.
- **Synchronized interactive charts (`uPlot`):** Stacked per-channel plots with live hover readouts (`value @ timestamp`), drag-to-zoom, and **Reset zoom**.
- **Visual defect overlays:** Highlights gaps, flatlines, missing values, spike candidates, duplicate timestamps, and unordered timestamps directly on the signal — click any finding badge to jump and zoom right to that region.
- **Configurable thresholds:** Adjust gap factor, jitter CV, flatline minimum run/epsilon, and spike threshold with instant re-inspection.
- **Standalone HTML report export:** Download a clean, self-contained, printable report summarizing metadata, sampling stats, and all findings.

---

## Sample Data

Three deterministic CSVs are included so you can try SignalCheck immediately (either via the built-in demo buttons in the app or by uploading the files from `sample-data/`):

- [`sample-data/messy-accel-50hz.csv`](./sample-data/messy-accel-50hz.csv) — 2,003-row 50 Hz 3-axis accelerometer recording with missing values, `NaN`/`ERR` entries, duplicate & unordered timestamps, a 2.4 s gap, sampling jitter, a flatline on `acc_z`, and extreme spikes.
- [`sample-data/messy-heart-rate-1hz.csv`](./sample-data/messy-heart-rate-1hz.csv) — 600-row 1 Hz wearable heart-rate & skin temperature recording showing a normal short plateau (ignored by the **Heart rate / Biometrics** preset), a 75 s frozen reading, a 25 s gap, missing values, and out-of-range values (`0`, `248`).
- [`sample-data/clean-accel-50hz.csv`](./sample-data/clean-accel-50hz.csv) — 1,500-row clean reference recording.

---

## Quickstart

**Requirements:** Node.js 20+ and npm.

```bash
git clone https://github.com/BemnetMussa/SignalCheck.git
cd SignalCheck
npm install
npm run dev
```

Open the local URL printed by Vite and click **Messy demo (with defects)** — or drop any sensor CSV from your phone, wearable, or IMU.

### Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the local Vite dev server |
| `npm run typecheck` | Run strict TypeScript checking (`tsc --noEmit`) |
| `npm run test:run` | Run Vitest unit tests |
| `npm run build` | Build the static production bundle into `dist/` |

---

## Where SignalCheck Fits (Prior Art)

SignalCheck builds on ideas from established research and engineering tools, focusing specifically on fast, zero-setup browser inspection for CSV recordings:

- **[SaQC](https://github.com/Helmholtz-UFZ/saqc)** — powerful Python framework for automated environmental QC pipelines and non-destructive flagging.
- **[GGIR](https://wadpac.github.io/GGIR/)** — R gold standard for multi-day raw wrist-worn accelerometry (non-wear, clipping, auto-calibration).
- **[TsQuality](https://thssdb.github.io/TsQuality/)** — IoT time-series quality measurement built around Apache IoTDB / Spark.

Use SignalCheck when you want a **quick, private, visual check on a sensor CSV** before committing to a full pipeline.

---

## Scope & Current Limitations

- CSV input only (recommended under ~30 MB on the main browser thread; larger files trigger a non-blocking warning).
- Inspection only — does not automatically clean, impute, resample, or export modified CSVs.
- Designed for pre-flight QA, not multi-day actigraphy wear-time/calibration scoring.

### Project Structure

```text
sample-data/                    # Clean & messy 50 Hz accelerometer CSV fixtures
src/
├── app.tsx                     # Thin layout orchestrator
├── core/                       # Pure TypeScript (zero React imports)
│   ├── types.ts
│   ├── csv-parser.ts           # PapaParse wrapper + column profiling
│   ├── timestamp.ts            # Format detection & parsing
│   ├── sample-data.ts          # Deterministic demo dataset generators
│   ├── run-inspection.ts       # Check orchestrator -> InspectionReport
│   ├── report-html.ts          # Standalone HTML report generator
│   └── checks/
│       ├── missing-values.ts
│       ├── timestamps.ts
│       ├── flatlines.ts
│       └── spikes.ts
├── features/
│   ├── upload/                 # Drag-and-drop CSV upload + demo buttons
│   ├── configure/              # Column/format selectors, preview, thresholds
│   ├── charts/                 # Synchronized uPlot charts + defect overlays
│   └── findings/               # Summary cards + expandable findings
└── shared/
    └── format.ts               # Duration, Hz, byte, percentage formatters
tests/                          # Vitest unit tests for core modules
```

---

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) for local setup, architecture guidelines, and how to add a new pure-TypeScript quality check.

## License

[MIT](./LICENSE)
