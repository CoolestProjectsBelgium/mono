/**
 * The `?project=<id>` deep link (e.g. from a QR code on a venue slide): the
 * project to open on the list or map. Returns null for anything that is not
 * a single positive integer.
 */
export function parseProjectQuery(value: unknown): number | null {
  const raw = Array.isArray(value) ? value[0] : value
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
    return null
  }
  const id = Number.parseInt(raw, 10)
  return id > 0 ? id : null
}
