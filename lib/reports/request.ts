import { isReportId, type ReportId, type ReportMeta } from './doc'
import { BUCKETS, MAX_RANGE_DAYS, isYmd, londonStamp, rangeDays, ukDate, type Bucket, type DateRange } from './periods'

export type ReportQuery = { report: ReportId; range: DateRange; bucket: Bucket }

/** Validates ?report=&from=&to=&bucket= (or the same keys in a JSON body). */
export function parseReportQuery(q: { report?: unknown; from?: unknown; to?: unknown; bucket?: unknown }): { ok: true; value: ReportQuery } | { ok: false; error: string } {
  if (!isReportId(q.report)) return { ok: false, error: 'Unknown report.' }
  if (!isYmd(q.from) || !isYmd(q.to) || q.from > q.to) return { ok: false, error: 'from and to must be dates (YYYY-MM-DD), from on or before to.' }
  const range = { from: q.from, to: q.to }
  if (rangeDays(range) > MAX_RANGE_DAYS) return { ok: false, error: 'Pick a range of three years or less.' }
  // Day End is one business day by definition.
  if (q.report === 'day_end' && range.from !== range.to) return { ok: false, error: 'Day End covers a single day.' }
  const bucket = (BUCKETS as readonly unknown[]).includes(q.bucket) ? (q.bucket as Bucket) : 'day'
  return { ok: true, value: { report: q.report, range, bucket } }
}

/** The header block every printed and exported report carries. */
export function reportMeta(range: DateRange, preparedBy: string, now = new Date()): ReportMeta {
  return {
    from: range.from, to: range.to,
    rangeLabel: range.from === range.to ? ukDate(range.from) : `${ukDate(range.from)} – ${ukDate(range.to)}`,
    generatedAt: londonStamp(now), preparedBy,
  }
}
