import { describe, expect, it } from 'vitest';
import {
  sliderToVolume,
  stepPerceptualVolume,
  volumeToSlider,
} from '@/features/volume/volume';

describe('volume perceptual curve', () => {
  it('maps slider to quadratic volume when logarithmic is enabled', () => {
    expect(sliderToVolume(0, true)).toBe(0);
    expect(sliderToVolume(0.5, true)).toBeCloseTo(0.25, 5);
    expect(sliderToVolume(1, true)).toBe(1);
  });

  it('inverts volume back to slider position accurately', () => {
    expect(volumeToSlider(0.25, true)).toBeCloseTo(0.5, 5);
    expect(volumeToSlider(0.04, true)).toBeCloseTo(0.2, 5);
    expect(volumeToSlider(0.5, false)).toBeCloseTo(0.5, 5);
  });

  it('steps perceptual volume and clamps to [0, 1]', () => {
    const up = stepPerceptualVolume(0.25, 0.05, true);
    expect(up.percent).toBe(55);
    expect(up.volume).toBeCloseTo(0.55 * 0.55, 5);

    const clampedLow = stepPerceptualVolume(0.01, -0.5, true);
    expect(clampedLow.percent).toBe(0);
    expect(clampedLow.volume).toBe(0);

    const clampedHigh = stepPerceptualVolume(0.95, 0.5, true);
    expect(clampedHigh.percent).toBe(100);
    expect(clampedHigh.volume).toBe(1);
  });
});
