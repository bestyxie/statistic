import { useState } from 'react'
import { api } from '../lib/api'
import { computeNewPrice, parsePriceInput } from '../lib/priceEdit'
import Modal from './ui/Modal'
import { useMessage } from './ui/useMessage'

/** 批量改价目标：productId 为本地商品 ID，label 用于失败时展示 */
export interface BatchPriceTarget {
  productId: string
  label: string
  currentPrice: number | null
}

interface Props {
  targets: BatchPriceTarget[]
  onClose: () => void
  /** 改价成功的商品及新价；部分失败时只包含成功的 */
  onUpdated: (updated: Record<string, number>) => void
}

interface Failure {
  productId: string
  label: string
  error: string
}

const INTERVAL_MS = 300

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// 批量改价弹窗：复用单商品改价接口，串行 + 间隔逐个修改，避免触发源站限流
export default function BatchPriceEditModal({ targets, onClose, onUpdated }: Props) {
  const message = useMessage()
  const [priceInput, setPriceInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [doneCount, setDoneCount] = useState(0)
  const [result, setResult] = useState<{ succeeded: number; failures: Failure[] } | null>(null)

  const parsed = parsePriceInput(priceInput)
  const total = targets.length
  const relative = parsed?.mode === 'relative'
  const missingPrice = relative && targets.some((t) => t.currentPrice === null)
  const nonPositive = relative && !missingPrice && parsed !== null
    && targets.some((t) => computeNewPrice(t.currentPrice, parsed) === null)
  const validPrice = parsed !== null && !missingPrice && !nonPositive && total > 0

  const submit = async () => {
    if (parsed === null || !validPrice || saving) return
    setSaving(true)
    setDoneCount(0)
    const updated: Record<string, number> = {}
    const failures: Failure[] = []
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i]
      const price = computeNewPrice(target.currentPrice, parsed)
      if (price === null) {
        failures.push({ productId: target.productId, label: target.label, error: '无法计算新价' })
      } else {
        try {
          await api.updateProductPrice(target.productId, price)
          updated[target.productId] = price
        } catch (err: unknown) {
          failures.push({
            productId: target.productId,
            label: target.label,
            error: err instanceof Error ? err.message : '改价失败',
          })
        }
      }
      setDoneCount(i + 1)
      if (i < targets.length - 1) await sleep(INTERVAL_MS)
    }
    setSaving(false)
    if (failures.length === 0) {
      message.success(`批量改价成功，共 ${targets.length} 个商品`)
      onUpdated(updated)
      onClose()
      return
    }
    if (Object.keys(updated).length > 0) onUpdated(updated)
    setResult({ succeeded: Object.keys(updated).length, failures })
  }

  return (
    <Modal open onClose={onClose} size="sm" disableClose={saving}>
      <div className="p-5">
        <h3 className="text-base font-bold text-gray-800 mb-4">批量改价 — 共 {total} 个商品</h3>
        {result ? (
          <>
            <p className="text-sm text-gray-700">
              改价完成：成功 <span className="font-medium text-green-600">{result.succeeded}</span> 个，失败{' '}
              <span className="font-medium text-red-500">{result.failures.length}</span> 个
            </p>
            <ul className="mt-3 max-h-48 space-y-1 overflow-auto rounded-md bg-red-50 p-2 text-xs text-red-600">
              {result.failures.map((f) => (
                <li key={f.productId} className="break-all">{f.label}：{f.error}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={onClose} className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700">关 闭</button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-400">¥</span>
              <input
                aria-label="新价格"
                type="text"
                autoFocus
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                disabled={saving}
                placeholder="目标价 或 +10 / -10"
                className="w-44 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {saving && <span className="text-xs text-gray-500">正在改价 {doneCount}/{total}...</span>}
            </div>
            {missingPrice ? (
              <p className="text-xs text-red-500 mt-2">部分商品没有当前价格，无法按增减改价</p>
            ) : nonPositive ? (
              <p className="text-xs text-red-500 mt-2">部分商品调整后价格不大于 0</p>
            ) : parsed?.mode === 'relative' ? (
              <p className="text-xs text-blue-600 mt-2">
                将按各商品当前价统一 {parsed.value > 0 ? `+${parsed.value}` : parsed.value}
              </p>
            ) : (
              <p className="text-xs text-gray-400 mt-2">
                {parsed !== null ? `将统一修改所选 ${total} 个商品的价格为 ¥${parsed.value}` : '支持直接输入目标价，或 +10 / -10 增减'}
              </p>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={onClose} disabled={saving}
                className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-40">取 消</button>
              <button onClick={submit} disabled={!validPrice || saving}
                className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed">
                {saving ? '改价中...' : '确 定'}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
