import type { InspectionConfig, SensorPresetId } from './types';

export interface SensorPreset {
  id: SensorPresetId;
  label: string;
  shortDescription: string;
  thresholds: Pick<
    InspectionConfig,
    | 'gapFactor'
    | 'jitterCvThreshold'
    | 'flatlineMinSamples'
    | 'flatlineEpsilon'
    | 'spikeModifiedZThreshold'
    | 'rangeMin'
    | 'rangeMax'
  >;
}

export const SENSOR_PRESETS: SensorPreset[] = [
  {
    id: 'imu',
    label: 'Motion / IMU',
    shortDescription: 'Accelerometer, gyroscope, magnetometer (typically 25–100+ Hz)',
    thresholds: {
      gapFactor: 2.5,
      jitterCvThreshold: 0.25,
      flatlineMinSamples: 10,
      flatlineEpsilon: 1e-6,
      spikeModifiedZThreshold: 6,
      rangeMin: null,
      rangeMax: null,
    },
  },
  {
    id: 'biometrics',
    label: 'Heart rate / Biometrics',
    shortDescription: 'Slow physiological signals (e.g., 1 Hz HR bpm where short plateaus are normal)',
    thresholds: {
      gapFactor: 2.5,
      jitterCvThreshold: 0.35,
      flatlineMinSamples: 60,
      flatlineEpsilon: 0,
      spikeModifiedZThreshold: 5,
      rangeMin: 30,
      rangeMax: 220,
    },
  },
  {
    id: 'environment',
    label: 'Temperature / Env',
    shortDescription: 'Slow environmental loggers (temperature, humidity, pressure)',
    thresholds: {
      gapFactor: 3,
      jitterCvThreshold: 0.4,
      flatlineMinSamples: 120,
      flatlineEpsilon: 1e-4,
      spikeModifiedZThreshold: 5,
      rangeMin: null,
      rangeMax: null,
    },
  },
  {
    id: 'custom',
    label: 'Custom CSV',
    shortDescription: 'Manually tuned thresholds for any numeric time-series CSV',
    thresholds: {
      gapFactor: 2.5,
      jitterCvThreshold: 0.25,
      flatlineMinSamples: 10,
      flatlineEpsilon: 1e-6,
      spikeModifiedZThreshold: 6,
      rangeMin: null,
      rangeMax: null,
    },
  },
];

export function applySensorPreset(
  config: InspectionConfig,
  presetId: SensorPresetId,
): InspectionConfig {
  const preset = SENSOR_PRESETS.find((p) => p.id === presetId);
  if (!preset) return config;
  return {
    ...config,
    presetId,
    ...preset.thresholds,
  };
}
