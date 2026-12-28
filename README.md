# SignalCheck

**Privacy-first, browser-based data quality inspector for wearable and motion-sensor CSV files.**

Drop in a sensor CSV, confirm the timestamp column and channels, and immediately see whether the recording is usable — without writing scripts, installing Python packages, or uploading participant data to a server.

## Privacy Guarantee

All CSV parsing, quality checks, plotting, and HTML report generation run **100% locally in your browser**. No backend exists, and no file bytes leave your device.

## What It Checks

Every check is non-destructive (your original CSV is never modified) and transparent — no black-box quality score:

- **Completeness:** Missing/empty, `NaN`, `Infinity`, or non-numeric channel values and invalid timestamps.
- **Timing & Sampling:** Unordered (backwards) timestamps (checked on raw row order), duplicate timestamps, missing time intervals (gaps), observed vs. expected sampling rate, and non-gap interval jitter (CV).
- **Signal Stability:** Flatlined or constant runs where a channel stays within `±epsilon` for at least `N` consecutive samples.
- **Spike Candidates:** Robust outlier detection using **Modified Z-score** based on Median Absolute Deviation (MAD), guarded against `MAD = 0`.

When unordered timestamps are detected, gap/flatline/spike checks run on a chronologically sorted view in memory and explicitly disclose that in the finding.

## Quickstart

```bash
npm install
npm run dev
```

Open the local URL printed by Vite and click **Messy demo (with defects)** to explore the UI immediately, or drop your own CSV file.

## Scripts

- `npm run dev` — start the Vite dev server
- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm run test:run` — run Vitest unit tests
- `npm run build` — build static production bundle into `dist/`

## Project Structure

```text
src/
├── app.tsx                       # Thin layout orchestrator
├── core/                         # Pure TypeScript (zero React imports)
│   ├── types.ts
│   ├── csv-parser.ts             # PapaParse wrapper + column profiling
│   ├── timestamp.ts              # ISO / Unix ms / Unix s / elapsed s detection
│   ├── sample-data.ts            # Deterministic 50 Hz demo datasets
│   ├── run-inspection.ts         # Orchestrates checks -> InspectionReport
│   ├── report-html.ts            # Standalone HTML report generator
│   └── checks/
│       ├── missing-values.ts
│       ├── timestamps.ts
│       ├── flatlines.ts
│       └── spikes.ts
├── features/
│   ├── upload/                   # Drag-and-drop CSV upload + demo buttons
│   ├── configure/                # Column/format selectors + thresholds drawer
│   ├── charts/                   # Synchronized uPlot plots + anomaly overlays
│   └── findings/                 # Summary cards + expandable findings
└── shared/
    └── format.ts                 # Duration, Hz, byte, percentage formatters
```

## Limitations (MVP)

- CSV files only (best under ~30 MB on the main thread).
- Inspection only — does not auto-clean, resample, or export modified CSVs.
- Designed for quick pre-flight checks, not replacing specialized multi-day actigraphy pipelines (e.g., GGIR) or large-scale automated QC frameworks (e.g., SaQC).

## Post-MVP Ideas

- Web Worker parsing for very large (100 MB+) CSV files.
- Batch inspection across multiple participant recordings.
- Domain presets (e.g., 50 Hz smartphone IMU, 100 Hz wrist accelerometer, clipping thresholds).

## License

MIT
