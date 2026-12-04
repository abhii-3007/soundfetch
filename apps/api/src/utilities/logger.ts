export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[TRUNCATED]'
  if (value instanceof Error) return '[REDACTED_ERROR]'
  if (typeof value === 'string')
    return value
      .replace(/(?:https?|postgres(?:ql)?|rediss?):\/\/\S+/gi, '[REDACTED_URL]')
      .replace(/\b(?:Bearer|Basic)\s+\S+/gi, '[REDACTED]')
      .replace(
        /(?:__Host-)?soundfetch_session=[^;\s,]*/gi,
        'session=[REDACTED]',
      )
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        /password|secret|token|authorization|cookie|credential|api.?key|access.?key|session.?id|signature|url|body|query|stack|error|message/i.test(
          k,
        )
          ? '[REDACTED]'
          : redact(v, depth + 1),
      ]),
    )
  return value
}
export function createLogger(
  write: (line: string) => void = (line) => {
    process.stdout.write(line + '\n')
  },
) {
  return (
    level: 'info' | 'error',
    event: string,
    fields: Record<string, unknown> = {},
  ) =>
    write(
      JSON.stringify({
        ...(redact(fields) as object),
        time: new Date().toISOString(),
        level,
        event,
      }),
    )
}
export const log = createLogger()
