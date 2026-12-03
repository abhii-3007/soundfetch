import { expect, it } from 'vitest'
import { readWorkerConfig } from '../apps/worker/src/config.js'

it('accepts complete local worker configuration', () => {
  expect(
    readWorkerConfig({
      DATABASE_URL: 'postgresql://localhost/soundfetch',
      REDIS_URL: 'redis://localhost:6379',
      S3_REGION: 'us-east-1',
      S3_BUCKET: 'soundfetch-local',
    }).FFMPEG_PATH,
  ).toBe('ffmpeg')
})

it('reports invalid configuration without echoing its values', () => {
  const invalidValue = 'sensitive-input'
  expect(() => readWorkerConfig({ DATABASE_URL: invalidValue })).toThrow(
    /^Invalid worker configuration: DATABASE_URL, REDIS_URL, S3_REGION, S3_BUCKET$/,
  )
})
