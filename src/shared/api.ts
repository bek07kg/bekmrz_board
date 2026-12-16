import type { AgentAccess } from './mcpTools'

/**
 * Контракт между интерфейсом (renderer) и программой (main).
 * Интерфейс НЕ имеет доступа к диску и базе напрямую — только через `window.api.invoke(метод, ...аргументы)`.
 * Все методы перечислены в `ApiMethods`; main реализует каждый из них (см. src/main/handlers.ts).
 */

// ── Сущности ────────────────────────────────────────────────

/** core — центральная карточка (одна, не удаляется); space — пространство с доской; note — заметка на карте. */
export type NodeKind = 'core' | 'space' | 'note'

export interface MapNode {
  id: string
  kind: NodeKind
  title: string
  body: string
  color: string
  icon: string
  /** Картинка как data URL (уже уменьшенная). */
  image: string | null
  x: number
  y: number
  /** Скрыто от агентов (MCP): не видно в списках, поиске, не открывается и не меняется */
  agentHidden: boolean
  /** Паук-родитель (в чьей паутине живёт); null — главная паутина. */
  parentId: string | null
  /** Роль паука (для kind='space'): раздел, проект, модуль или база данных. */
  role: NodeRole
  createdAt: string
  updatedAt: string
}

/**
 * section  — раздел: открывается в свою паутину (IT, YouTube, «Проекты»…);
 * project  — проект (можно логотип): паутина модулей;
 * module   — модуль проекта (CRM, сайт, ERP…): Библиотека · Задачи · Календарь;
 * database — база данных (заказчик, ключи): библиотека с секретами, по умолчанию приватная.
 */
export type NodeRole = 'section' | 'project' | 'module' | 'database'

/** Что лежит внутри паука (вместе со всеми вложенными) — из-за этого его нельзя удалить. */
export interface NodeContents {
  id: string
  title: string
  tasks: number
  /** Записи библиотеки (блоки) */
  blocks: number
  /** Файлы во вкладке «Файлы» */
  files: number
  /** Свои дела в календаре */
  events: number
  /** Заметки на карте внутри */
  notes: number
}

export interface MapEdge {
  id: string
  source: string
  target: string
  sourceHandle: string | null
  targetHandle: string | null
}

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface SpaceStats {
  total: number
  done: number
}

export interface MapData {
  /** Узлы этой паутины (для вложенной — дети паука parentId, сам паук-центр в `center`). */
  nodes: MapNode[]
  edges: MapEdge[]
  /** Центр вложенной паутины (паук, которого открыли); null — главная паутина (там центр — core). */
  center: MapNode | null
  /** Путь от главной паутины до текущей (без неё самой): [IT, Проекты, …]. */
  path: MapNode[]
  viewport: Viewport | null
  /** Статистика задач по пространствам: nodeId → {total, done}. */
  stats: Record<string, SpaceStats>
}

/**
 * Вся паутина на одной карте: главные пауки + дети раскрытых пауков (и так вглубь).
 * Координаты ребёнка — относительно левого верхнего угла родителя (он двигается вместе с родителем).
 */
export interface MapTree {
  /** Видимые узлы; родитель всегда раньше своих детей. */
  nodes: MapNode[]
  /** Связи между видимыми узлами. */
  edges: MapEdge[]
  viewport: Viewport | null
  stats: Record<string, SpaceStats>
  /** Сколько прямых детей у паука (для кнопки «Открыть» и значка). */
  childCount: Record<string, number>
  /** Какие пауки раскрыты на самом деле (с добавленными предками focusId, без удалённых). */
  expanded: string[]
}

export interface Column {
  id: string
  nodeId: string
  title: string
  color: string
  /** Задачи в этой колонке считаются выполненными. */
  isDone: boolean
  position: number
}

export interface Step {
  id: string
  taskId: string
  title: string
  done: boolean
  position: number
}

export interface Task {
  id: string
  nodeId: string
  columnId: string
  title: string
  description: string
  /** 'YYYY-MM-DD' или null */
  dueDate: string | null
  /** Когда напомнить: локальное время 'YYYY-MM-DDTHH:mm' или null */
  remindAt: string | null
  /** Напоминание уже показано */
  reminded: boolean
  /** 0 — нет, 1 — низкий, 2 — средний, 3 — высокий */
  priority: Priority
  tags: string[]
  position: number
  createdAt: string
  updatedAt: string
  steps: Step[]
  /** Сколько файлов прикреплено */
  attachments: number
  /** Скрыто от агентов (MCP). Задачи скрытого пространства скрыты и так. */
  agentHidden: boolean
}

