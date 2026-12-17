import { describe, expect, it } from 'vitest'
import { appendStatusSample, throughputSeries } from './statusSamples'

describe('appendStatusSample', () => {
  it('appends and caps to the newest samples', () => {
    const out = appendStatusSample(
      [
        { t: 1, gen: 10, pre: 1 },
        { t: 2, gen: 20, pre: 2 },
      ],
      { t: 3, gen: 30, pre: 3 },
      2,
    )
    expect(out).toEqual([
      { t: 2, gen: 20, pre: 2 },
      { t: 3, gen: 30, pre: 3 },
    ])
  })
  it('drops history when a counter goes backwards (backend restart)', () => {
    const out = appendStatusSample(
      [
        { t: 1, gen: 900, pre: 500 },
        { t: 2, gen: 950, pre: 520 },
      ],
      { t: 3, gen: 3, pre: 1 },
    )
    expect(out).toEqual([{ t: 3, gen: 3, pre: 1 }])
  })
})

describe('throughputSeries', () => {
  it('computes tokens per second per segment', () => {
    const { gen, pre } = throughputSeries([
      { t: 1000, gen: 10, pre: 0 },
      { t: 2000, gen: 30, pre: 100 },
    ])
    expect(gen).toEqual([20])
    expect(pre).toEqual([100])
  })
  it('never yields negative or infinite rates', () => {
    const { gen, pre } = throughputSeries([
      { t: 1000, gen: 30, pre: 30 },
      { t: 1000, gen: 30, pre: 30 }, // same timestamp
      { t: 1500, gen: 10, pre: 60 }, // counter glitch backwards
    ])
    expect(gen).toEqual([0, 0])
    expect(pre).toEqual([0, 60])
    for (const v of [...gen, ...pre]) expect(Number.isFinite(v) && v >= 0).toBe(true)
  })
  it('is empty for fewer than two samples', () => {
    expect(throughputSeries([])).toEqual({ gen: [], pre: [] })
    expect(throughputSeries([{ t: 1, gen: 1, pre: 1 }])).toEqual({ gen: [], pre: [] })
  })
})
