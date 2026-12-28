export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Converts a perceptual slider position [0..1] to linear HTMLMediaElement.volume [0..1].
 * Quadratic curve (x^2) gives fine control in the quiet 0-25% range.
 */
export function sliderToVolume(sliderValue: number, logarithmic: boolean): number {
  const clamped = clamp01(sliderValue);
  return logarithmic ? clamped * clamped : clamped;
}

/**
 * Inverse of sliderToVolume: maps HTMLMediaElement.volume [0..1] back to slider position [0..1].
 */
export function volumeToSlider(volume: number, logarithmic: boolean): number {
  const clamped = clamp01(volume);
  return logarithmic ? Math.sqrt(clamped) : clamped;
}

/**
 * Applies a perceptual step delta (e.g. +0.05 or -0.05) to the current volume.
 */
export function stepPerceptualVolume(
  currentVolume: number,
  deltaSlider: number,
  logarithmic: boolean,
): { slider: number; volume: number; percent: number } {
  const currentSlider = volumeToSlider(currentVolume, logarithmic);
  const nextSlider = clamp01(Math.round((currentSlider + deltaSlider) * 100) / 100);
  const nextVolume = sliderToVolume(nextSlider, logarithmic);
  return {
    slider: nextSlider,
    volume: nextVolume,
    percent: Math.round(nextSlider * 100),
  };
}