export type Priority = 0 | 1 | 2 | 3

export interface BoardData {
  columns: Column[]
  tasks: Task[]
}

export interface SystemInfo {
  dbPath: string
  dataDir: string
  sqliteVersion: string
  schemaVersion: number
  createdAt: string
  /** true — запущено через `npm run dev`, используется отдельная DEV-база. */
  isDev: boolean
  appVersion: string
  /** win32 | darwin | linux */
  platform: string
}

// ── Входные данные ─────────────────────────────────────────

export interface NewNode {
  kind: Exclude<NodeKind, 'core'>
  /** В чью паутину (null/не задано — главная). */
  parentId?: string | null
  role?: NodeRole
  title?: string
  body?: string
  color?: string
  icon?: string
  x: number
  y: number
}

export type NodePatch = Partial<Pick<MapNode, 'title' | 'body' | 'color' | 'icon' | 'image' | 'agentHidden' | 'role'>>

export interface NewEdge {
  source: string
  target: string
  sourceHandle?: string | null
  targetHandle?: string | null
}

export type ColumnPatch = Partial<Pick<Column, 'title' | 'color' | 'isDone'>>
export type TaskPatch = Partial<
  Pick<Task, 'title' | 'description' | 'dueDate' | 'remindAt' | 'priority' | 'tags' | 'agentHidden'>
>
export type StepPatch = Partial<Pick<Step, 'title' | 'done'>>

// ── Календарь ──────────────────────────────────────────────

/** Задача для календаря — с данными пространства. */
export interface CalendarTask extends Task {
  spaceTitle: string
  spaceColor: string
  spaceIcon: string
  /** Задача в колонке «готово» */
  done: boolean
}

export interface DayMark {
  /** 'YYYY-MM-DD' */
  date: string
  important: boolean
  note: string
}

export interface CalendarData {
  tasks: CalendarTask[]
  marks: DayMark[]
  /** Свои дела пользователя (не задачи канбана). */
  events: CalEvent[]
}

/** Своё дело в календаре (не задача канбана). nodeId — модуль/паук, к которому относится, или null. */
export interface CalEvent {
  id: string
  nodeId: string | null
  title: string
  /** 'YYYY-MM-DD' */
  date: string
  /** 'HH:mm' или null — весь день */
  time: string | null
  note: string
  /** Локальное 'YYYY-MM-DDTHH:mm' или null */
  remindAt: string | null
  reminded: boolean
  done: boolean
  createdAt: string
  updatedAt: string
}

export interface NewCalEvent {
  nodeId?: string | null
  title: string
  date: string
  time?: string | null
  note?: string
  remindAt?: string | null
}

export type CalEventPatch = Partial<Pick<CalEvent, 'title' | 'date' | 'time' | 'note' | 'remindAt' | 'done'>>

// ── Библиотека ─────────────────────────────────────────────

/**
 * heading — подзаголовок; text — текст (абзацы, списки «- », ссылки); image — картинка (data = id вложения);
 * link — ссылка (url + подпись text); file — файл (data = id вложения); secret — секрет (text = название,
 * data = значение; НИКОГДА не отдаётся агентам).
 */
export type LibBlockType = 'heading' | 'text' | 'image' | 'link' | 'file' | 'secret'

export interface LibBlock {
  id: string
  sectionId: string
  type: LibBlockType
  text: string
  url: string
  data: string
  position: number
  /** Кто написал: пользователь или агент через MCP */
  author: 'user' | 'agent'
  createdAt: string
  updatedAt: string
}

export interface LibSection {
  id: string
  nodeId: string
  title: string
  icon: string
  position: number
  /** Раздел скрыт от агентов */
  agentHidden: boolean
  createdAt: string
  updatedAt: string
  blocks: LibBlock[]
}

export interface NewLibBlock {
  type: LibBlockType
  text?: string
  url?: string
  data?: string
  /** Вставить после этого блока (по умолчанию — в конец раздела) */
  afterId?: string | null
}

