import type { SpiderApi } from '@shared/api'

/** Вызов метода программы: `await rpc('nodes.create', {...})`. */
export const rpc: SpiderApi['invoke'] = (method, ...args) => window.api.invoke(method, ...args)
