export const SAMPLE_RATE = 0.25;

export function pickSample(random: number): boolean {
  return random >= 0 && random < SAMPLE_RATE;
}

export function shouldMeasure(input: {
  sampled: boolean;
  saveData: boolean;
  online: boolean;
  hasBeacon: boolean;
}): boolean {
  return input.sampled && !input.saveData && input.online && input.hasBeacon;
}