export type LibBlockPatch = Partial<Pick<LibBlock, 'text' | 'url' | 'data' | 'type'>>
export type LibSectionPatch = Partial<Pick<LibSection, 'title' | 'icon' | 'agentHidden'>>

// ── Напоминания ────────────────────────────────────────────

export interface ReminderItem {
  /** 'task' — задача канбана, 'event' — своё дело календаря */
  kind: 'task' | 'event'
  /** id задачи или своего дела */
  id: string
  /** Пространство задачи / модуль дела (у дела может быть null — общее) */
  nodeId: string | null
  /** Для дела — его дата 'YYYY-MM-DD' (чтобы открыть день в календаре); для задачи — null */
  date: string | null
  title: string
  spaceTitle: string
  spaceColor: string
  spaceIcon: string
  /** 'YYYY-MM-DDTHH:mm' */
  remindAt: string
  reminded: boolean
}

// ── Поиск ──────────────────────────────────────────────────

export interface SearchResult {
  type: 'space' | 'note' | 'task' | 'core'
  id: string
  /** Для задачи — пространство; для узла — он сам */
  nodeId: string
  title: string
  subtitle: string
  color: string
  icon: string
}

// ── Копирование между пауками ──────────────────────────────

/** Паук, откуда/куда можно копировать задачи и библиотеку. */
export interface CopyPlace {
  id: string
  title: string
  icon: string
  color: string
  role: NodeRole
  /** Путь предков: «IT › Elite Grand» (без самого паука; пусто — на главной паутине) */
  path: string
  /** Сколько задач */
  tasks: number
  /** Сколько разделов библиотеки с содержимым */
  sections: number
  /** Родитель (для дерева); null — главная паутина */
  parentId: string | null
}

export interface CopyTasksOptions {
  /** Колонка назначения. null/не задано — колонка с тем же названием, что в источнике (иначе первая; «готово» → «готово»). */
  columnId?: string | null
  /** Шаги чек-листа (по умолчанию да) */
  steps?: boolean
  /** Снять отметки шагов — начать заново (по умолчанию да) */
  resetSteps?: boolean
  /** Сроки и напоминания (по умолчанию нет — у нового места свои сроки) */
  dates?: boolean
  /** Прикреплённые файлы (по умолчанию да) */
  files?: boolean
}

export interface CopyLibraryItem {
  sectionId: string
  /** Какие блоки раздела; null/не задано — все */
  blockIds?: string[] | null
}

export interface CopyLibraryOptions {
  /** Картинки и файлы (по умолчанию да) */
  files?: boolean
}

/** Что создано копированием — для «Отменить». */
export interface CopyResult {
  targetId: string
  tasks: string[]
  /** Новые разделы (удаляются при отмене целиком) */
  sections: string[]
  /** Блоки, дописанные в уже существующие разделы */
  blocks: string[]
  /** Вложения блоков библиотеки */
  attachments: string[]
  /** Файлов не нашлось в папке — не скопированы */
  skippedFiles: number
}

// ── Сводка задач (главный экран) ───────────────────────────

/** Состояние задачи по её колонке: новая, в работе, на проверке, готово. */
export type TaskStage = 'new' | 'work' | 'review' | 'done'

export interface TaskCounts {
  total: number
  done: number
  new: number
  work: number
  review: number
  /** Срок прошёл, а задача не в «готово» */
  overdue: number
}

/** Паук в сводке: свои задачи (без детей — их сумму считает интерфейс по дереву). */
export interface StatsSpace {
  id: string
  parentId: string | null
  title: string
  icon: string
  color: string
  role: NodeRole
  own: TaskCounts
}

/** Открытая задача для сводки (не «готово»). */
export interface StatsTask {
  id: string
  nodeId: string
  title: string
  stage: Exclude<TaskStage, 'done'>
  dueDate: string | null
  overdue: boolean
  priority: Priority
}

export interface StatsOverview {
  /** Сегодня 'YYYY-MM-DD' (локально) — от него считается «просрочено» */
  today: string
  spaces: StatsSpace[]
  tasks: StatsTask[]
}

// ── Регулярные дела ────────────────────────────────────────

/** day — каждые N дней; week — каждые N недель (в выбранные дни); month — каждые N месяцев (такого-то числа). */
export type RepeatUnit = 'day' | 'week' | 'month'

export interface RoutineStep {
  id: string
  routineId: string
  title: string
  /** Отмечен в текущем периоде */
  done: boolean
  position: number
}

