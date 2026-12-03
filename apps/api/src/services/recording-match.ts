import type { MatchCategory, Track } from '@soundfetch/shared'
export interface MatchThresholds {
  high: number
  possible: number
}
export const defaultMatchThresholds: MatchThresholds = {
  high: 88,
  possible: 56,
}

function normalize(value: string) {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}
const variants = [
  /\bcover\b/,
  /\bkaraoke\b/,
  /\b(?:remix|rework)\b/,
  /\blive\b/,
  /\b(?:sped up|speed up|nightcore)\b/,
  /\bacoustic\b/,
  /\b(?:slowed|instrumental|demo|remaster(?:ed)?)\b/,
]
function versionSignature(track: Track) {
  const description = normalize(
    [
      track.version,
      ...Array.from(
        track.title.matchAll(/[([]([^\])]+)[\])]|\s[-–—]\s(.+)$/g),
        (match) => match[1] ?? match[2],
      ),
    ]
      .filter(Boolean)
      .join(' '),
  )
  return variants.map((pattern) => pattern.test(description)).join(',')
}
export function matchRecording(
  reference: Track,
  candidate: Track,
  thresholds = defaultMatchThresholds,
): { category: MatchCategory; score: number } {
  const different = { category: 'unrelated' as const, score: 0 }
  if (
    normalize(reference.title) !== normalize(candidate.title) ||
    normalize(reference.artist) !== normalize(candidate.artist)
  )
    return different
  if (versionSignature(reference) !== versionSignature(candidate))
    return different
  if (reference.isrc && candidate.isrc && reference.isrc !== candidate.isrc)
    return different
  const sameId = reference.id === candidate.id
  const sameIsrc = !!reference.isrc && reference.isrc === candidate.isrc
  const distance =
    reference.durationMs !== null && candidate.durationMs !== null
      ? Math.abs(reference.durationMs - candidate.durationMs)
      : null
  if (
    distance !== null &&
    distance > Math.max(8000, (reference.durationMs ?? 0) * 0.05)
  )
    return different
  const featured = (track: Track) =>
    track.featuredArtists.map(normalize).sort().join('|')
  const exactCredits = featured(reference) === featured(candidate)
  const exactVersion =
    normalize(reference.version ?? '') === normalize(candidate.version ?? '')
  const sameAlbum =
    !!reference.album &&
    normalize(reference.album) === normalize(candidate.album ?? '')
  const score = Math.min(
    100,
    58 +
      (exactCredits ? 8 : 0) +
      (exactVersion ? 5 : 0) +
      (distance !== null && distance <= 2000 ? 12 : 0) +
      (sameAlbum ? 5 : 0) +
      (sameId || sameIsrc ? 20 : 0),
  )
  const identityConfirmed = (sameId || sameIsrc) && exactCredits && exactVersion
  const category =
    identityConfirmed && score >= thresholds.high
      ? 'high-confidence'
      : score >= thresholds.possible
        ? 'possible'
        : 'unrelated'
  return { category, score }
}
