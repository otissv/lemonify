export enum MetricType {
  Counter = 'counter',
  Gauge = 'gauge',
  Histogram = 'histogram',
}

export type Sample = {
  /** The ending of a histogram's own lines, such as `_bucket`. */
  suffix?: string
  labels: Readonly<Record<string, string>>
  value: number
}

export type Metric = {
  name: string
  help: string
  type: MetricType
  samples: ReadonlyArray<Sample>
}

/** The media type of the text format every Prometheus-compatible program reads. */
export const PROMETHEUS_MEDIA_TYPE = 'text/plain; version=0.0.4; charset=utf-8'

function escaped(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
}

function labelled(labels: Sample['labels']): string {
  const pairs: string[] = []
  for (const [name, value] of Object.entries(labels)) {
    pairs.push(`${name}="${escaped(value)}"`)
  }
  return pairs.length === 0 ? '' : `{${pairs.join(',')}}`
}

/** The metrics in the Prometheus text format. */
export function prometheusText(metrics: ReadonlyArray<Metric>): string {
  const lines: string[] = []
  for (const { name, help, type, samples } of metrics) {
    lines.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`)
    for (const { suffix = '', labels, value } of samples) {
      lines.push(`${name}${suffix}${labelled(labels)} ${value}`)
    }
  }
  return `${lines.join('\n')}\n`
}
