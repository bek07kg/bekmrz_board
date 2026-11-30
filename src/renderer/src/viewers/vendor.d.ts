// Браузерная сборка mammoth (Word → HTML): у пакета нет типов для этого пути.
declare module 'mammoth/mammoth.browser.js' {
  const mammoth: typeof import('mammoth')
  export default mammoth
}
