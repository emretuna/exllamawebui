export interface StatusSample {
  t: number
  gen: number
  pre: number
}

const MAX_SAMPLES = 300

/**
 * Append a status sample, capped to the newest `max`. A counter going backwards
 * means the backend restarted: drop the history instead of drawing negative rates.
 */
export function appendStatusSample(
  prev: readonly StatusSample[],
  sample: StatusSample,
  max = MAX_SAMPLES,
): StatusSample[] {
  const last = prev[prev.length - 1]
  const restarted = last !== undefined && (sample.gen < last.gen || sample.pre < last.pre)
  return [...(restarted ? [] : prev), sample].slice(-max)
}

/**
 * Tokens per second between consecutive samples. Never negative: a counter
 * reset or a non-increasing timestamp yields 0 for that segment.
 */
export function throughputSeries(samples: readonly StatusSample[]): { gen: number[]; pre: number[] } {
  const gen: number[] = []
  const pre: number[] = []
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i].t - samples[i - 1].t) / 1000
    const dGen = samples[i].gen - samples[i - 1].gen
    const dPre = samples[i].pre - samples[i - 1].pre
    gen.push(dt > 0 && dGen >= 0 ? dGen / dt : 0)
    pre.push(dt > 0 && dPre >= 0 ? dPre / dt : 0)
  }
  return { gen, pre }
}
