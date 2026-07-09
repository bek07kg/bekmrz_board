export interface Status {
  id: string
  title: string
  /** Акцентный цвет статуса (hex) */
  color: string
}

/** Модуль внутри проекта — контейнер, в котором лежат воронки задач. */
export interface Module {
  id: string
  projectId: string
  title: string
  /** Акцентный цвет модуля (hex) */
  color: string
  createdAt: number
}

/** Задача внутри модуля проекта. У задачи может быть несколько статусов одновременно. */
export interface Task {
  id: string
  projectId: string
  /** id модуля, к которому относится задача */
  moduleId: string
  title: string
  description: string
  /** Прогресс 0..100 */
  progress: number
  /** ISO-дата начала, напр. "2026-07-10" */
  startDate: string | null
  /** ISO-дата окончания (дедлайн) */
  endDate: string | null
  tags: string[]
  /** id статусов задачи — их может быть несколько */
  statusIds: string[]
  createdAt: number
}

/** Проект = отдельная страница с доской задач и календарём. */
export interface Project {
  id: string
  title: string
  /** Клиент / заказчик проекта */
  client: string
  /** Акцентный цвет (hex) */
  color: string
  /** Логотип — data URL загруженного изображения (или null) */
  logo: string | null
  /** Основной статус проекта (id из statuses) или null */
  statusId: string | null
  /** Второй статус проекта (необязательный), напр. «Доработка» вместе с «Завершено» */
  statusId2: string | null
  /** Срок проекта: начало / окончание */
  startDate: string | null
  endDate: string | null
  createdAt: number
}

/** Отметка на конкретном дне календаря проекта. */
export interface DayMark {
  important?: boolean
  /** Напоминание (браузерное уведомление в этот день) */
  reminder?: boolean
  note?: string
}

export interface BoardState {
  statuses: Status[]
  projects: Project[]
  modules: Module[]
  tasks: Task[]
  /** Отметки дней (общие по дате). Ключ: `YYYY-MM-DD` */
  dayMarks: Record<string, DayMark>
}

/** Палитра цветов для проектов и статусов. */
export const PALETTE = [
  '#8b5cf6',
  '#7c6cff',
  '#38bdf8',
  '#22d3ee',
  '#34d399',
  '#f59e0b',
  '#fb7185',
  '#f43f5e',
  '#ec4899',
  '#a78bfa',
]
