import { useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Bot, ShieldCheck } from 'lucide-react'
import doc from '../../../../docs/MCP.md?raw'
import { Modal } from '../ui/Modal'
import { highlightHtml, langFromFence } from '../viewers/highlight'
import { markdownToHtml } from '../viewers/markdown'
import { AgentsPanel } from './AgentsPanel'
import '../viewers/viewers.css'

type Tab = 'doc' | 'access'

/**
 * Кнопка «MCP» на панели карты: инструкция для агентов (docs/MCP.md — тот же файл, что в репозитории)
 * и настройки доступа агентов. У каждого блока кода — кнопка «Копировать».
 */
export function McpDocsButton() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<Tab>('doc')
  return (
    <>
      <button className="bar-btn" onClick={() => setOpen(true)} title="Подключение агентов через MCP: инструкция и доступ">
        <Bot size={16} /> MCP
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        width={940}
        title={
          <div className="flex items-center gap-3">
            <span>MCP — агенты</span>
            <div className="flex rounded-xl border border-white/[0.07] bg-white/[0.03] p-0.5 text-[12.5px] font-medium">
              <TabBtn on={tab === 'doc'} onClick={() => setTab('doc')}>
                <BookOpen size={13} /> Инструкция
              </TabBtn>
              <TabBtn on={tab === 'access'} onClick={() => setTab('access')}>
                <ShieldCheck size={13} /> Доступ
              </TabBtn>
            </div>
          </div>
        }
      >
        <div key={tab} className="m-tab">
          {tab === 'doc' ? <McpDoc /> : <AgentsPanel />}
        </div>
      </Modal>
    </>
  )
}

function TabBtn({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-[0.6rem] px-2.5 py-1 transition-colors duration-200 ${
        on ? 'bg-white text-black' : 'text-white/55 hover:text-white'
      }`}
    >
      {children}
    </button>
  )
}

function McpDoc() {
  const ref = useRef<HTMLElement>(null)
  const html = useMemo(() => markdownToHtml(doc, (code, info) => highlightHtml(code, langFromFence(info))), [])

  // кнопка «Копировать» у каждого блока кода (команды подключения, .mcp.json)
  useEffect(() => {
    const root = ref.current
    if (!root) return
    for (const pre of root.querySelectorAll<HTMLPreElement>('pre')) {
      if (pre.querySelector('.md-copy')) continue
      const btn = document.createElement('button')
      btn.className = 'md-copy'
      btn.textContent = 'Копировать'
      btn.onclick = () => {
        const text = pre.querySelector('code')?.textContent ?? pre.textContent ?? ''
        void navigator.clipboard.writeText(text.trim()).then(() => {
          btn.textContent = 'Скопировано ✓'
          btn.classList.add('is-done')
          setTimeout(() => {
            btn.textContent = 'Копировать'
            btn.classList.remove('is-done')
          }, 1600)
        })
      }
      pre.append(btn)
    }
  }, [html])

  return <article ref={ref} className="fv-md mcp-doc selectable" dangerouslySetInnerHTML={{ __html: html }} />
}