export interface Routine {
  id: string
  /** Паук, к которому относится, или null */
  nodeId: string | null
  title: string
  description: string
  priority: Priority
  tags: string[]
  unit: RepeatUnit
  /** Каждые N единиц (1 — каждый день/неделю/месяц) */
  every: number
  /** Для недели: дни 1–7 (пн–вс); пусто — день начала */
  weekdays: number[]
  /** Для месяца: число 1–31; null — число начала */
  monthDay: number | null
  /** С какого дня 'YYYY-MM-DD' */
  startDate: string
  /** Напомнить в 'HH:mm' в день, когда надо сделать; null — без напоминания */
  time: string | null
  position: number
  createdAt: string
  updatedAt: string
  /** Текущий период: дата, когда надо было/надо сделать; null — ещё не началось */
  period: string | null
  /** Следующий раз 'YYYY-MM-DD' */
  next: string
  /** Сделать нужно сегодня */
  dueToday: boolean
  /** Сделано в текущем периоде */
  done: boolean
  /** Прошлые периоды (старые → новые, без текущего): сделано или нет */
  history: boolean[]
  steps: RoutineStep[]
}

export interface NewRoutine {
  title: string
  nodeId?: string | null
  unit?: RepeatUnit
  every?: number
  weekdays?: number[]
  monthDay?: number | null
  startDate?: string
  time?: string | null
}

export type RoutinePatch = Partial<
  Pick<
    Routine,
    'title' | 'description' | 'priority' | 'tags' | 'nodeId' | 'unit' | 'every' | 'weekdays' | 'monthDay' | 'startDate' | 'time'
  >
>

// ── Цели ───────────────────────────────────────────────────

/** pending — не достигнуто (пока), achieved — достигнуто, postponed — перенесено. */
export type GoalStatus = 'pending' | 'achieved' | 'postponed'

export interface Goal {
  id: string
  title: string
  description: string
  /** Срок 'YYYY-MM-DD' — по желанию */
  dueDate: string | null
  status: GoalStatus
  position: number
  createdAt: string
  updatedAt: string
}

export type GoalPatch = Partial<Pick<Goal, 'title' | 'description' | 'dueDate' | 'status'>>

// ── Резервные копии ────────────────────────────────────────

export interface BackupInfo {
  name: string
  size: number
  createdAt: string
}

// ── Методы ─────────────────────────────────────────────────

export interface ApiMethods {
  'system.info': () => SystemInfo
  'system.openDataFolder': () => void

  /** Паутина: главная (без аргумента/null) или вложенная — паука parentId. */
  'map.load': (parentId?: string | null) => MapData
  'map.saveViewport': (v: Viewport, parentId?: string | null) => void
  /** Одна карта: главные пауки и дети раскрытых. focusId — его предки раскрываются, чтобы он был виден. */
  'map.tree': (expanded: string[], focusId?: string | null) => MapTree

  'nodes.get': (id: string) => MapNode
  'nodes.create': (input: NewNode) => MapNode
  'nodes.update': (id: string, patch: NodePatch) => MapNode
  'nodes.move': (moves: { id: string; x: number; y: number }[]) => void
  /** Удалить узлы. Паука, внутри которого (на любой глубине) есть задачи, записи, файлы или дела, удалить нельзя — ошибка. */
  'nodes.remove': (ids: string[]) => void
  /** Что мешает удалить пауков: только те, внутри которых есть данные. */
  'nodes.contents': (ids: string[]) => NodeContents[]

  'edges.create': (input: NewEdge) => MapEdge
  'edges.remove': (ids: string[]) => void

  'board.load': (nodeId: string) => BoardData

  'columns.create': (nodeId: string, title: string) => Column
  'columns.update': (id: string, patch: ColumnPatch) => Column
  'columns.remove': (id: string) => void
  'columns.reorder': (nodeId: string, orderedIds: string[]) => void

  'tasks.create': (input: { nodeId: string; columnId: string; title: string }) => Task
  'tasks.update': (id: string, patch: TaskPatch) => Task
  /** Переместить задачу в колонку; orderedIds — итоговый порядок задач в этой колонке. */
  'tasks.move': (id: string, columnId: string, orderedIds: string[]) => void
  'tasks.remove': (id: string) => void

