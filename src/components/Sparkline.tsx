const WIDTH = 300
const HEIGHT = 80

function toPoints(series: number[], max: number): string {
  if (series.length === 0) return ''
  if (series.length === 1) return `0,${HEIGHT} ${WIDTH},${HEIGHT}`
  return series
    .map((v, i) => {
      const x = (i / (series.length - 1)) * WIDTH
      const y = max > 0 ? HEIGHT - (Math.max(0, v) / max) * (HEIGHT - 4) - 2 : HEIGHT - 2
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

export default function Sparkline({ series }: { series: { gen: number[]; pre: number[] } }) {
  const max = Math.max(0, ...series.gen, ...series.pre)
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" className="h-20 w-full" role="img" aria-label="Throughput history">
      <polyline fill="none" stroke="var(--c1)" strokeWidth="1.5" points={toPoints(series.gen, max)} />
      <polyline fill="none" stroke="var(--c2)" strokeWidth="1.5" points={toPoints(series.pre, max)} />
    </svg>
  )
}
