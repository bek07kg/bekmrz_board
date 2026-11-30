import { CheckSquare, LayoutGrid } from 'lucide-react'
import { useNavigate } from '../nav'
import { parseMentions, type MentionTarget } from './mentions'

/** Текст с кликабельными @-упоминаниями. */
export function MentionText({ text, className = '' }: { text: string; className?: string }) {
  const navigate = useNavigate()
  const go = (t: MentionTarget) =>
    t.kind === 'space'
      ? navigate({ screen: 'space', nodeId: t.nodeId })
      : navigate({ screen: 'space', nodeId: t.nodeId, taskId: t.taskId })

  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {parseMentions(text).map((s, i) =>
        s.type === 'text' ? (
          <span key={i}>{s.text}</span>
        ) : (
          <MentionChip key={i} title={s.title} kind={s.target.kind} onClick={() => go(s.target)} />
        ),
      )}
    </div>
  )
}

export function MentionChip({
  title,
  kind,
  onClick,
}: {
  title: string
  kind: 'space' | 'task'
  onClick?: () => void
}) {
  const Icon = kind === 'space' ? LayoutGrid : CheckSquare
  return (
    <button
      type="button"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.()
      }}
      className="mention-chip"
      title={kind === 'space' ? 'Открыть пространство' : 'Открыть задачу'}
    >
      <Icon size={12} />
      {title}
    </button>
  )
}
