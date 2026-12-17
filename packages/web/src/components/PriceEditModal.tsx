import { useState } from 'react'
import { api } from '../lib/api'
import Modal from './ui/Modal'

/** 发起改价所需的最小商品信息 */
export interface PriceEditTarget {
  productId: string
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

  const newPrice = Number(priceInput)
  const validPrice = priceInput !== '' && Number.isFinite(newPrice) && newPrice > 0

  const submit = async () => {
    if (!validPrice) return
    setSaving(true)
    setError('')
    try {
      await api.updateProductPrice(target.productId, newPrice)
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
            type="number"
            autoFocus
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            disabled={saving}
            className="w-32 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-xs text-gray-400">当前 {target.currentPrice !== null ? `¥${target.currentPrice}` : '—'}</span>
        </div>
        {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} disabled={saving}
            className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50">取 消</button>
          <button onClick={submit} disabled={!validPrice || saving}
            className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed">
            {saving ? '改价中...' : '确 定'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
