import type { NodeContents } from '@shared/api'
import { plural } from './format'

/** «5 задач, 3 записи в библиотеке, 1 файл» — что лежит внутри паука. */
export function contentsText(c: NodeContents): string {
  return [
    c.tasks && `${c.tasks} ${plural(c.tasks, ['задача', 'задачи', 'задач'])}`,
    c.blocks && `${c.blocks} ${plural(c.blocks, ['запись', 'записи', 'записей'])} в библиотеке`,
    c.files && `${c.files} ${plural(c.files, ['файл', 'файла', 'файлов'])}`,
    c.events && `${c.events} ${plural(c.events, ['дело', 'дела', 'дел'])} в календаре`,
    c.notes && `${c.notes} ${plural(c.notes, ['заметка', 'заметки', 'заметок'])}`,
  ]
    .filter(Boolean)
    .join(', ')
}
