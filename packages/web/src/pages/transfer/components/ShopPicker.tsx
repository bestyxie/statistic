import { useState } from 'react'
import type { SourceShop } from '@statistic/shared'
import SearchableSelect from '../../../components/SearchableSelect'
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
  // 当前店铺可能是刚粘贴浏览的（不在历史列表里），下拉只认历史项
  const selectedUid = shops.some((s) => s.uid === currentUid) ? currentUid : ''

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
    <div className="bg-white rounded-lg border border-gray-200 p-3 space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        {shops.length > 0 && (
          <>
            <SearchableSelect
              className="w-[13rem] shrink-0"
              options={[
                { value: '', label: '选择历史店铺' },
                ...shops.map((s) => ({
                  value: s.uid,
                  label: `${s.name}（${s.transfer_count} 件）`,
                  image: s.icon_url || undefined,
                })),
              ]}
              value={selectedUid}
              onChange={(v) => {
                if (v) onSelect(v)
              }}
              placeholder="选择历史店铺"
              searchPlaceholder="搜索店铺..."
              emptyText="无匹配店铺"
            />
            <button
              title="移除"
              onClick={() => currentUid && onRemove(currentUid)}
              disabled={!currentUid}
              className="text-gray-300 hover:text-red-500 text-sm leading-none disabled:opacity-30 disabled:hover:text-gray-300 shrink-0"
            >✕</button>
            <span className="w-px self-stretch bg-gray-200 shrink-0" aria-hidden="true" />
          </>
        )}
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !busy && browse()}
          placeholder="粘贴店铺链接或输入店铺 uid"
          className="flex-1 min-w-[220px] border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          onClick={browse}
          disabled={busy}
          className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >浏览</button>
      </div>
      {hint && <p className="text-xs text-red-500">{hint}</p>}
    </div>
  )
}
