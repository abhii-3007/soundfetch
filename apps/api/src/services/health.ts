export interface HealthDependencies {
  database: () => Promise<unknown>
  redis: () => Promise<unknown>
}
export function createHealthService(
  dependencies: HealthDependencies,
  timeout = 2500,
) {
  let draining = false
  return {
    drain() {
      draining = true
    },
    async ready() {
      if (draining) return false
      let timer: NodeJS.Timeout | undefined
      try {
        return await Promise.race([
          Promise.all([dependencies.database(), dependencies.redis()]).then(
            () => !draining,
          ),
          new Promise<false>((resolve) => {
            timer = setTimeout(() => resolve(false), timeout)
          }),
        ])
      } catch {
        return false
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
export type HealthService = ReturnType<typeof createHealthService>
