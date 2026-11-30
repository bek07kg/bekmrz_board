import { builtinModules } from 'node:module'
import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import { build as viteBuild, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * MCP-сервер для агентов (src/mcp/server.ts → out/main/mcp.js), см. README «MCP для агентов Claude Code».
 * Собирается отдельным проходом после main (и в build, и в dev): вторым входом того же бандла нельзя — rolldown кладёт
 * свой рантайм в один из входов, и программа при старте подтягивала бы mcp.js (и запускала сервер).
 * Всё (SDK, zod) вшивается в один файл — работает и из app.asar установленной программы.
 */
function mcpServer(): Plugin {
  return {
    name: 'spider:mcp-server',
    apply: 'build',
    // writeBundle, а не closeBundle — срабатывает и при каждой пересборке в `npm run dev`
    async writeBundle() {
      await viteBuild({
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
    },
  }
}

export default defineConfig({
  main: {
    plugins: [mcpServer()],
  },
  preload: {},
  renderer: {
    resolve: {
      alias: { '@shared': resolve('src/shared') },
    },
    plugins: [react(), tailwindcss()],
    // тяжёлые библиотеки просмотрщика файлов — собрать заранее, иначе в режиме разработки
    // первое открытие PDF/3D/Office заставляет Vite пересобрать зависимости и перезагрузить окно
    optimizeDeps: {
      include: [
        'fflate',
        'xlsx',
        'ag-psd',
        'mammoth/mammoth.browser.js',
        'pdfjs-dist',
        'three',
        'three/examples/jsm/controls/OrbitControls.js',
        'three/examples/jsm/environments/RoomEnvironment.js',
        'three/examples/jsm/loaders/3MFLoader.js',
        'three/examples/jsm/loaders/FBXLoader.js',
        'three/examples/jsm/loaders/GLTFLoader.js',
        'three/examples/jsm/loaders/OBJLoader.js',
        'three/examples/jsm/loaders/PLYLoader.js',
        'three/examples/jsm/loaders/STLLoader.js',
      ],
    },
  },
})
