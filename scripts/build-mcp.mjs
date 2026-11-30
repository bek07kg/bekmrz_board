// Пересобрать только MCP-сервер (src/mcp/server.ts → out/main/mcp.js) — без пересборки всей программы.
// Те же настройки, что у плагина spider:mcp-server в electron.vite.config.ts.  Запуск: npm run build:mcp
import { builtinModules } from 'node:module'
import { resolve } from 'node:path'
import { build } from 'vite'

await build({
  configFile: false,
  logLevel: 'warn',
  ssr: { noExternal: true },
  build: {
    ssr: true,
    outDir: resolve('out/main'),
    emptyOutDir: false,
    target: 'node22',
    minify: false,
    reportCompressedSize: false,
    rolldownOptions: {
      input: { mcp: resolve('src/mcp/server.ts') },
      external: [/^node:/, ...builtinModules],
      output: { format: 'cjs', entryFileNames: '[name].js' },
    },
  },
})
console.log('out/main/mcp.js собран')
