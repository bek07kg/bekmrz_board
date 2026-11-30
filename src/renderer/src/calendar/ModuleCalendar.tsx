import { CalendarView } from './CalendarView'

/**
 * Календарь модуля (вкладка «Календарь»): задачи его доски со сроком + свои дела этого модуля.
 * Новые дела создаются с nodeId модуля. Занимает всю высоту родителя.
 */
export function ModuleCalendar({ nodeId }: { nodeId: string }) {
  return <CalendarView key={nodeId} nodeId={nodeId} embedded />
}
