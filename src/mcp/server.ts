/**
 * MCP-сервер Spider (stdio): агенты Claude Code читают и меняют карту, доски и календарь.
 * Работает напрямую с локальной базой SQLite; открытая программа сама заметит изменения
 * (src/main/features/watch.ts) и тихо перечитает экран.
 *
 * Запуск: <Spider.exe | electron.exe> out/main/mcp.js [--db <путь к .db>]  с ELECTRON_RUN_AS_NODE=1
 *         или просто: node out/main/mcp.js [--db …]
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import type { RegisteredTool } from '@modelcontextprotocol/sdk/server/mcp.js'
import { AGENT_ACCESS_KEY, agentDenial, parseAgentAccess } from '../shared/mcpTools'
import { basename, dirname, join } from 'node:path'
import { openDb, resolveDbPath } from './db'
import { Store } from './store'

const VERSION = '1.0.0'

const INSTRUCTIONS = `Spider — личная «паутина» пользователя: ментальная карта + канбан-доски + библиотеки знаний.
Модель: центральная карточка (core) → пространства (space, у каждого своя доска с колонками и задачами) и заметки (note) на карте.
Иерархия: у пространства могут быть дочерние (parentId) — в программе они раскрываются прямо на карте вокруг родителя. Роли (role): section — раздел (IT, «Проекты»…), project — проект, module — модуль проекта (CRM, сайт, ERP…: библиотека + задачи + календарь), database — база данных (заказчик, доступы). Путь path — «IT › Проекты › Spider › CRM». Всё дерево — get_tree.
Библиотека модуля — база знаний проекта: разделы («Описание», «ТЗ», «Документы», встроенные «Схема базы данных» и «Дизайн»…) с блоками (заголовки, текст, ссылки, картинки, файлы). ПЕРЕД работой над модулем прочитайте его библиотеку (list_library → read_library). Схему базы данных модуля пишите в раздел «Схема базы данных», дизайн (цвета, шрифты, макеты) — в «Дизайн». Важные находки, решения, описания API и т. п. записывайте туда же (write_library) — они видны пользователю с пометкой «агент». Менять можно только свои блоки (update_library_block); блоки пользователя не трогайте — дописывайте рядом. Секреты (пароли, ключи) агентам не отдаются никогда.
Файлы (фото, видео, документы, архивы…) прикрепляйте туда, где работаете — attach_file: к задаче (task), в библиотеку модуля (space + section, по умолчанию раздел «Файлы») или во вкладку «Файлы» раздела/проекта. Указывайте пути к файлам на диске (paths); маленькие файлы можно передать base64 (files).
Свои дела пользователя в календаре (не задачи) — events в calendar_range; добавить — create_event.
Задача: title, description, dueDate 'YYYY-MM-DD', remindAt — ЛОКАЛЬНОЕ время 'YYYY-MM-DDTHH:mm', priority 0–3 (0 нет, 1 низкий, 2 средний, 3 высокий), tags, шаги (чек-лист).
Колонка с isDone=true — «готово»; задачи в ней считаются выполненными.
Ссылки в тексте (description, body): @[Название](space:<nodeId>) и @[Название](task:<nodeId>/<taskId>) — в программе это кликабельные чипы.
Начинайте с list_spaces / search, затем get_space. Пространство можно указывать по id или точному названию; колонку — по id или названию.
Тексты пользователя — на русском; пишите задачи на том же языке. Изменения сразу видны в открытой программе.
Часть данных пользователь может скрыть от агентов: их нет в списках и поиске, а в тексте вместо ссылки на них стоит «@[🔒 скрыто]» — не выясняйте, что там, и не удаляйте эту метку при правке текста.
Пользователь может открыть Spider только для чтения или выключить отдельные инструменты — тогда они недоступны.`

type Json = Record<string, unknown> | unknown[]

const ok = (data: Json) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data) }] })
const okText = (text: string) => ({ content: [{ type: 'text' as const, text }] })
const fail = (err: unknown) => ({
  content: [{ type: 'text' as const, text: `Ошибка: ${err instanceof Error ? err.message : String(err)}` }],
  isError: true,
})
/** Обёртка: результат → JSON, исключение → понятная ошибка для агента. */
const handle =
  <A>(fn: (args: A) => Json) =>
  async (args: A) => {
    try {
      return ok(fn(args))
    } catch (err) {
      return fail(err)
    }
  }

