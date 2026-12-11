import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { MessageContext, type MessageApi, type MessageType } from './message-context'

interface MessageItem {
  id: number
  type: MessageType
  text: string
}

const DURATION_MS = 3000

// antd 风格图标（CheckCircleFilled / CloseCircleFilled / InfoCircleFilled）
const TYPE_ICON: Record<MessageType, { color: string; path: string }> = {
  success: {
    color: '#52c41a',
    path: 'M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm193.5 301.7l-210.6 292a31.8 31.8 0 01-51.7 0L318.5 484.9c-3.8-5.3 0-12.7 6.5-12.7h46.9c10.2 0 19.9 4.9 25.9 13.3l71.2 98.8 157.2-218c6-8.3 15.6-13.3 25.9-13.3H699c6.5 0 10.3 7.4 6.5 12.7z',
  },
  error: {
    color: '#ff4d4f',
    path: 'M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm165.4 618.2l-66-.3L512 563.4l-99.3 118.4-66.1.3c-4.4 0-8-3.5-8-8 0-1.9.7-3.7 1.9-5.2l130.1-155L340.5 359a8.32 8.32 0 01-1.9-5.2c0-4.4 3.6-8 8-8l66.1.3L512 464.6l99.3-118.4 66-.3c4.4 0 8 3.5 8 8 0 1.9-.7 3.7-1.9 5.2L553.5 514l130 155c1.2 1.5 1.9 3.3 1.9 5.2 0 4.4-3.6 8-8 8z',
  },
  info: {
    color: '#1677ff',
    path: 'M512 64C264.6 64 64 264.6 64 512s200.6 448 448 448 448-200.6 448-448S759.4 64 512 64zm32 664c0 4.4-3.6 8-8 8h-48c-4.4 0-8-3.6-8-8V456c0-4.4 3.6-8 8-8h48c4.4 0 8 3.6 8 8v272zm-32-344a48 48 0 110-96 48 48 0 010 96z',
  },
}

function NoticeIcon({ type }: { type: MessageType }) {
  const icon = TYPE_ICON[type]
  return (
    <svg viewBox="0 0 1024 1024" width="16" height="16" fill={icon.color} aria-hidden="true" className="mr-2 shrink-0">
      <path d={icon.path} />
    </svg>
  )
}

export function MessageProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<MessageItem[]>([])

  const push = useCallback((type: MessageType, text: string) => {
    const id = Date.now() + Math.random()
    setItems((prev) => [...prev, { id, type, text }])
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id))
    }, DURATION_MS)
  }, [])

  const api = useMemo<MessageApi>(() => ({
    success: (text) => push('success', text),
    error: (text) => push('error', text),
    info: (text) => push('info', text),
  }), [push])

  return (
    <MessageContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed inset-x-0 top-2 z-[90] flex flex-col items-center gap-2 px-4">
          {items.map((item) => (
            <div
              key={item.id}
              role={item.type === 'error' ? 'alert' : 'status'}
              className="antd-message-notice pointer-events-auto inline-flex max-w-[calc(100vw-2rem)] animate-message-in items-center rounded-lg bg-white px-3 py-[9px] text-sm text-[rgba(0,0,0,0.88)]"
            >
              <NoticeIcon type={item.type} />
              <span className="min-w-0 break-words">{item.text}</span>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </MessageContext.Provider>
  )
}
