import { createApp } from './app.js'
import { readApiConfig } from './config.js'

const { API_HOST, API_PORT } = readApiConfig(process.env)
const server = createApp().listen(API_PORT, API_HOST, () => {
  console.info(`SoundFetch API listening on ${API_HOST}:${API_PORT}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close((error) => {
      if (error) {
        console.error('API shutdown failed', error)
        process.exitCode = 1
      }
    })
  })
}