/** То же для инструментов, которые отвечают читаемым текстом (не JSON). */
const handleText =
  <A>(fn: (args: A) => string) =>
  async (args: A) => {
    try {
      return okText(fn(args))
    } catch (err) {
      return fail(err)
    }
  }

// ── Схемы полей ─────────────────────────────────────────────

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'формат YYYY-MM-DD')
const stamp = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'формат YYYY-MM-DDTHH:mm (локальное время)')
const priority = z.number().int().min(0).max(3).describe('0 — нет, 1 — низкий, 2 — средний, 3 — высокий')
const tags = z.array(z.string()).describe('Теги без «#»; заменяют текущие целиком')
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'цвет #rrggbb')
const spaceRef = z.string().min(1).describe('id пространства или его точное название')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'формат HH:mm')
const libBlock = z.object({
  type: z.enum(['heading', 'text', 'link']).describe('heading — подзаголовок, text — текст (абзацы, «- » списки, **жирный**), link — ссылка'),
  text: z.string().optional().describe('Текст блока; для link — подпись'),
  url: z.string().optional().describe('Только для link: адрес'),
})

const READ = { readOnlyHint: true, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const

function main(): void {
  const dbPath = resolveDbPath()
  const db = openDb(dbPath)
  // файлы вложений — рядом с базой, как в программе: spider.db → files, spider-dev.db → files-dev
  const store = new Store(db, join(dirname(dbPath), /-dev\.db$/i.test(basename(dbPath)) ? 'files-dev' : 'files'))
  const server = new McpServer({ name: 'spider', version: VERSION }, { instructions: INSTRUCTIONS })

  // ── Доступ: режим (полный / только чтение / выключен) и выключенные инструменты — настройки из программы ──
  const readAccess = () => {
    try {
      const r = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(AGENT_ACCESS_KEY) as { value: string } | undefined
      return parseAgentAccess(r?.value)
    } catch {
      return parseAgentAccess(null)
    }
  }
  const registered = new Map<string, RegisteredTool>()
  /** Показывать агенту только доступные инструменты (SDK сам сообщит клиенту об изменении списка). */
  const syncTools = () => {
    const access = readAccess()
    for (const [name, t] of registered) {
      const allowed = agentDenial(access, name) === null
      if (allowed && !t.enabled) t.enable()
      else if (!allowed && t.enabled) t.disable()
    }
  }
  /** registerTool + проверка доступа перед каждым вызовом (настройки могли поменяться в программе). */
  const tool = ((name: string, config: unknown, cb: (...a: unknown[]) => unknown) => {
    const guarded = async (...a: unknown[]) => {
      const denial = agentDenial(readAccess(), name)
      if (denial) return fail(new Error(denial))
      store.beginCall()
      return cb(...a)
    }
    const t = server.registerTool(name, config as never, guarded as never)
    registered.set(name, t)
    return t
  }) as unknown as typeof server.registerTool

  // ── Чтение ──

  tool(
    'list_spaces',
    {
      title: 'Пространства',
      description:
        'Список пространств на карте: id, название, иконка, краткое описание, место в иерархии (parentId, role, path «IT › Проекты › Spider › CRM») и счётчики задач (tasks — всего, done — выполнено, open — открыто). Также сводка по центральной карточке. / List all spaces with hierarchy and task counts.',
      inputSchema: {},
      annotations: READ,
    },
    handle(() => ({ db: dbPath, ...store.overview(), spaces: store.listSpaces() })),
  )

  tool(
    'get_tree',
    {
      title: 'Дерево пространств',
      description:
        'Вся иерархия пространств компактно: разделы → проекты → модули (role), у каждого — id, открытые задачи (open), число разделов библиотеки (sections) и дети (children). / Whole space hierarchy as a compact tree.',
      inputSchema: {},
      annotations: READ,
    },
    handle(() => store.getTree()),
  )

  tool(
    'get_space',
    {
      title: 'Доска пространства',
      description:
        'Доска пространства: колонки по порядку, в каждой — задачи по порядку (с описанием, сроком, напоминанием, приоритетом, тегами и шагами). brief=true — только названия/сроки/теги задач. hide_done=true — не перечислять задачи колонки «готово» (count остаётся). / Get a space board: columns, tasks and steps.',
      inputSchema: {
        space: spaceRef,
        brief: z.boolean().optional().describe('Кратко: без описаний и шагов'),
        hide_done: z.boolean().optional().describe('Не перечислять выполненные задачи'),
      },
      annotations: READ,
    },
    handle(({ space, brief, hide_done }) => store.getSpace(space, { brief, hideDone: hide_done })),
  )

  tool(
    'get_task',
    {
      title: 'Задача',
      description: 'Одна задача целиком: пространство, колонка, описание, срок, напоминание, приоритет, теги, шаги. / Get one task.',
      inputSchema: { task_id: z.string().min(1) },
      annotations: READ,
    },
    handle(({ task_id }) => store.getTask(task_id)),
  )

  tool(
    'list_notes',
    {
      title: 'Заметки',
      description: 'Заметки на карте: id, заголовок, начало текста и с чем связаны нитями. / List map notes.',
      inputSchema: {},
      annotations: READ,
    },
    handle(() => store.listNotes()),
  )

  tool(
    'get_node',
    {
      title: 'Карточка на карте',
      description:
        'Карточка карты целиком (центральная, пространство или заметка): полный текст, цвет, иконка, позиция, связи (links). Картинки не возвращаются — только hasImage. / Get a map node (core/space/note).',
      inputSchema: { node_id: z.string().min(1).describe('id узла (для пространства можно название)') },
      annotations: READ,
    },
    handle(({ node_id }) => store.getNode(node_id)),
  )

  tool(
    'search',
    {
      title: 'Поиск',
      description:
        'Поиск по всему: названия и тексты пространств, заметок, задач (описания, теги, шаги). Все слова запроса должны встретиться; без учёта регистра (кириллица тоже). Выполненные — ниже. / Full-text search across spaces, notes and tasks.',
      inputSchema: {
        query: z.string().min(1),
        limit: z.number().int().min(1).max(100).optional().describe('По умолчанию 30'),
      },
      annotations: READ,
    },
    handle(({ query, limit }) => store.search(query, limit)),
  )

  tool(
    'calendar_range',
    {
      title: 'Календарь',
      description:
        'Задачи со сроком (dueDate) в диапазоне дат [from, to] включительно, свои дела пользователя (events: дата, время HH:mm или весь день, заметка, напоминание, к какому пространству) и отметки дней (важный день, заметка дня). include_overdue=true — ещё и просроченные невыполненные задачи (срок раньше сегодняшнего дня). / Tasks with due dates, user events and day marks in a date range.',
      inputSchema: {
        from: date,
        to: date,
        include_overdue: z.boolean().optional(),
      },
      annotations: READ,
    },
    handle(({ from, to, include_overdue }) => store.calendarRange(from, to, include_overdue ?? false)),
  )

  tool(
    'list_reminders',
    {
      title: 'Напоминания',
      description:
        'Предстоящие напоминания и показанные за последние 3 дня, по времени. Время — локальное YYYY-MM-DDTHH:mm; now — текущее локальное время. / Upcoming and recent reminders.',
      inputSchema: {},
      annotations: READ,
    },
    handle(() => store.listReminders()),
  )

  // ── Карта ──

  tool(
    'create_space',
    {
      title: 'Новое пространство',
      description:
        'Создать пространство на карте — встаёт на свободное место паутины; доска получает колонки по умолчанию: «Новые», «В работе», «На проверке», «Готово» (готово). parent — в чью паутину (id или точное название пространства; без него — главная паутина). role — section (раздел), project (проект), module (модуль проекта); по умолчанию внутри проекта — module, иначе section. Базы данных создаёт только пользователь. / Create a space (optionally nested) with default columns.',
      inputSchema: {
        title: z.string().min(1),
        parent: z.string().optional().describe('id или точное название родительского пространства'),
        role: z.enum(['section', 'project', 'module']).optional(),
        icon: z.string().max(16).optional().describe('Значок: ключ (folder, laptop, code, film, box, briefcase, library, rocket, puzzle…) или эмодзи — в программе станет чёрно-белым'),
        color: color.optional().describe('По умолчанию #a78bfa'),
        body: z.string().optional().describe('Описание пространства'),
      },
      annotations: WRITE,
    },
    handle((a) => store.createSpace(a)),
  )

  tool(
    'create_note',
    {
      title: 'Новая заметка',
      description:
        'Создать заметку на карте. link_to — id узла (пространства/заметки/центральной карточки), с которым связать нитью; заметка встанет рядом с ним. / Create a map note, optionally linked to a node.',
      inputSchema: {
        body: z.string().describe('Текст заметки'),
        title: z.string().optional(),
        color: color.optional().describe('По умолчанию #fbbf24'),
        link_to: z.string().optional(),
      },
      annotations: WRITE,
    },
    handle(({ body, title, color, link_to }) => store.createNote({ body, title, color, linkTo: link_to })),
  )

  tool(
    'update_node',
    {
      title: 'Изменить карточку',
      description:
        'Изменить карточку карты (пространство, заметку или центральную): название, текст, цвет, иконку. Переданные поля заменяются, остальные не трогаются. / Update a map node.',
      inputSchema: {
        node_id: z.string().min(1).describe('id узла (для пространства можно название)'),
        title: z.string().optional(),
        body: z.string().optional(),
        color: color.optional(),
        icon: z.string().max(16).optional().describe('Ключ значка (folder, laptop, film…) или эмодзи'),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    handle(({ node_id, ...patch }) => store.updateNode(node_id, patch)),
  )

  // ── Задачи ──

  tool(
    'create_task',
    {
      title: 'Новая задача',
      description:
        'Создать задачу в пространстве — в конец колонки column (id или название; по умолчанию первая колонка). Можно сразу задать описание, срок, напоминание, приоритет, теги и шаги. / Create a task.',
      inputSchema: {
        space: spaceRef,
        title: z.string().min(1),
        column: z.string().optional().describe('id или название колонки'),
        description: z.string().optional(),
        due_date: date.optional(),
        remind_at: stamp.optional(),
        priority: priority.optional(),
        tags: tags.optional(),
        steps: z.array(z.string()).optional().describe('Шаги чек-листа по порядку'),
      },
      annotations: WRITE,
    },
    handle((a) =>
      store.createTask({
        space: a.space,
        title: a.title,
        column: a.column,
        description: a.description,
        dueDate: a.due_date,
        remindAt: a.remind_at,
        priority: a.priority,
        tags: a.tags,
        steps: a.steps,
      }),
    ),
  )

  tool(
    'update_task',
    {
      title: 'Изменить задачу',
      description:
        'Изменить поля задачи; переданные поля заменяются. due_date / remind_at = null — убрать срок / напоминание. Новое remind_at снова покажет напоминание. append_description — дописать абзац в конец описания (не стирая). Статус меняйте через move_task / complete_task. / Update task fields.',
      inputSchema: {
        task_id: z.string().min(1),
        title: z.string().min(1).optional(),
        description: z.string().optional().describe('Новое описание целиком'),
        append_description: z.string().optional().describe('Дописать в конец описания'),
        due_date: date.nullable().optional(),
        remind_at: stamp.nullable().optional(),
        priority: priority.optional(),
        tags: tags.optional(),
      },
      annotations: WRITE,
    },
    handle((a) =>
      store.updateTask(a.task_id, {
        title: a.title,
        description: a.description,
        appendDescription: a.append_description,
        dueDate: a.due_date,
        remindAt: a.remind_at,
        priority: a.priority,
        tags: a.tags,
      }),
    ),
  )

  tool(
    'move_task',
    {
      title: 'Переместить задачу',
      description:
        'Переместить задачу в другую колонку того же пространства (id или название колонки). position — место в колонке начиная с 1 (по умолчанию — в конец); можно и для смены порядка внутри колонки. / Move a task to a column.',
      inputSchema: {
        task_id: z.string().min(1),
        column: z.string().min(1),
        position: z.number().int().min(1).optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    handle(({ task_id, column, position }) => store.moveTask(task_id, column, position)),
  )

  tool(
    'complete_task',
    {
      title: 'Выполнить задачу',
      description: 'Отметить задачу выполненной — переместить в колонку «готово» (isDone) её пространства. / Mark a task done.',
      inputSchema: { task_id: z.string().min(1) },
      annotations: { ...WRITE, idempotentHint: true },
    },
    handle(({ task_id }) => store.completeTask(task_id)),
  )

  tool(
    'delete_task',
    {
      title: 'Удалить задачу',
      description:
        'НЕОБРАТИМО удалить задачу вместе с её шагами. Отменить нельзя — используйте только по явной просьбе пользователя; чтобы закрыть задачу, есть complete_task. / DESTRUCTIVE: permanently deletes a task and its steps.',
      inputSchema: { task_id: z.string().min(1) },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    handle(({ task_id }) => store.deleteTask(task_id)),
  )

  // ── Шаги ──

  tool(
    'add_step',
    {
      title: 'Добавить шаг',
      description: 'Добавить шаг (пункт чек-листа) в конец задачи. Возвращает задачу с шагами. / Add a checklist step.',
      inputSchema: { task_id: z.string().min(1), title: z.string().min(1) },
      annotations: WRITE,
    },
    handle(({ task_id, title }) => store.addStep(task_id, title)),
  )

  tool(
    'toggle_step',
    {
      title: 'Отметить шаг',
      description:
        'Отметить шаг выполненным / невыполненным. done не задан — переключить. allStepsDone=true в ответе — все шаги сделаны (можно предложить complete_task). / Check or uncheck a step.',
      inputSchema: { step_id: z.string().min(1), done: z.boolean().optional() },
      annotations: WRITE,
    },
    handle(({ step_id, done }) => store.toggleStep(step_id, done)),
  )

  // ── Календарь ──

  tool(
    'set_day_mark',
    {
      title: 'Отметка дня',
      description:
        'Отметить день в календаре: important — «важный день», note — заметка дня (заменяет текущую). Если important=false и заметка пустая — отметка удаляется. / Set a calendar day mark.',
      inputSchema: {
        date,
        important: z.boolean().optional(),
        note: z.string().optional(),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    handle(({ date, important, note }) => store.setDayMark(date, { important, note })),
  )

  // ── Библиотека ──

  tool(
    'list_library',
    {
      title: 'Библиотека: разделы',
      description:
        'Разделы библиотеки пространства (обычно модуля): id, название, число блоков, когда менялся; builtin — встроенный раздел («схема базы данных», «дизайн»). Начинайте с него перед работой над модулем. / List library sections of a space.',
      inputSchema: { space: spaceRef },
      annotations: READ,
    },
    handle(({ space }) => store.listLibrary(space)),
  )

  tool(
    'read_library',
    {
      title: 'Библиотека: прочитать',
      description:
        'Прочитать библиотеку пространства как текст (markdown): заголовки, текст, ссылки; картинки и файлы — только имя и тип. Перед каждым блоком — комментарий с его id, типом и автором (для update_library_block и after_block). section — id или название раздела (без него — вся библиотека). / Read a space library as markdown.',
      inputSchema: {
        space: spaceRef,
        section: z.string().optional().describe('id или название раздела'),
      },
      annotations: READ,
    },
    handleText(({ space, section }) => store.readLibrary(space, section)),
  )

  tool(
    'write_library',
    {
      title: 'Библиотека: записать',
      description:
        'Дописать блоки в раздел библиотеки (по id или названию; раздела с таким названием нет — он создаётся). Блоки: heading, text, link. По умолчанию — в конец раздела; after_block — вставить после этого блока. Пользователь увидит их с пометкой «агент». Пишите сюда находки, решения, описания — то, что пригодится дальше. / Append blocks to a library section (creates the section if missing).',
      inputSchema: {
        space: spaceRef,
        section: z.string().min(1).describe('id или название раздела'),
        blocks: z.array(libBlock).min(1).max(50),
        after_block: z.string().optional().describe('id блока, после которого вставить'),
      },
      annotations: WRITE,
    },
    handle((a) => store.writeLibrary({ space: a.space, section: a.section, blocks: a.blocks, afterBlock: a.after_block })),
  )

  tool(
    'attach_file',
    {
      title: 'Прикрепить файлы',
      description:
        'Прикрепить файлы — фото, видео, документы, PDF, архивы и т. п. — к той части, где вы работаете: task — к задаче; space (модуль или база данных) — в библиотеку, в раздел section (по умолчанию «Файлы»; нет такого — создаётся), картинки показываются картинкой, остальное — файлом, с пометкой «агент»; space (раздел или проект) — во вкладку «Файлы». paths — пути к файлам на диске (файлы копируются в программу, до 2 ГБ каждый); files — содержимое base64 с именем (до 25 МБ, для сгенерированных файлов). До 20 файлов за раз. / Attach files (images, videos, documents) to a task, a module library section, or a space.',
      inputSchema: {
        paths: z.array(z.string().min(1)).max(20).optional().describe('Абсолютные пути к файлам на диске'),
        files: z
          .array(z.object({ name: z.string().min(1).describe('Имя с расширением: report.pdf'), base64: z.string().min(1) }))
          .max(20)
          .optional()
          .describe('Содержимое файлов base64 (для небольших файлов без пути на диске)'),
        task: z.string().optional().describe('id задачи'),
        space: spaceRef.optional(),
        section: z.string().optional().describe('Раздел библиотеки модуля (id или название); по умолчанию «Файлы»'),
        caption: z.string().max(2000).optional().describe('Подпись к файлам в библиотеке'),
      },
      annotations: WRITE,
    },
    handle((a) =>
      store.attachFiles({ paths: a.paths, files: a.files, task: a.task, space: a.space, section: a.section, caption: a.caption }),
    ),
  )

  tool(
    'update_library_block',
    {
      title: 'Библиотека: изменить свой блок',
      description:
        'Изменить блок библиотеки, который написал агент (блоки пользователя менять нельзя — дописывайте рядом через write_library). Переданные поля заменяются; append_text — дописать абзац в конец текста. / Update an agent-written library block.',
      inputSchema: {
        block_id: z.string().min(1),
        type: z.enum(['heading', 'text', 'link']).optional(),
        text: z.string().optional().describe('Новый текст целиком'),
        append_text: z.string().optional().describe('Дописать в конец текста'),
        url: z.string().optional().describe('Для link'),
      },
      annotations: { ...WRITE, idempotentHint: true },
    },
    handle((a) =>
      store.updateLibraryBlock(a.block_id, { type: a.type, text: a.text, appendText: a.append_text, url: a.url }),
    ),
  )

  // ── Свои дела ──

  tool(
    'create_event',
    {
      title: 'Новое дело в календаре',
      description:
        'Добавить пользователю своё дело в календарь (не задачу доски): название, дата, время HH:mm (без него — на весь день), заметка, напоминание remind_at — ЛОКАЛЬНОЕ время YYYY-MM-DDTHH:mm. space — пространство/модуль, к которому относится (необязательно). / Create a calendar event.',
      inputSchema: {
        title: z.string().min(1),
        date,
        time: time.optional(),
        note: z.string().optional(),
        remind_at: stamp.optional(),
        space: spaceRef.optional(),
      },
      annotations: WRITE,
    },
    handle((a) =>
      store.createEvent({ title: a.title, date: a.date, time: a.time, note: a.note, remindAt: a.remind_at, space: a.space }),
    ),
  )

  syncTools()
  setInterval(syncTools, 3000).unref()

  const transport = new StdioServerTransport()
  void server.connect(transport).then(() => console.error(`[spider-mcp] готов, база: ${dbPath}`))

  const shutdown = () => {
    try {
      db.close()
    } catch {
      /* уже закрыта */
    }
    process.exit(0)
  }
  server.server.onclose = shutdown
  process.stdin.on('end', shutdown)
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

try {
  main()
} catch (err) {
  console.error(`[spider-mcp] ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}
