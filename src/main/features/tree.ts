import { relayoutChildren } from '../../shared/treeLayout'
import { db, tx, type Row } from '../repo'

const TREE_LAYOUT_KEY = 'tree_layout_v2'

/**
 * Один раз: вложенные паутины теперь раскрываются на одной карте. Раньше дети стояли вокруг
 * большого центра своей паутины, теперь их координаты — относительно родителя: раскладываем веером.
 */
export function ensureTreeLayout(): void {
  const done = db().prepare('SELECT 1 FROM app_meta WHERE key = ?').get(TREE_LAYOUT_KEY)
  if (done) return
  tx(() => {
    const rows = db().prepare('SELECT id, kind, x, y, parent_id FROM nodes').all() as Row[]
    const moved = relayoutChildren(
      rows.map((r) => ({
        id: String(r.id),
        kind: String(r.kind),
        x: Number(r.x),
        y: Number(r.y),
        parentId: (r.parent_id as string | null) ?? null,
      })),
    )
    const upd = db().prepare('UPDATE nodes SET x = ?, y = ? WHERE id = ?')
    for (const [id, p] of moved) upd.run(p.x, p.y, id)
    db().prepare('INSERT INTO app_meta (key, value) VALUES (?, ?)').run(TREE_LAYOUT_KEY, '1')
  })
}