  'steps.create': (taskId: string, title: string) => Step
  'steps.update': (id: string, patch: StepPatch) => Step
  'steps.remove': (id: string) => void

  // Календарь (src/main/features/calendar.ts)
  /** Задачи со сроком и отметки дней в диапазоне дат [from, to] включительно ('YYYY-MM-DD'). */
  /** nodeId — только задачи и дела этого паука (календарь модуля); без него — всё. */
  'calendar.range': (from: string, to: string, nodeId?: string | null) => CalendarData
  'calendar.setMark': (date: string, patch: Partial<Omit<DayMark, 'date'>>) => DayMark

  // Напоминания (src/main/features/reminders.ts)
  /** Предстоящие и недавние напоминания, по времени. */
  'reminders.list': () => ReminderItem[]

  // Поиск (src/main/features/search.ts)
  'search.query': (q: string) => SearchResult[]

  // Резервные копии и перенос (src/main/features/backup.ts)
  /** Сохранить все данные в файл (диалог «Сохранить как»). Возвращает путь или null при отмене. */
  'backup.export': () => Promise<string | null>
  /** Загрузить данные из файла (диалог «Открыть»), текущие данные сначала бэкапятся. true — загружено. */
  'backup.import': () => Promise<boolean>
  'backup.list': () => BackupInfo[]
  'backup.restore': (name: string) => boolean
  'backup.openFolder': () => void
  /** Удалить все данные (кроме центральной карточки и настроек). Перед этим — копия; возвращает её имя. */
  'backup.wipe': () => string

  // Свой значок программы (src/main/features/appearance.ts) — хранится только в локальной базе
  /** Свой значок как PNG data URL или null (стандартный паук). */
  'appearance.getIcon': () => string | null
  /** Выбрать картинку (диалог). Возвращает новый значок или null при отмене. */
  'appearance.pickIcon': () => string | null
  'appearance.resetIcon': () => void
  // Свои дела в календаре (src/main/features/events.ts)
  'events.create': (input: NewCalEvent) => CalEvent
  'events.update': (id: string, patch: CalEventPatch) => CalEvent
  'events.remove': (id: string) => void

  // Библиотека модуля/базы данных (src/main/features/library.ts)
  'library.load': (nodeId: string) => LibSection[]
  'library.createSection': (nodeId: string, title: string) => LibSection
  'library.updateSection': (id: string, patch: LibSectionPatch) => LibSection
  'library.removeSection': (id: string) => void
  'library.reorderSections': (nodeId: string, orderedIds: string[]) => void
  'library.createBlock': (sectionId: string, input: NewLibBlock) => LibBlock
  'library.updateBlock': (id: string, patch: LibBlockPatch) => LibBlock
  'library.removeBlock': (id: string) => void
  /** Перенести блоки (в т. ч. в другой раздел): итоговый порядок блоков раздела sectionId. */
  'library.reorderBlocks': (sectionId: string, orderedIds: string[]) => void

  // Копирование задач и библиотеки между пауками (src/main/features/copy.ts) — копии независимы от оригинала
  /** Все пауки-пространства с числом задач и разделов библиотеки. */
  'copy.places': () => CopyPlace[]
  'copy.tasks': (taskIds: string[], targetNodeId: string, opts?: CopyTasksOptions) => Promise<CopyResult>
  'copy.library': (items: CopyLibraryItem[], targetNodeId: string, opts?: CopyLibraryOptions) => Promise<CopyResult>
  /** Отменить копирование: удалить всё, что оно создало. */
  'copy.undo': (result: CopyResult) => void

  // Сводка задач для главного экрана (src/main/features/stats.ts)
  'stats.overview': () => StatsOverview

  // Регулярные дела (src/main/features/routines.ts)
  'routines.list': () => Routine[]
  'routines.create': (input: NewRoutine) => Routine
  'routines.update': (id: string, patch: RoutinePatch) => Routine
  'routines.remove': (id: string) => void
  /** Отметить «сделано / не сделано» в текущем периоде. */
  'routines.setDone': (id: string, done: boolean) => Routine
  'routines.reorder': (orderedIds: string[]) => void
  'routines.addStep': (routineId: string, title: string) => Routine
  'routines.updateStep': (stepId: string, patch: { title?: string; done?: boolean }) => Routine
  'routines.removeStep': (stepId: string) => Routine

