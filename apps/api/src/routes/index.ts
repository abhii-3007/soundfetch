import { Router } from 'express'
import { health, readiness } from '../controllers/health.js'
import type { HealthService } from '../services/health.js'
export function apiRoutes(service: HealthService) {
  const router = Router()
  router.get('/health', health)
  router.get('/ready', readiness(service))
  return router
}
