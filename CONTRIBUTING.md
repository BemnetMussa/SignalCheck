# Contributing to SignalCheck

Thanks for helping make sensor data quality inspection simpler and more transparent.

## Local Setup

```bash
npm install
npm run dev
```

Before opening a pull request, make sure these all pass:

```bash
npm run typecheck
npm run test:run
npm run build
```

## Architecture Guidelines

- Keep all parsing and quality-check logic in pure TypeScript under `src/core/` (no React imports).
- Never mutate the user's original CSV data — checks should only inspect and report findings.
- Every finding should explain:
  - What was detected
  - Why it matters
  - The exact detection method/threshold used
- Avoid black-box quality scores.

## Adding a New Check

1. Create a new file under `src/core/checks/<check-name>.ts` returning `Finding[]`.
2. Wire it into `src/core/run-inspection.ts`.
3. Add deterministic unit tests under `tests/checks/`.
4. Keep commits small and focused (e.g., `feat: detect clipping near sensor bounds`).
