/// <reference types="vite/client" />
import type { SpiderApi } from '@shared/api'

declare global {
  interface Window {
    api: SpiderApi
  }
}

export {}
