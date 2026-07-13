import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BoardState, DayMark, Module, Project, Status, Task } from './types'
import { PALETTE } from './types'
import { createSeedState, SEED_STATUSES } from './seed'
import { supabase, clientId } from './supabase'

const STORAGE_KEY = 'bekmrz-board:v7'

const uidLocal = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/**
 * Гарантирует, что у каждого проекта есть хотя бы один модуль, и что каждая
 * задача привязана к существующему модулю своего проекта. Нужно для миграции
 * старых данных (в которых модулей не было).
 */
function reconcileModules(
  projects: Project[],
  modules: Module[],
  tasks: Task[],
): { modules: Module[]; tasks: Task[] } {
  const nextModules = [...modules]
  // первый модуль для каждого проекта (создаём при отсутствии)
  const firstOf: Record<string, string> = {}
  for (const m of nextModules) {
    if (!firstOf[m.projectId]) firstOf[m.projectId] = m.id
  }
  for (const p of projects) {
    if (!firstOf[p.id]) {
      const m: Module = {
        id: uidLocal('m'),
        projectId: p.id,
        title: 'Основной',
        color: p.color,
        createdAt: p.createdAt ?? 0,
      }
      nextModules.push(m)
      firstOf[p.id] = m.id
    }
  }
  const validModuleIds = new Set(nextModules.map((m) => m.id))
  const nextTasks = tasks.map((t) =>
    validModuleIds.has(t.moduleId)
      ? t
      : { ...t, moduleId: firstOf[t.projectId] ?? '' },
  )
  return { modules: nextModules, tasks: nextTasks }
}

/**
 * Переводит отметки дней к ОБЩИМ ключам по дате (`YYYY-MM-DD`).
 * Старый формат ключа был `projectId|iso` — сливаем такие отметки в дату
 * (important/reminder по «или», заметки склеиваем).
 */
function reconcileDayMarks(
  stored: Record<string, DayMark> | undefined,
): Record<string, DayMark> {
  const out: Record<string, DayMark> = {}
  if (!stored) return out
  for (const [key, mark] of Object.entries(stored)) {
    const iso = key.includes('|') ? key.split('|')[1] : key
    if (!iso) continue
    const cur = out[iso] ?? {}
    const note = [cur.note, mark.note].filter(Boolean).join('\n') || undefined
    out[iso] = {
      important: cur.important || mark.important || undefined,
      reminder: cur.reminder || mark.reminder || undefined,
      note,
    }
  }
  return out
}

/**
 * Приводит статусы к каноничному ПОРЯДКУ (и обновляет их title/color)
 * из SEED_STATUSES, сохраняя возможные пользовательские статусы в конце.
 * Нужно, чтобы порядок воронки всегда был правильным, даже если в
 * localStorage сохранён старый порядок.
 */
function reconcileStatuses(stored: Status[]): Status[] {
  const known = SEED_STATUSES.filter((cs) =>
    stored.some((s) => s.id === cs.id),
  ).map((cs) => ({ ...cs }))
  const customs = stored.filter(
    (s) => !SEED_STATUSES.some((cs) => cs.id === s.id),
  )
  return [...known, ...customs]
}

/** Проверка, что объект похож на корректный BoardState. */
function isValidState(parsed: unknown): parsed is BoardState {
  const p = parsed as BoardState | null
  return Boolean(
    p?.statuses?.length &&
      Array.isArray(p.projects) &&
      Array.isArray(p.tasks),
  )
}

/** Приводит любой (локальный или удалённый) стейт к каноничному виду. */
function normalizeState(parsed: BoardState): BoardState {
  const { modules, tasks } = reconcileModules(
    parsed.projects,
    Array.isArray(parsed.modules) ? parsed.modules : [],
    parsed.tasks,
  )
  return {
    ...parsed,
    statuses: reconcileStatuses(parsed.statuses),
    modules,
    // гарантируем массив шагов у каждой задачи (миграция старых данных)
    tasks: tasks.map((t) => ({
      ...t,
      steps: Array.isArray(t.steps) ? t.steps : [],
    })),
    dayMarks: reconcileDayMarks(parsed.dayMarks),
  }
}