  // Цели (src/main/features/goals.ts)
  'goals.list': () => Goal[]
  'goals.create': (title: string) => Goal
  'goals.update': (id: string, patch: GoalPatch) => Goal
  'goals.remove': (id: string) => void
  'goals.reorder': (orderedIds: string[]) => void

  // Доступ агентов через MCP (src/main/features/agents.ts)
  'agents.getAccess': () => AgentAccess
  'agents.setAccess': (access: AgentAccess) => AgentAccess

  // Вложения (src/main/features/attachments.ts): файлы лежат в папке рядом с базой, в базе — только описание
  'attachments.list': (owner: AttachmentOwner) => Attachment[]
  /** Выбрать файлы в диалоге и прикрепить. Возвращает добавленные (пусто при отмене). */
  'attachments.pick': (owner: AttachmentOwner) => Promise<Attachment[]>
  /** Прикрепить файлы по путям (перетаскивание из проводника). */
  'attachments.addPaths': (owner: AttachmentOwner, paths: string[]) => Promise<Attachment[]>
  /** Прикрепить данные (вставка из буфера обмена). */
  'attachments.addData': (owner: AttachmentOwner, name: string, mime: string, data: Uint8Array) => Promise<Attachment>
  'attachments.rename': (id: string, name: string) => Attachment
  'attachments.remove': (id: string) => void
  /** Открыть в программе по умолчанию (видео — в проигрывателе и т. п.). */
  'attachments.open': (id: string) => void
  'attachments.reveal': (id: string) => void
  /** Сохранить копию файла (диалог). Путь или null при отмене. */
  'attachments.saveAs': (id: string) => Promise<string | null>

  /** Настройки фона-паутины (null — по умолчанию). */
  'appearance.getWeb': () => WebStyle | null
  'appearance.setWeb': (style: WebStyle | null) => void
}

/** Владелец вложения: задача или пространство/заметка. */
export type AttachmentOwner = { taskId: string } | { nodeId: string }

export type AttachmentKind = 'image' | 'video' | 'audio' | 'pdf' | 'other'

export interface Attachment {
  id: string
  taskId: string | null
  nodeId: string | null
  /** Имя, которое видит пользователь (с расширением) */
  name: string
  mime: string
  kind: AttachmentKind
  /** Размер в байтах */
  size: number
  createdAt: string
  /** Адрес для показа в программе: spider-file://f/<id> */
  url: string
  /** Файла нет в папке (например, удалён вручную) */
  missing: boolean
}

/** Фон-паутина: множители относительно стандартного вида (1 = как по умолчанию). */
export interface WebStyle {
  /** Яркость нитей, 0..3 */
  brightness: number
  /** Толщина нитей, 0.5..3 */
  thickness: number
  /** Капельки росы, 0..3 */
  dew: number
  /** Свечение в центре, 0..3 */
  glow: number
}

export type Method = keyof ApiMethods

/** События, которые программа (main) шлёт в интерфейс. */
export interface AppEvents {
  /** Открыть задачу (например, клик по уведомлению-напоминанию). */
  'open-task': { nodeId: string; taskId: string }
  /** Данные заменены целиком (импорт/восстановление) — перечитать всё. */
  'data-replaced': Record<string, never>
  /** Данные изменились снаружи (например, агент через MCP записал в базу) — тихо перечитать текущий экран. */
  'data-changed': Record<string, never>
  /** Открыть день в календаре (клик по уведомлению о своём деле). */
  'open-calendar': { date: string }
  /** Открыть регулярное дело (клик по уведомлению). */
  'open-routine': { id: string }
}

export type AppEvent = keyof AppEvents

export interface SpiderApi {
  invoke<M extends Method>(
    method: M,
    ...args: Parameters<ApiMethods[M]>
  ): Promise<Awaited<ReturnType<ApiMethods[M]>>>
  /** Подписка на событие из main. Возвращает функцию отписки. */
  on<E extends AppEvent>(event: E, cb: (payload: AppEvents[E]) => void): () => void
  /** Путь к файлу на диске для перетаскивания из проводника (File из события drop). */
  pathForFile(file: File): string
}

/** Единственный IPC-канал вызовов: (метод, ...аргументы). */
export const RPC_CHANNEL = 'rpc'
/** Канал событий main → renderer: (имя события, данные). */
export const EVENT_CHANNEL = 'app-event'
