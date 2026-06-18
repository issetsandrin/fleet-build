import type { FleetApi } from '@shared/types'

declare global {
  interface Window {
    fleet: FleetApi
  }
}

export {}
