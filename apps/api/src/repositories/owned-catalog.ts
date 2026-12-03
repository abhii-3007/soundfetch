import type { Track } from '@soundfetch/shared'
import type {
  PrismaClient,
  CatalogTrack,
  AudioSource,
  SourceLicense,
  RightsRevocation,
  Prisma,
} from '../generated/prisma/client.js'
import type { OwnedCatalog, OwnedAsset } from '../providers/owned-audio.js'

function trackView(row: CatalogTrack): Track {
  const id = 'owned_' + row.id
  return {
    id,
    provider: 'owned',
    providerTrackId: row.id,
    title: row.title,
    artist: row.artist,
    featuredArtists: [],
    album: null,
    artwork: null,
    durationMs: row.durationMs,
    version: row.recordingVersion,
    isrc: row.isrc,
    releaseDate: null,
    sourceUrl: '/api/v1/tracks/' + id,
    attribution: 'SoundFetch licensed catalog',
  }
}
type AssetRow = AudioSource & {
  licenses: SourceLicense[]
  revocations: RightsRevocation[]
}
function assetView(asset: AssetRow, track: CatalogTrack): OwnedAsset {
  return {
    id: asset.id,
    filename: asset.providerAssetId,
    track: trackView(track),
    licenses: asset.licenses.map((license) => ({
      id: license.id,
      reference: license.licenseReference,
      provenance: license.provenanceReference,
      territories: license.territories,
      download: license.permitsDownload,
      preview: license.permitsPreview,
      transcoding: license.permitsTranscode,
      revoked: asset.revocations.some(
        (event) => event.licenseId === null || event.licenseId === license.id,
      ),
    })),
  }
}
function rights(now: Date) {
  return {
    licenses: {
      where: {
        validFrom: { lte: now },
        validUntil: { gt: now },
        reviewedAt: { lte: now },
      },
    },
    revocations: { where: { effectiveAt: { lte: now } } },
  } satisfies Prisma.AudioSourceInclude
}
export function createOwnedRepository(db: PrismaClient): OwnedCatalog {
  return {
    async search(query, { offset, limit }) {
      const where: Prisma.CatalogTrackWhereInput = {
        provider: 'owned',
        AND: [
          ...(query.text
            ? [
                {
                  OR: [
                    {
                      title: {
                        contains: query.text,
                        mode: 'insensitive' as const,
                      },
                    },
                    {
                      artist: {
                        contains: query.text,
                        mode: 'insensitive' as const,
                      },
                    },
                  ],
                },
              ]
            : []),
          ...(query.title
            ? [
                {
                  title: {
                    contains: query.title,
                    mode: 'insensitive' as const,
                  },
                },
              ]
            : []),
          ...(query.artist
            ? [
                {
                  artist: {
                    contains: query.artist,
                    mode: 'insensitive' as const,
                  },
                },
              ]
            : []),
        ],
      }
      const rows = await db.catalogTrack.findMany({
        where,
        skip: offset,
        take: limit,
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        include: {
          sources: {
            where: { provider: 'owned' },
            orderBy: { id: 'asc' },
            take: 8,
            include: rights(new Date()),
          },
        },
      })
      return {
        tracks: rows.map(trackView),
        assets: rows.flatMap((row) =>
          row.sources.map((asset) => assetView(asset, row)),
        ),
      }
    },
    async track(id) {
      const row = await db.catalogTrack.findFirst({
        where: { id, provider: 'owned' },
      })
      return row ? trackView(row) : null
    },
    async asset(id) {
      const row = await db.audioSource.findFirst({
        where: { id, provider: 'owned', track: { provider: 'owned' } },
        include: { track: true, ...rights(new Date()) },
      })
      return row ? assetView(row, row.track) : null
    },
  }
}
