import { useState } from 'react'
import { TRANSFER_DEFAULT_SERVICE_ID, TRANSFER_DEFAULT_TERM, TRANSFER_SERVICE_OPTIONS, TRANSFER_TERM_OPTIONS } from '@statistic/shared'
import type { TransferLabel, TransferSourceProduct } from '@statistic/shared'
import Modal from '../../../components/ui/Modal'

export interface TransferPlan {
  items: { code: string; price: number; description: string }[]
  labels: string[]
  /** 发货时效（term 数字）/ 售后服务（serviceId 字符串），默认 24小时内发货 + 7天可退换 */
  term: number
  serviceId: string
}

interface TransferDialogProps {
  /** 待搬运的源商品（1 件 = 单件模式，多件 = 批量模式） */
  items: TransferSourceProduct[]
  labels: TransferLabel[]
  onClose: () => void
  onSubmit: (plan: TransferPlan) => void
}

type PriceMode = 'keep' | 'minus'

/** 搬运参数弹窗：单件可改价改描述；批量选价格策略（原价 / 原价−N），描述原样 */
export default function TransferDialog({ items, labels, onClose, onSubmit }: TransferDialogProps) {
  const single = items.length === 1
  const [price, setPrice] = useState(single ? String(items[0].price ?? '') : '')
  const [description, setDescription] = useState(single ? items[0].description : '')
  const [mode, setMode] = useState<PriceMode>('keep')
  const [minus, setMinus] = useState('10')
  const [term, setTerm] = useState<number>(TRANSFER_DEFAULT_TERM)
  const [serviceId, setServiceId] = useState<string>(TRANSFER_DEFAULT_SERVICE_ID)
  const [selectedLabels, setSelectedLabels] = useState<Set<string>>(new Set())

  const minusN = Number(minus) || 0
  const finalPrice = (item: TransferSourceProduct): number => {
    if (single) return Number(price)
    return mode === 'keep' ? (item.price ?? 0) : (item.price ?? 0) - minusN
  }
  const planItems = items.map((i) => ({
    code: i.code,
    price: finalPrice(i),
    description: single ? description : i.description,
  }))
  const invalid = planItems.some((i) => !Number.isFinite(i.price) || i.price <= 0)

  const toggleLabel = (id: string) => {
    setSelectedLabels((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <Modal open onClose={onClose} disableClose size="lg" >
      <h2 className="text-lg font-bold text-gray-800 mb-4">{single ? '搬运商品' : `批量搬运 ${items.length} 件`}</h2>

      <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
        {/* 价格 */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">价格</label>
          {single ? (
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-400">¥</span>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-32 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-xs text-gray-400">源价 ¥{items[0].price ?? '—'}</span>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <label className="inline-flex items-center gap-1.5 text-sm text-gray-700">
                <input type="radio" checked={mode === 'keep'} onChange={() => setMode('keep')} className="accent-blue-600" />
                按原价
              </label>
              <label className="inline-flex items-center gap-1.5 text-sm text-gray-700">
                <input type="radio" checked={mode === 'minus'} onChange={() => setMode('minus')} className="accent-blue-600" />
                统一减价
              </label>
              {mode === 'minus' && (
                <span className="inline-flex items-center gap-1 text-sm text-gray-700">
                  每件减
                  <input
                    type="number"
                    value={minus}
                    onChange={(e) => setMinus(e.target.value)}
                    className="w-20 border border-gray-300 rounded-md px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  元
                </span>
              )}
            </div>
          )}
        </div>

        {/* 描述 */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">描述</label>
          {single ? (
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          ) : (
            <p className="text-sm text-gray-500">按源描述原样搬运</p>
          )}
        </div>

        {/* 发货时效 + 售后服务 */}
        <div className="flex gap-4">
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-500 mb-1">发货时效</label>
            <select
              aria-label="发货时效"
              value={term}
              onChange={(e) => setTerm(Number(e.target.value))}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {TRANSFER_TERM_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div className="flex-1">
            <label className="block text-xs font-medium text-gray-500 mb-1">售后服务</label>
            <select
              aria-label="售后服务"
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {TRANSFER_SERVICE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 标签 */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">挂标签（可空，多选）</label>
          <div className="flex flex-wrap gap-2">
            {labels.map((l) => (
              <label
                key={l.label_id}
                className={`inline-flex items-center gap-1.5 border rounded-full px-3 py-1 text-sm cursor-pointer transition-colors ${
                  selectedLabels.has(l.label_id) ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedLabels.has(l.label_id)}
                  onChange={() => toggleLabel(l.label_id)}
                  className="rounded border-gray-300 accent-blue-600"
                />
                {l.label_name}
              </label>
            ))}
          </div>
        </div>

        {/* 最终价清单 */}
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">每件最终价</label>
          <ul className="border border-gray-100 rounded-md divide-y divide-gray-100 max-h-40 overflow-y-auto">
            {planItems.map((i) => (
              <li key={i.code} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
                <span className="text-gray-600 truncate">{items.find((s) => s.code === i.code)?.description || '-'}</span>
                <span className={`shrink-0 font-medium ${i.price <= 0 ? 'text-red-500' : 'text-gray-800'}`}>
                  {Number.isFinite(i.price) && i.price > 0 ? `¥${i.price}` : '价格无效'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex justify-end gap-2 mt-5">
        <button onClick={onClose} className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50">取 消</button>
        <button
          onClick={() => onSubmit({ items: planItems, labels: [...selectedLabels], term, serviceId })}
          disabled={invalid}
          className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed"
        >确认搬运</button>
      </div>
    </Modal>
  )
}
