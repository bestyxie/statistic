import { useState } from 'react'
import { TRANSFER_MAX_PICS } from '@statistic/shared'
import type { TransferShopLabel, TransferSourceProduct } from '@statistic/shared'
import SearchableSelect from '../../../components/SearchableSelect'
import ImageViewer from '../../../components/ImageViewer'

interface SourceProductGridProps {
  items: TransferSourceProduct[]
  loading: boolean
  error: string
  keyword: string
  onKeywordChange: (v: string) => void
  onSearch: () => void
  /** 源店铺自己的标签（本次浏览接口带回） */
  shopLabels: TransferShopLabel[]
  label: string
  onLabelChange: (labelId: string) => void
  page: number
  hasMore: boolean
  /** 变化时清空全部勾选（批量搬运开始后由父级递增） */
  selectionResetKey: number
  onFirst: () => void
  onPrev: () => void
  onNext: () => void
  onTransfer: (item: TransferSourceProduct) => void
  onBatchTransfer: (items: TransferSourceProduct[]) => void
  /** 单件比价（源站商品按首图直比） */
  onCompare: (item: TransferSourceProduct) => void
}

interface PaginationBarProps {
  page: number
  hasMore: boolean
  onFirst: () => void
  onPrev: () => void
  onNext: () => void
}

/** 分页条：顶/底共用（回到首页、上一页、下一页） */
function PaginationBar({ page, hasMore, onFirst, onPrev, onNext }: PaginationBarProps) {
  const buttonClass = 'px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed'
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-gray-500 mr-1">第 {page} 页</span>
      <button onClick={onFirst} disabled={page <= 1} className={buttonClass}>回到首页</button>
      <button onClick={onPrev} disabled={page <= 1} className={buttonClass}>上一页</button>
      <button onClick={onNext} disabled={!hasMore} className={buttonClass}>下一页</button>
    </div>
  )
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** 源店铺商品网格：搜索、标签筛选、翻页、多选、单件/批量搬运入口 */
export default function SourceProductGrid({
  items, loading, error, keyword, onKeywordChange, onSearch,
  shopLabels, label, onLabelChange,
  page, hasMore, selectionResetKey, onFirst, onPrev, onNext, onTransfer, onBatchTransfer, onCompare,
}: SourceProductGridProps) {
  // 勾选按 code 记账；展示与提交都以「当前 items ∩ selected」为准，
  // 翻页/换店后残留的 code 不可见也无副作用，无需清理
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [prevResetKey, setPrevResetKey] = useState(selectionResetKey)
  if (prevResetKey !== selectionResetKey) {
    setPrevResetKey(selectionResetKey)
    setSelected(new Set())
  }

  const toggle = (code: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(code)) next.delete(code)
      else next.add(code)
      return next
    })
  }

  const selectedItems = items.filter((i) => selected.has(i.code))

  // 点击商品图片放大查看该商品全部图片（不受搬运 9 张截断影响）
  const [viewing, setViewing] = useState<TransferSourceProduct | null>(null)

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-1 max-w-md">
          <input
            type="text"
            value={keyword}
            onChange={(e) => onKeywordChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSearch()}
            placeholder="搜索商品描述..."
            className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 flex-1 min-w-[140px]"
          />
          <button onClick={onSearch} className="px-3 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 shrink-0">搜索</button>
          <SearchableSelect
            className="w-40 shrink-0"
            options={[{ value: '', label: '全部标签' }, ...shopLabels.map((l) => ({ value: l.label_id, label: l.label_name, image: l.label_url || undefined }))]}
            value={label}
            onChange={onLabelChange}
            placeholder="全部标签"
            searchPlaceholder="搜索标签..."
            emptyText="无匹配标签"
          />
        </div>
        <PaginationBar page={page} hasMore={hasMore} onFirst={onFirst} onPrev={onPrev} onNext={onNext} />
      </div>

      {loading ? (
        <p className="text-center py-12 text-gray-400">加载中...</p>
      ) : error ? (
        <p className="text-center py-12 text-red-500">{error}</p>
      ) : items.length === 0 ? (
        <p className="text-center py-12 text-gray-400">该店铺暂无商品</p>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {items.map((p) => (
              <div key={p.code} className={`border rounded-lg p-2 flex flex-col gap-2 ${p.is_video ? 'opacity-60' : 'border-gray-200'}`}>
                <div className="relative">
                  {p.pics.length > 0 ? (
                    <button type="button" onClick={() => setViewing(p)} className="block w-full cursor-zoom-in" aria-label="查看大图">
                      <img src={p.pics[0]} alt={p.description} className="w-full aspect-square object-cover rounded bg-gray-100" />
                    </button>
                  ) : (
                    <div className="w-full aspect-square rounded bg-gray-100 flex items-center justify-center text-gray-300 text-xs">无图</div>
                  )}
                  {p.transferred && (
                    <span className="absolute top-1 left-1 bg-green-600 text-white text-xs px-1.5 py-0.5 rounded">已搬运</span>
                  )}
                  {p.is_video && (
                    <span className="absolute top-1 right-1 bg-gray-700 text-white text-xs px-1.5 py-0.5 rounded">视频</span>
                  )}
                </div>
                <p className="text-xs text-gray-600 line-clamp-2 min-h-[2rem]">{p.description || '-'}</p>
                {p.created_time !== null && (
                  <p className="text-xs text-gray-400" title="商品上架时间">上架 {formatDate(p.created_time)}</p>
                )}
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-gray-800">{p.price === null ? '—' : `¥${p.price}`}</span>
                  <span className="text-xs text-gray-400">
                    {p.picture_count} 张
                    {p.picture_count > TRANSFER_MAX_PICS && <span className="text-amber-600 ml-1">（搬运前 {TRANSFER_MAX_PICS} 张）</span>}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-1 text-xs text-gray-500">
                    <input
                      type="checkbox"
                      checked={selected.has(p.code)}
                      disabled={p.is_video}
                      onChange={() => toggle(p.code)}
                      className="rounded border-gray-300"
                    />
                    选择
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onTransfer(p)}
                      disabled={p.is_video}
                      className="text-blue-600 hover:text-blue-800 text-sm disabled:text-gray-300 disabled:cursor-not-allowed"
                    >搬运</button>
                    <button
                      onClick={() => onCompare(p)}
                      className="text-cyan-600 hover:text-cyan-800 text-sm"
                    >比价</button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {selectedItems.length > 0 && (
            <div className="flex items-center justify-between border-t border-gray-100 pt-3">
              <span className="text-sm text-gray-500">已选 {selectedItems.length} 件</span>
              <button
                onClick={() => onBatchTransfer(selectedItems)}
                className="px-4 py-1.5 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700"
              >批量搬运</button>
            </div>
          )}

          <div className="flex justify-end border-t border-gray-100 pt-3">
            <PaginationBar page={page} hasMore={hasMore} onFirst={onFirst} onPrev={onPrev} onNext={onNext} />
          </div>
        </>
      )}

      {viewing && <ImageViewer images={viewing.pics} caption={viewing.description} price={viewing.price} onClose={() => setViewing(null)} />}
    </div>
  )
}
