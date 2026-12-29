import type { Finding, FindingSeverity, ParameterBasis, RegionHighlight } from './types';

export type QcLane = 'observed' | 'heuristic';

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  info: 1,
  warning: 2,
  moderate: 3,
  critical: 4,
};

export interface ProjectedFindingItem {
  id: string;
  ruleId: string;
  findingTitle: string;
  severity: FindingSeverity;
  lane: QcLane;
  region: RegionHighlight;
  startTimeMs: number;
  endTimeMs: number;
  durationMs: number;
  sampleCount: number;
  isWidened: boolean;
}

export interface ProjectedBucket {
  lane: QcLane;
  leftPx: number;
  widthPx: number;
  maxSeverity: FindingSeverity;
  isWidened: boolean;
  /** All underlying findings projected into this pixel marker (never discards lower-severity items). */
  items: ProjectedFindingItem[];
}

export interface TwoLaneProjectionResult {
  observed: ProjectedBucket[];
  heuristic: ProjectedBucket[];
  totalItems: number;
}

/**
 * Classifies regions into Observed (Lane A) vs Heuristic (Lane B).
 * Out-of-range values belong in Observed only when backed by validated/manufacturer/
 * explicit configured bounds; physiological plausibility heuristics belong in Heuristic.
 */
export function classifyRegionLane(
  kind: RegionHighlight['kind'],
  parameterBasis?: ParameterBasis,
): QcLane {
  if (kind === 'spike') {
    return 'heuristic';
  }
  if (kind === 'out-of-range' && parameterBasis === 'heuristic') {
    return 'heuristic';
  }
  return 'observed';
}

function higherSeverity(a: FindingSeverity, b: FindingSeverity): FindingSeverity {
  return SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

export interface ProjectFindingsOptions {
  findings: readonly Finding[];
  viewMinMs: number;
  viewMaxMs: number;
  plotWidthPx: number;
  minMarkerWidthPx?: number;
}

/**
 * Projects all flagged findings/regions into two pixel-bucketed lanes:
 * - Lane A ('observed'): missing, gap, duplicate, unordered, flatline, out-of-range
 * - Lane B ('heuristic'): spike candidates & heuristic warnings
 *
 * Uses max-severity for visual styling while keeping EVERY underlying item accessible.
 * Original timestamps, durations, and row counts are never altered.
 */
export function projectFindingsToPixels(
  options: ProjectFindingsOptions,
): TwoLaneProjectionResult {
  const { findings, viewMinMs, viewMaxMs } = options;
  const plotWidthPx = Math.max(1, Math.floor(options.plotWidthPx));
  const minMarkerWidthPx = Math.max(1, options.minMarkerWidthPx ?? 3);

  const empty: TwoLaneProjectionResult = {
    observed: [],
    heuristic: [],
    totalItems: 0,
  };

  if (viewMaxMs <= viewMinMs || findings.length === 0) return empty;
  const spanMs = viewMaxMs - viewMinMs;

  const rawObserved: { startPx: number; endPx: number; item: ProjectedFindingItem }[] = [];
  const rawHeuristic: { startPx: number; endPx: number; item: ProjectedFindingItem }[] = [];

  for (const finding of findings) {
    if (finding.status !== 'flagged' || finding.regions.length === 0) continue;

    for (let i = 0; i < finding.regions.length; i += 1) {
      const region = finding.regions[i]!;
      if (region.endTimeMs < viewMinMs || region.startTimeMs > viewMaxMs) continue;

      const lane = classifyRegionLane(region.kind, finding.parameterBasis);
      const clippedStart = Math.max(viewMinMs, region.startTimeMs);
      const clippedEnd = Math.min(viewMaxMs, Math.max(region.startTimeMs, region.endTimeMs));
      const trueLeftPx = ((clippedStart - viewMinMs) / spanMs) * plotWidthPx;
      const trueRightPx = ((clippedEnd - viewMinMs) / spanMs) * plotWidthPx;
      const trueWidthPx = Math.max(0, trueRightPx - trueLeftPx);
      const isWidened = trueWidthPx < minMarkerWidthPx;

      const startPx = isWidened
        ? Math.max(0, Math.min(plotWidthPx - minMarkerWidthPx, trueLeftPx - minMarkerWidthPx / 2))
        : trueLeftPx;
      const endPx = isWidened
        ? Math.min(plotWidthPx, startPx + minMarkerWidthPx)
        : trueRightPx;

      const item: ProjectedFindingItem = {
        id: `${finding.id}-${region.startRow}-${i}`,
        ruleId: finding.ruleId,
        findingTitle: finding.title,
        severity: finding.severity,
        lane,
        region,
        startTimeMs: region.startTimeMs,
        endTimeMs: region.endTimeMs,
        durationMs: Math.max(0, region.endTimeMs - region.startTimeMs),
        sampleCount: Math.max(1, region.endRow - region.startRow + 1),
        isWidened,
      };

      if (lane === 'observed') {
        rawObserved.push({ startPx, endPx, item });
      } else {
        rawHeuristic.push({ startPx, endPx, item });
      }
    }
  }

  const mergeLane = (
    lane: QcLane,
    entries: { startPx: number; endPx: number; item: ProjectedFindingItem }[],
  ): ProjectedBucket[] => {
    if (entries.length === 0) return [];
    entries.sort((a, b) => a.startPx - b.startPx);

    const buckets: ProjectedBucket[] = [];
    for (const entry of entries) {
      const prev = buckets[buckets.length - 1];
      const prevEnd = prev ? prev.leftPx + prev.widthPx : -Infinity;
      if (prev && entry.startPx <= prevEnd) {
        const nextEnd = Math.max(prevEnd, entry.endPx);
        prev.widthPx = nextEnd - prev.leftPx;
        prev.maxSeverity = higherSeverity(prev.maxSeverity, entry.item.severity);
        prev.isWidened = prev.isWidened || entry.item.isWidened;
        prev.items.push(entry.item);
      } else {
        buckets.push({
          lane,
          leftPx: entry.startPx,
          widthPx: Math.max(minMarkerWidthPx, entry.endPx - entry.startPx),
          maxSeverity: entry.item.severity,
          isWidened: entry.item.isWidened,
          items: [entry.item],
        });
      }
    }
    return buckets;
  };

  const observed = mergeLane('observed', rawObserved);
  const heuristic = mergeLane('heuristic', rawHeuristic);

  return {
    observed,
    heuristic,
    totalItems: rawObserved.length + rawHeuristic.length,
  };
}
