# Spider

Программа для ПК (Windows / macOS) для ведения проектов и задач — модуль будущей CRM.
Все данные хранятся **только локально**, в файле SQLite на компьютере. Без облака, без входа.

## Стек
- **Electron 45** — окно программы (внутри Node 24 + Chromium)
- **React 19 + TypeScript + Tailwind 4**, сборка — **electron-vite**
- **SQLite** — встроенный модуль `node:sqlite` (без нативных зависимостей → не нужна компиляция ни на Windows, ни на Mac)

## Команды
| Команда | Что делает |
|---|---|
| `npm install` | установить зависимости |
| `npm run dev` | запуск в режиме разработки (горячая перезагрузка, **DEV-база**) |
| `npm run build` | проверка типов + сборка в `out/` |
| `npm start` | запуск собранной версии |
| `npm run dist:win` | установщик `.exe` в `release/` |
| `npm run dist:mac` | `.dmg` (запускать на Mac) |

## Где лежат данные
- **Windows:** `D:\spider_db\` (на диске C мало места; если диска D нет — `Документы/Spider/`).
  Старая папка `D:\bekmrz_db\` и файлы `bekmrz*.db` при первом запуске сами переименовываются в новые
- **macOS:** `Документы/Spider/`

- `spider.db` — рабочая база (установленная программа)
- `spider-dev.db` — база для разработки (`npm run dev`), рабочие данные не трогает
- `files/` (`files-dev/` у dev-версии) — прикреплённые файлы, фото и видео; в базе только их описание.
  Удалённые лежат в `files/.trash` ещё 15 дней (столько же, сколько автокопии базы)
- `app-icon.png` — свой значок программы (если выбран)
- `backups/` — автокопии базы (14 последних) и копии перед импортом

**Перенос на другой компьютер:** «Данные» → «Сохранить всё в файл» даёт один `.spider` — архив «база + все файлы».
На другом компьютере (Windows/macOS/Linux): «Загрузить из файла». Старые `.spider` (голая база) тоже читаются.

## Структура
```
src/
  main/       — процесс программы: окно, база, доступ к диску
    db.ts     — открытие базы и миграции схемы (PRAGMA user_version)
  mcp/        — MCP-сервер для агентов Claude Code (без Electron, своя работа с базой)
  preload/    — безопасный мост: выставляет window.api в интерфейс
  shared/     — общий контракт API между main и интерфейсом
  renderer/   — интерфейс на React
```
Интерфейс не имеет прямого доступа к диску/базе — только через `window.api` (contextIsolation + sandbox).

## Схема базы
Изменения схемы — только новыми шагами в конце массива `MIGRATIONS` в `src/main/db.ts`. Старые шаги не редактируются.

## MCP для агентов Claude Code
Агенты Claude Code могут читать и менять данные Spider через MCP-сервер (stdio): `src/mcp/server.ts` → `out/main/mcp.js`
(собирается вместе с программой: `npm run build` / `npm run dev`; всё нужное вшито в один файл).
Сервер пишет прямо в локальную базу; открытая программа замечает изменения (`PRAGMA data_version`, раз в ~1,5 с)
и тихо перечитывает карту, доску и календарь. Миграции сервер не делает — если база старее схемы 3, он не запустится.

**Инструменты:** `list_spaces`, `get_space`, `get_task`, `list_notes`, `get_node`, `search`, `calendar_range`, `list_reminders`,
`create_space`, `create_note`, `update_node`, `create_task`, `update_task`, `move_task`, `complete_task`,
`delete_task` (необратимо), `add_step`, `toggle_step`, `set_day_mark`.

**Ограничения (в программе: «Данные» → «Агенты (MCP)»), действуют сразу, без перезапуска сервера:**
- режим: полный доступ / только чтение / выключен; отдельные инструменты можно выключить (агент их даже не видит);
- метка «Скрыть от агентов» (✎ у пространства/заметки, переключатель в задаче): скрытое для агента не существует —
  нет в списках, поиске, календаре, напоминаниях; по id — «не найдено»; упоминания скрытого в тексте видны как `@[🔒 скрыто]`
  (при правке текста агентом настоящая ссылка сохраняется). Задачи скрытого пространства скрыты вместе с ним.
- Это ограничения MCP-сервера. Агент с доступом к командной строке может открыть файл базы напрямую — для защиты
  добавьте в настройки Claude Code запрет `Read(D:\spider_db\**)`; настоящие секреты лучше не хранить открытым текстом.

Какая база: `--db <путь>` → переменная `SPIDER_DB` → `spider.db` (если есть) → `spider-dev.db` в папке данных.
Запускать нужно через Electron в режиме Node (`ELECTRON_RUN_AS_NODE=1`) — тогда отдельный Node не нужен (подойдёт и `node` ≥ 22.13).

**Этот ПК, режим разработки** (DEV-база; сначала `npx electron-vite build` или `npm run dev`):
```powershell
claude mcp add --scope user spider -e ELECTRON_RUN_AS_NODE=1 -- "D:\bekmrz_projects\bekmrz_board\node_modules\electron\dist\electron.exe" "D:\bekmrz_projects\bekmrz_board\out\main\mcp.js" --db "D:\spider_db\spider-dev.db"
```

**Установленная программа, Windows** (установщик по умолчанию ставит в `%LOCALAPPDATA%\Programs\Spider`; команда для PowerShell):
```powershell
claude mcp add --scope user spider -e ELECTRON_RUN_AS_NODE=1 -- "$env:LOCALAPPDATA\Programs\Spider\Spider.exe" "$env:LOCALAPPDATA\Programs\Spider\resources\app.asar\out\main\mcp.js" --db "D:\spider_db\spider.db"
```

**Установленная программа, macOS** (база — `~/Documents/Spider/spider.db`, выбирается сама):
```bash
claude mcp add --scope user spider -e ELECTRON_RUN_AS_NODE=1 -- /Applications/Spider.app/Contents/MacOS/Spider /Applications/Spider.app/Contents/Resources/app.asar/out/main/mcp.js
```

Проверить: `claude mcp list` (должно быть `spider … ✓ Connected`), убрать: `claude mcp remove spider --scope user`.

## Заметка
Если терминал выставляет `ELECTRON_RUN_AS_NODE=1` (бывает внутри расширений VS Code), Electron запускается как обычный Node и окно не открывается. Решение: `env -u ELECTRON_RUN_AS_NODE npm run dev`.
