import { formatDuration } from '../../shared/format';
import type {
  Finding,
  InspectionConfig,
  PreparedSeries,
  RegionHighlight,
} from '../types';

export function checkFlatlines(
  series: PreparedSeries,
  config: InspectionConfig,
): Finding[] {
  const findings: Finding[] = [];
  const { flatlineMinSamples, flatlineEpsilon } = config;

  for (const channelName of series.channelNames) {
    const values = series.channels[channelName] ?? [];
    const regions: RegionHighlight[] = [];
    const examples: string[] = [];
    let totalFlatSamples = 0;

    let runStart = -1;
    let anchorValue = 0;

    const flushRun = (endIdx: number) => {
      if (runStart === -1) return;
      const runLength = endIdx - runStart + 1;
      if (runLength >= flatlineMinSamples) {
        totalFlatSamples += runLength;
        const startTimeMs = series.timestampsMs[runStart] ?? 0;
        const endTimeMs = series.timestampsMs[endIdx] ?? startTimeMs;
        const startRow = series.sourceRowNumbers[runStart] ?? runStart + 1;
        const endRow = series.sourceRowNumbers[endIdx] ?? endIdx + 1;
        regions.push({
          kind: 'flatline',
          channel: channelName,
          startTimeMs,
          endTimeMs,
          startRow,
          endRow,
          label: `Flatline: ${runLength} samples (${formatDuration(endTimeMs - startTimeMs)})`,
        });
        if (examples.length < 5) {
          examples.push(
            `Rows ${startRow}–${endRow} (${runLength} samples stuck near ${anchorValue.toFixed(4)})`,
          );
        }
      }
      runStart = -1;
    };

    for (let i = 0; i < values.length; i += 1) {
      const val = values[i];
      if (val === undefined || !Number.isFinite(val)) {
        flushRun(i - 1);
        continue;
      }

      if (runStart === -1) {
        runStart = i;
        anchorValue = val;
      } else if (Math.abs(val - anchorValue) > flatlineEpsilon) {
        flushRun(i - 1);
        runStart = i;
        anchorValue = val;
      }
    }

    flushRun(values.length - 1);

    if (regions.length > 0) {
      findings.push({
        id: `flatline-${channelName}`,
        category: 'stability',
        severity: 'warning',
        title: `Flatlined segment(s) in ${channelName}`,
        channel: channelName,
        count: regions.length,
        summary: `Found ${regions.length} constant segment(s) totaling ${totalFlatSamples} samples where ${channelName} stayed within ±${flatlineEpsilon} for at least ${flatlineMinSamples} consecutive samples.`,
        whyItMatters:
          'Flatlines often indicate a frozen sensor buffer, hardware clipping/saturation, or a device held completely idle with repeated cached values.',
        method: `Scanned consecutive finite values staying within ±${flatlineEpsilon} of the run anchor for ≥ ${flatlineMinSamples} samples.`,
        examples,
        regions,
      });
    }
  }

  if (findings.length === 0) {
    findings.push({
      id: 'stability-pass',
      category: 'stability',
      severity: 'pass',
      title: 'No flatlined channels detected',
      count: 0,
      summary: `No consecutive constant runs of ${flatlineMinSamples}+ samples were found across ${series.channelNames.length} channel(s).`,
      whyItMatters: 'Active signal variation confirms sensors were updating normally.',
      method: `Checked consecutive finite values within ±${flatlineEpsilon} for ≥ ${flatlineMinSamples} samples.`,
      examples: [],
      regions: [],
    });
  }

  return findings;
}