/** Стартовое состояние из localStorage-кэша (для мгновенной отрисовки) или seed. */
function loadLocal(): BoardState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (isValidState(parsed)) return normalizeState(parsed)
    }
  } catch {
    /* игнорируем повреждённые данные */
  }
  return createSeedState()
}

const uid = (p: string) =>
  `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

/** Сохраняет всю доску пользователя в Supabase (upsert одной JSON-строки). */
async function pushRemote(
  userId: string,
  state: BoardState,
  ts: number,
): Promise<boolean> {
  const { error } = await supabase.from('boards').upsert(
    {
      user_id: userId,
      data: state,
      last_client: clientId,
      updated_at: new Date(ts).toISOString(),
    },
    { onConflict: 'user_id' },
  )
  if (error) {
    console.warn('Supabase save error:', error.message)
    return false
  }
  return true
}

/**
 * @param userId id вошедшего пользователя (или null, если не авторизован).
 *   При наличии userId доска грузится/сохраняется в Supabase (таблица `boards`,
 *   один JSON на пользователя) и синхронизируется между устройствами через
 *   realtime. localStorage используется как офлайн-кэш и для мгновенной отрисовки.
 */
export function useBoard(userId: string | null) {
  const [state, setState] = useState<BoardState>(loadLocal)

  // Свежие ссылки для async-колбэков без лишних зависимостей эффектов
  const stateRef = useRef(state)
  stateRef.current = state
  const userIdRef = useRef(userId)
  userIdRef.current = userId
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // updated_at (мс) последнего известного удалённого стейта
  const remoteTsRef = useRef(0)
  // есть несохранённые ЛОКАЛЬНЫЕ правки (тогда входящее из облака НЕ затираем)
  const dirtyRef = useRef(false)
  // счётчик правок — чтобы корректно снимать dirty после гонок push
  const localVersionRef = useRef(0)
  // помечается ПЕРЕД setState, вызванным действием пользователя. Только такие
  // изменения уходят в облако. Начальный кэш при загрузке и данные из облака
  // этот флаг НЕ ставят → они никогда не отправляются обратно (иначе телефон
  // при заходе затирал бы данные, созданные на ПК).
  const userEditRef = useRef(false)

  /** setState для ПРАВОК ПОЛЬЗОВАТЕЛЯ (помечает изменение как «своё» → в облако). */
  const mutate = (updater: (prev: BoardState) => BoardState) => {
    userEditRef.current = true
    setState(updater)
  }

  /** Применить удалённый стейт (НЕ помечаем как правку → обратно не уйдёт). */
  const applyRemote = (data: BoardState, ts: number) => {
    remoteTsRef.current = ts
    setState(normalizeState(data))
  }

  /** Запланировать отправку текущего стейта в облако (debounce). */
  const scheduleSave = () => {
    const uid = userIdRef.current
    if (!uid) return
    dirtyRef.current = true
    const version = ++localVersionRef.current
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      const ts = Date.now()
      const ok = await pushRemote(uid, stateRef.current, ts)
      if (ok) {
        remoteTsRef.current = ts
        // снимаем флаг только если с тех пор не было новых правок
        if (version === localVersionRef.current) dirtyRef.current = false
      }
    }, 600)
  }

  // Загрузка доски пользователя из Supabase (или заливка локальной как стартовой)
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    ;(async () => {
      const { data, error } = await supabase
        .from('boards')
        .select('data, updated_at')
        .eq('user_id', userId)
        .maybeSingle()
      if (cancelled) return
      if (error) {
        console.warn('Supabase load error:', error.message)
        return
      }
      if (data?.data && isValidState(data.data)) {
        const ts = data.updated_at ? Date.parse(data.updated_at) : 0
        // Применяем облачное, только если пользователь НЕ начал редактировать
        // до окончания загрузки (иначе только что созданное исчезло бы).
        if (!dirtyRef.current) applyRemote(data.data as BoardState, ts)
      } else {
        // строки ещё нет — заливаем текущую (локальную/seed) как стартовую
        const ts = Date.now()
        if (await pushRemote(userId, stateRef.current, ts)) {
          remoteTsRef.current = ts
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [userId])

  // Realtime: подхватываем изменения с других устройств
  useEffect(() => {
    if (!userId) return
    const channel = supabase
      .channel(`boards-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'boards',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as {
            data?: BoardState
            last_client?: string
            updated_at?: string
          }
          if (!row?.data || !isValidState(row.data)) return
          if (row.last_client === clientId) return // наш же апдейт
          const ts = row.updated_at ? Date.parse(row.updated_at) : 0
          if (ts <= remoteTsRef.current) return // не новее известного — игнор
          if (dirtyRef.current) return // есть несохранённые правки — не затираем
          applyRemote(row.data, ts)
        },
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId])

  // Локальный кэш всегда; отправка в облако ТОЛЬКО если изменение сделал
  // пользователь (userEditRef). Начальный кэш и данные из облака не отправляются.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    } catch {
      /* переполнение хранилища — не критично */
    }
    if (userEditRef.current) {
      userEditRef.current = false
      scheduleSave()
    }
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state])

  const statusById = useMemo(() => {
    const map: Record<string, Status> = {}
    for (const s of state.statuses) map[s.id] = s
    return map
  }, [state.statuses])

  const tasksByProject = useMemo(() => {
    const map: Record<string, Task[]> = {}
    for (const p of state.projects) map[p.id] = []
    for (const t of state.tasks) {
      ;(map[t.projectId] ??= []).push(t)
    }
    return map
  }, [state])

  const modulesByProject = useMemo(() => {
    const map: Record<string, Module[]> = {}
    for (const p of state.projects) map[p.id] = []
    for (const m of state.modules) (map[m.projectId] ??= []).push(m)
    return map
  }, [state.projects, state.modules])

  // -------- Проекты -----------------------------------------------------
  const upsertProject = useCallback(
    (project: Partial<Project> & { id?: string }) => {
      mutate((prev) => {
        // Есть id и такой проект уже существует → обновляем (без дублей)
        if (project.id && prev.projects.some((p) => p.id === project.id)) {
          return {
            ...prev,
            projects: prev.projects.map((p) =>
              p.id === project.id ? { ...p, ...project } : p,
            ),
          }
        }
        // Новый проект. id генерируем сами и ставим ПОСЛЕДНИМ — чтобы
        // случайно переданный id не мог создать дубликат.
        const fresh: Project = {
          title: 'Новый проект',
          client: '',
          color: PALETTE[prev.projects.length % PALETTE.length],
          logo: null,
          statusId: null,
          statusId2: null,
          startDate: null,
          endDate: null,
          createdAt: Date.now(),
          ...project,
          id: uid('pr'),
        }
        return { ...prev, projects: [...prev.projects, fresh] }
      })
    },
    [],
  )

  const deleteProject = useCallback((projectId: string) => {
    mutate((prev) => ({
      ...prev,
      projects: prev.projects.filter((p) => p.id !== projectId),
      modules: prev.modules.filter((m) => m.projectId !== projectId),
      tasks: prev.tasks.filter((t) => t.projectId !== projectId),
    }))
  }, [])

  // -------- Модули ------------------------------------------------------
  const upsertModule = useCallback(
    (module: Partial<Module> & { id?: string; projectId: string }) => {
      mutate((prev) => {
        if (module.id && prev.modules.some((m) => m.id === module.id)) {
          return {
            ...prev,
            modules: prev.modules.map((m) =>
              m.id === module.id ? { ...m, ...module } : m,
            ),
          }
        }
        const fresh: Module = {
          title: 'Новый модуль',
          color: PALETTE[prev.modules.length % PALETTE.length],
          createdAt: Date.now(),
          ...module,
          id: uid('m'),
        }
        return { ...prev, modules: [...prev.modules, fresh] }
      })
    },
    [],
  )

  /** Удаляет модуль вместе с его задачами. Последний модуль проекта не удаляется. */
  const deleteModule = useCallback((moduleId: string) => {
    mutate((prev) => {
      const mod = prev.modules.find((m) => m.id === moduleId)
      if (!mod) return prev
      const siblings = prev.modules.filter(
        (m) => m.projectId === mod.projectId,
      )
      if (siblings.length <= 1) return prev // нельзя удалить последний модуль
      return {
        ...prev,
        modules: prev.modules.filter((m) => m.id !== moduleId),
        tasks: prev.tasks.filter((t) => t.moduleId !== moduleId),
      }
    })
  }, [])

  // -------- Задачи ------------------------------------------------------
  const upsertTask = useCallback(
    (task: Partial<Task> & { id?: string; projectId: string }) => {
      mutate((prev) => {
        if (task.id && prev.tasks.some((t) => t.id === task.id)) {
          return {
            ...prev,
            tasks: prev.tasks.map((t) =>
              t.id === task.id ? { ...t, ...task } : t,
            ),
          }
        }
        const fresh: Task = {
          title: 'Новая задача',
          description: '',
          progress: 0,
          startDate: null,
          endDate: null,
          tags: [],
          statusIds: [],
          steps: [],
          moduleId: '',
          createdAt: Date.now(),
          ...task,
          id: uid('t'),
        }
        return { ...prev, tasks: [...prev.tasks, fresh] }
      })
    },
    [],
  )

  const deleteTask = useCallback((taskId: string) => {
    mutate((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }))
  }, [])

  /** Единственный статус задачи (null = без статуса). Заменяет прежний. */
  const setTaskStatusSingle = useCallback(
    (taskId: string, statusId: string | null) => {
      mutate((prev) => ({
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId
            ? { ...t, statusIds: statusId ? [statusId] : [] }
            : t,
        ),
      }))
    },
    [],
  )

  /** Прикрепить/открепить задачу к конкретному дню (ставит даты в этот день). */
  const setTaskDay = useCallback((taskId: string, iso: string | null) => {
    mutate((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? { ...t, startDate: iso, endDate: iso } : t,
      ),
    }))
  }, [])

  // -------- Статусы -----------------------------------------------------
  const addStatus = useCallback((title: string, color: string) => {
    mutate((prev) => ({
      ...prev,
      statuses: [...prev.statuses, { id: uid('st'), title, color }],
    }))
  }, [])

  const updateStatus = useCallback((status: Status) => {
    mutate((prev) => ({
      ...prev,
      statuses: prev.statuses.map((s) => (s.id === status.id ? status : s)),
    }))
  }, [])

  const deleteStatus = useCallback((statusId: string) => {
    mutate((prev) => ({
      ...prev,
      statuses: prev.statuses.filter((s) => s.id !== statusId),
      tasks: prev.tasks.map((t) =>
        t.statusIds.includes(statusId)
          ? { ...t, statusIds: t.statusIds.filter((s) => s !== statusId) }
          : t,
      ),
    }))
  }, [])

  // -------- Отметки дней (общие по дате) --------------------------------
  const setDayMark = useCallback(
    (iso: string, patch: Partial<DayMark>) => {
      mutate((prev) => {
        const next = { ...(prev.dayMarks[iso] ?? {}), ...patch }
        const dayMarks = { ...prev.dayMarks }
        // если отметка пустая — убираем ключ
        if (!next.important && !next.reminder && !next.note) {
          delete dayMarks[iso]
        } else {
          dayMarks[iso] = next
        }
        return { ...prev, dayMarks }
      })
    },
    [],
  )

  const resetBoard = useCallback(() => mutate(() => createSeedState()), [])

  return {
    state,
    statusById,
    tasksByProject,
    modulesByProject,
    upsertProject,
    deleteProject,
    upsertModule,
    deleteModule,
    upsertTask,
    deleteTask,
    setTaskStatusSingle,
    setTaskDay,
    addStatus,
    updateStatus,
    deleteStatus,
    setDayMark,
    resetBoard,
  }
}
