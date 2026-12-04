import express from 'express'
import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { sendCatalogFile } from '../apps/api/src/utilities/catalog-file.js'
import { errorHandler } from '../apps/api/src/middleware/errors.js'

const fs = vi.hoisted(() => ({ lstat: vi.fn(), open: vi.fn() }))
vi.mock('node:fs/promises', () => fs)

it('does not stream a catalog file if the opened file identity changed', async () => {
  const createReadStream = vi.fn()
  const close = vi.fn()
  fs.lstat.mockResolvedValue({ isFile: () => true, dev: 1, ino: 25 })
  fs.open.mockResolvedValue({
    stat: async () => ({ isFile: () => true, dev: 1, ino: 82, size: 500 }),
    createReadStream,
    close,
  })
  const app = express()
  app.get('/preview', (req, res) =>
    sendCatalogFile(
      req,
      res,
      '/fixture.mp3',
      { mime: 'audio/mpeg', maxBytes: 1024 },
      AbortSignal.timeout(2000),
    ),
  )
  app.use(errorHandler)
  await request(app).get('/preview').expect(404)
  expect(createReadStream).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})
