import { useState } from 'react'
import type { SourceShop } from '@statistic/shared'
import { parseShopUid } from '../parseShopUid'

interface ShopPickerProps {
  shops: SourceShop[]
  currentUid: string
  /** 正在拉店铺商品列表时禁用浏览按钮 */
  busy?: boolean
  onSelect: (uid: string) => void
  onRemove: (uid: string) => void
  onBrowse: (uid: string) => void
}

/** 源店铺选择：粘贴链接/uid 直接浏览 + 历史店铺快捷入口 */
export default function ShopPicker({ shops, currentUid, busy, onSelect, onRemove, onBrowse }: ShopPickerProps) {
  const [input, setInput] = useState('')
  const [hint, setHint] = useState('')

  const browse = () => {
    const uid = parseShopUid(input)
    if (!uid) {
      setHint('无法识别店铺，请粘贴完整链接或 32 位 uid')
      return
    }
    setHint('')
    onBrowse(uid)
  }

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && browse()}
          placeholder="粘贴店铺链接或输入店铺 uid"
          className="flex-1 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          onClick={browse}
          disabled={busy}
          className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >浏览</button>
      </div>
      {hint && <p className="text-xs text-red-500">{hint}</p>}
      {shops.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {shops.map((s) => (
            <div key={s.uid} className="inline-flex items-center">
              <button
                onClick={() => onSelect(s.uid)}
                className={`inline-flex items-center gap-1.5 border rounded-full px-3 py-1 text-sm transition-colors ${
                  s.uid === currentUid
                    ? 'border-blue-500 bg-blue-50 text-blue-700'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:border-blue-300'
                }`}
              >
                <span>{s.name}</span>
                <span className="text-xs text-gray-400">{s.transfer_count} 件</span>
              </button>
              <button
                title="移除"
                onClick={() => onRemove(s.uid)}
                className="ml-1 text-gray-300 hover:text-red-500 text-sm leading-none"
              >✕</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
