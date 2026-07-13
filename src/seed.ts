import type { BoardState, Module, Status } from './types'

let n = 0
const id = (p: string) => `${p}-${Date.now().toString(36)}-${n++}`

/**
 * Каноничный набор и ПОРЯДОК статусов воронки:
 * Новый → Срочно → Доработка → В работе → На проверке → Завершено.
 * Единый источник правды — используется и в сиде, и при загрузке (reconcile).
 */
export const SEED_STATUSES: Status[] = [
  { id: 'new', title: 'Новый', color: '#a78bfa' },
  { id: 'urgent', title: 'Срочно', color: '#fb7185' },
  { id: 'rework', title: 'Доработка', color: '#fb923c' },
  { id: 'progress', title: 'В работе', color: '#fbbf24' },
  { id: 'review', title: 'На проверке', color: '#38bdf8' },
  { id: 'done', title: 'Завершено', color: '#34d399' },
]

/** Стартовые данные: статусы + проекты (с логотипом/статусом/сроками) и задачи. */
export function createSeedState(): BoardState {
  const now = Date.now()
  const day = 86_400_000

  const statuses = SEED_STATUSES

  const p1 = id('pr')
  const p2 = id('pr')
  const p3 = id('pr')
  const p4 = id('pr')

  const projects = [
    {
      id: p1,
      title: 'Редизайн сайта «Аврора»',
      client: 'ООО Аврора',
      color: '#7c6cff',
      logo: null,
      statusId: 'progress',
      statusId2: null,
      startDate: iso(now - 5 * day),
      endDate: iso(now + 25 * day),
      createdAt: now - 20 * day,
    },
    {
      id: p2,
      title: 'Приложение доставки',
      client: 'FoodExpress',
      color: '#f59e0b',
      logo: null,
      statusId: 'progress',
      statusId2: 'urgent',
      startDate: iso(now - 2 * day),
      endDate: iso(now + 40 * day),
      createdAt: now - 12 * day,
    },
    {
      id: p3,
      title: 'CRM-интеграция с 1С',
      client: 'ТехноПром',
      color: '#22d3ee',
      logo: null,
      statusId: 'review',
      statusId2: null,
      startDate: iso(now - 10 * day),
      endDate: iso(now + 12 * day),
      createdAt: now - 8 * day,
    },
    {
      id: p4,
      title: 'Брендинг «Зерно»',
      client: 'Кофейня «Зерно»',
      color: '#ec4899',
      logo: null,
      statusId: 'done',
      statusId2: 'rework',
      startDate: iso(now - 30 * day),
      endDate: iso(now - 2 * day),
      createdAt: now - 30 * day,
    },
  ]

  // Модули внутри проектов
  const module = (
    mid: string,
    projectId: string,
    title: string,
    color: string,
  ): Module => ({ id: mid, projectId, title, color, createdAt: now })

  // Аврора
  const m1a = id('m'), m1b = id('m')
  // Доставка
  const m2a = id('m'), m2b = id('m')
  // CRM
  const m3a = id('m')
  // Брендинг
  const m4a = id('m')

  const modules: Module[] = [
    module(m1a, p1, 'Дизайн', '#8b5cf6'),
    module(m1b, p1, 'Frontend', '#38bdf8'),
    module(m2a, p2, 'iOS-приложение', '#f59e0b'),
    module(m2b, p2, 'Backend', '#34d399'),
    module(m3a, p3, 'Интеграция', '#22d3ee'),
    module(m4a, p4, 'Айдентика', '#ec4899'),
  ]

  const step = (title: string, done: boolean) => ({
    id: id('s'),
    title,
    done,
  })

  const task = (
    projectId: string,
    moduleId: string,
    title: string,
    statusIds: string[],
    progress: number,
    startDays: number | null,
    endDays: number | null,
    tags: string[] = [],
    steps: { id: string; title: string; done: boolean }[] = [],
  ) => ({
    id: id('t'),
    projectId,
    moduleId,
    title,
    description: '',
    steps,
    progress,
    startDate: startDays === null ? null : iso(now + startDays * day),
    endDate: endDays === null ? null : iso(now + endDays * day),
    tags,
    statusIds,
    createdAt: now,
  })

  const tasks = [
    // Аврора · Дизайн (пример с шагами: 2 из 5 → прогресс 40%)
    task(p1, m1a, 'Прототип главной страницы', ['progress'], 40, -2, 5, ['ux'], [
      step('Собрать референсы', true),
      step('Каркас (wireframe)', true),
      step('Макет главной', false),
      step('Адаптив', false),
      step('Согласовать с клиентом', false),
    ]),
    task(p1, m1a, 'Дизайн-система', ['new'], 0, 3, 14, ['ui']),
    // Аврора · Frontend
    task(p1, m1b, 'Вёрстка лендинга', ['new'], 0, 10, 21),

    // Доставка · iOS
    task(p2, m2a, 'Экран оформления заказа', ['urgent'], 60, -1, 3, ['ios']),
    task(p2, m2a, 'Push-уведомления', ['new'], 0, 8, 18),
    // Доставка · Backend
    task(p2, m2b, 'Интеграция оплаты', ['review'], 80, 2, 7, ['api']),

    // CRM · Интеграция
    task(p3, m3a, 'Синхронизация сделок', ['progress'], 55, -3, 9, ['backend']),
    task(p3, m3a, 'Складские остатки', ['rework'], 90, 4, 12, ['1С']),

    // Брендинг · Айдентика
    task(p4, m4a, 'Логотип', ['done'], 100, -20, -3),
    task(p4, m4a, 'Брендбук', ['review'], 70, 1, 6, ['гайдлайны']),
  ]

  return { statuses, projects, modules, tasks, dayMarks: {} }
}

function iso(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}
