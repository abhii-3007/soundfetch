import { readWorkerConfig } from './config.js'

readWorkerConfig(process.env)
console.info('SoundFetch worker configuration is valid.')
