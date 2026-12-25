import { useState } from 'react'
import { api } from '../lib/api'
import { computeNewPrice, parsePriceInput } from '../lib/priceEdit'
import Modal from './ui/Modal'

/** 发起改价所需的最小商品信息 */
export interface PriceEditTarget {
  /** 商品 code（源站商品编码），改价按它定位商品 */
  code: string
  currentPrice: number | null
}

interface Props {
  target: PriceEditTarget
  onClose: () => void
  onUpdated: (price: number) => void
}

// 改价弹窗：输入新价、校验、调用接口，成功回调新价后关闭；失败留在弹窗内展示源站错误
export default function PriceEditModal({ target, onClose, onUpdated }: Props) {
  const [priceInput, setPriceInput] = useState(target.currentPrice !== null ? String(target.currentPrice) : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const parsed = parsePriceInput(priceInput)
  const newPrice = parsed ? computeNewPrice(target.currentPrice, parsed) : null

  const submit = async () => {
    if (newPrice === null) return
    setSaving(true)
    setError('')
    try {
      await api.updateProductPrice(target.code, newPrice)
      onUpdated(newPrice)
      onClose()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : '改价失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={onClose} size="sm" disableClose>
      <div className="p-5">
        <h3 className="text-base font-bold text-gray-800 mb-4">修改价格</h3>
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
          <span className="text-xs text-gray-400">当前 {target.currentPrice !== null ? `¥${target.currentPrice}` : '—'}</span>
        </div>
        {parsed?.mode === 'relative' ? (
          newPrice !== null ? (
            <p className="text-xs text-blue-600 mt-2">调整后价格：¥{newPrice}</p>
          ) : (
            <p className="text-xs text-red-500 mt-2">
              {target.currentPrice === null ? '当前无价格，无法按增减改价' : '调整后价格必须大于 0'}
            </p>
          )
        ) : (
          <p className="text-xs text-gray-400 mt-2">支持直接输入目标价，或 +10 / -10 增减</p>
        )}
        {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} disabled={saving}
            className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50">取 消</button>
          <button onClick={submit} disabled={newPrice === null || saving}
            className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed">
            {saving ? '改价中...' : '确 定'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
