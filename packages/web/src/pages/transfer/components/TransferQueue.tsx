import type { QueueItem } from '../useTransferQueue'

export type { QueueItem } from '../useTransferQueue'

interface TransferQueueProps {
  items: QueueItem[]
  onRetry: (code: string, force: boolean) => void
  onClear: () => void
}

function StatusCell({ item, onRetry }: { item: QueueItem; onRetry: (code: string, force: boolean) => void }) {
  switch (item.status) {
    case 'waiting':
      return <span className="text-xs text-gray-400">排队中</span>
    case 'running':
      return <span className="text-xs text-blue-600">搬运中...</span>
    case 'success':
      return (
        <span className="text-xs text-green-600">
          ✓ 成功 <span className="text-gray-400">编码 <span>{item.newCode}</span></span>
        </span>
      )
    case 'failed':
      return (
        <span className="inline-flex items-center gap-2 text-xs">
          <span className="text-red-500">✗ 失败</span>
          <span className="text-gray-400 truncate max-w-[16rem]" title={item.error}>{item.error}</span>
          <button onClick={() => onRetry(item.code, false)} className="text-blue-600 hover:text-blue-800 shrink-0">重试</button>
        </span>
      )
    case 'duplicate':
      return (
        <span className="inline-flex items-center gap-2 text-xs">
          <span className="text-amber-600">已搬运过</span>
          <button onClick={() => onRetry(item.code, true)} className="text-blue-600 hover:text-blue-800 shrink-0">仍然搬运</button>
        </span>
      )
  }
}

/** 搬运执行队列：逐件状态实时刷新，失败可重试，重复可强制 */
export default function TransferQueue({ items, onRetry, onClear }: TransferQueueProps) {
  const successCount = items.filter((i) => i.status === 'success').length
  const allDone = items.every((i) => i.status !== 'waiting' && i.status !== 'running')

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium text-gray-700">
          搬运队列 <span className="text-gray-400 font-normal">{successCount} / {items.length}</span>
        </h3>
        {allDone && (
          <button onClick={onClear} className="text-xs text-gray-400 hover:text-gray-600">清空记录</button>
        )}
      </div>
      <ul className="divide-y divide-gray-50">
        {items.map((item) => (
          <li key={item.code} className="flex items-center justify-between gap-3 py-2">
            <span className="text-sm text-gray-700 truncate">{item.description || item.code}</span>
            <span className="flex items-center gap-2 shrink-0">
              <span className="text-xs text-gray-400">¥{item.price}</span>
              <StatusCell item={item} onRetry={onRetry} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
