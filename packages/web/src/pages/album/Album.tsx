import { useState } from 'react'
import type { DailyProduct } from '@statistic/shared'
import { api } from '../../lib/api'
import { useDailyProducts } from '../../hooks/useDailyProducts'
import SearchableSelect from '../../components/SearchableSelect'
import HoverPopup from '../../components/HoverPopup'
import ProductDetailDrawer from '../../components/ProductDetailDrawer'
import PriceCompareDrawer, { type PriceCompareTarget } from '../../components/PriceCompareDrawer'
import PriceEditModal, { type PriceEditTarget } from '../../components/PriceEditModal'
import BatchPriceEditModal, { type BatchPriceTarget } from '../../components/BatchPriceEditModal'
import { useMessage } from '../../components/ui/useMessage'
import ImageViewer from '../../components/ImageViewer'

function formatDate(ts: number | null): string {
  if (ts === null) return '-'
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function coverOf(product: DailyProduct): string {
  return product.imageUrl || product.imageUrls[0] || ''
}

function imageCountOf(product: DailyProduct): number {
  if (product.imageUrls.length > 0) return product.imageUrls.length
  return coverOf(product) ? 1 : 0
}

function toCompareTarget(product: DailyProduct): PriceCompareTarget {
  return {
    id: product.product_id,
    image_url: product.imageUrl,
    description: product.description,
    sku: product.code,
  }
}

export default function Album() {
  const message = useMessage()
  const {
    labels,
    labelId,
    changeLabel,
    keywordInput,
    setKeywordInput,
    search,
    date,
    changeDate,
    page,
    changePage,
    items,
    info,
    hasMore,
    loading,
    error,
  } = useDailyProducts('')
  const [viewing, setViewing] = useState<DailyProduct | null>(null)
  const [statId, setStatId] = useState<string | null>(null)
  const [compareTarget, setCompareTarget] = useState<PriceCompareTarget | null>(null)
  const [refreshingId, setRefreshingId] = useState<string | null>(null)
  const [batchRefreshing, setBatchRefreshing] = useState(false)
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number | undefined>>({})
  const [editTarget, setEditTarget] = useState<PriceEditTarget | null>(null)
  const [selected, setSelected] = useState<Map<string, { label: string; price: number | null }>>(new Map())
  const [batchTargets, setBatchTargets] = useState<BatchPriceTarget[] | null>(null)

  const handleRefresh = async (product: DailyProduct) => {
    if (!product.product_id) return
    setRefreshingId(product.id)
    try {
      const res = await api.refreshProducts([product.product_id])
      message.success(`刷新成功，共刷新 ${res.count} 个商品`)
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '刷新失败')
    } finally {
      setRefreshingId(null)
    }
  }

  const handleBatchRefresh = async () => {
    const ids = Array.from(selected.keys())
    if (ids.length === 0 || batchRefreshing) return
    setBatchRefreshing(true)
    try {
      const res = await api.refreshProducts(ids)
      message.success(`刷新成功，共刷新 ${res.count} 个商品`)
      setSelected((prev) => {
        const next = new Map(prev)
        for (const id of ids) next.delete(id)
        return next
      })
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '刷新失败')
    } finally {
      setBatchRefreshing(false)
    }
  }

  const selectableItems = items.filter((p) => p.product_id)
  const allSelected = selectableItems.length > 0 && selectableItems.every((p) => selected.has(p.product_id))

  const toggleSelect = (product: DailyProduct) => {
    if (!product.product_id) return
    const id = product.product_id
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.set(id, {
          label: product.description || product.title || product.code,
          price: priceOverrides[id] ?? product.price,
        })
      }
      return next
    })
  }

  const toggleSelectAll = () => {
    setSelected((prev) => {
      const next = new Map(prev)
      if (allSelected) {
        for (const p of selectableItems) next.delete(p.product_id)
      } else {
        for (const p of selectableItems) {
          next.set(p.product_id, {
            label: p.description || p.title || p.code,
            price: priceOverrides[p.product_id] ?? p.price,
          })
        }
      }
      return next
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">相册</h1>
        <span className="text-sm text-gray-500">
          今日上传 {info.day_upload} · 近30天上传 {info.mouth_upload}
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white rounded-lg border border-gray-200 p-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">标签</label>
          <SearchableSelect
            className="w-48"
            options={[{ value: '', label: '全部标签' }, ...labels.map((l) => ({ value: l.label_id, label: l.label_name }))]}
            value={labelId}
            onChange={changeLabel}
            placeholder="全部标签"
            searchPlaceholder="搜索标签..."
            emptyText="无匹配标签"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">日期</label>
          <input
            type="date"
            value={date}
            onChange={(e) => changeDate(e.target.value)}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-medium text-gray-500 mb-1">关键词</label>
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && search()}
              placeholder="搜索商品描述..."
              className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 flex-1"
            />
            <button onClick={search} className="px-3 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 shrink-0">搜索</button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        {loading ? (
          <p className="text-center py-12 text-gray-400">加载中...</p>
        ) : error ? (
          <p className="text-center py-12 text-red-500">{error}</p>
        ) : items.length === 0 ? (
          <p className="text-center py-12 text-gray-400">暂无相册</p>
        ) : (
          <>
            {selected.size > 0 && (
              <div className="flex flex-wrap items-center gap-3 border-b border-blue-100 bg-blue-50 px-5 py-3">
                <span className="text-sm text-blue-700">已选 {selected.size} 个商品</span>
                <button
                  onClick={() => setBatchTargets(Array.from(selected.entries()).map(([productId, info]) => ({
                    productId,
                    label: info.label,
                    currentPrice: priceOverrides[productId] ?? info.price,
                  })))}
                  className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700"
                >批量改价</button>
                <button
                  onClick={handleBatchRefresh}
                  disabled={batchRefreshing}
                  className="px-3 py-1.5 bg-orange-600 text-white text-sm rounded-md hover:bg-orange-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >{batchRefreshing ? '刷新中...' : '批量刷新'}</button>
                <button
                  onClick={() => setSelected(new Map())}
                  className="px-3 py-1.5 border border-gray-300 bg-white text-gray-600 text-sm rounded-md hover:bg-gray-50"
                >取消选择</button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-center py-3 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleSelectAll}
                        disabled={selectableItems.length === 0}
                        className="rounded border-gray-300"
                        aria-label="全选"
                      />
                    </th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">图片</th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">描述</th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">价格</th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">日期</th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => {
                    const cover = coverOf(p)
                    const count = imageCountOf(p)
                    const price = p.product_id ? (priceOverrides[p.product_id] ?? p.price) : p.price
                    return (
                      <tr key={p.id} className={`border-b border-gray-100 hover:bg-gray-50 ${p.product_id && selected.has(p.product_id) ? 'bg-blue-50' : ''}`}>
                        <td className="py-3 px-3 text-center">
                          {p.product_id ? (
                            <input
                              type="checkbox"
                              checked={selected.has(p.product_id)}
                              onChange={() => toggleSelect(p)}
                              className="rounded border-gray-300"
                              aria-label={`选择 ${p.code}`}
                            />
                          ) : (
                            <input type="checkbox" disabled className="rounded border-gray-300" aria-label="不可选择" />
                          )}
                        </td>
                        <td className="py-3 px-5">
                          {cover ? (
                            <HoverPopup
                              popupClassName="w-48 h-48 p-1"
                              popup={<img src={cover} alt="" className="w-full h-full rounded object-cover" />}
                            >
                              <div className="relative inline-block">
                                <img src={cover} alt="" onClick={() => setViewing(p)} className="w-12 h-12 rounded object-cover bg-gray-100 cursor-pointer" />
                                {count > 1 && (
                                  <span className="absolute -bottom-1 -right-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white">{count}</span>
                                )}
                              </div>
                            </HoverPopup>
                          ) : (
                            <div className="w-12 h-12 rounded bg-gray-100 flex items-center justify-center text-gray-300 text-xs">无图</div>
                          )}
                        </td>
                        <td className="py-3 px-5">
                          {p.description ? (
                            <HoverPopup side="bottom-right" interactive popup={<div className="p-3 max-w-sm text-sm text-gray-700 whitespace-normal break-all select-text">{p.description}</div>}>
                              <span className="font-medium text-gray-800 max-w-xs truncate block">{p.description}</span>
                            </HoverPopup>
                          ) : (
                            <span className="font-medium text-gray-800">-</span>
                          )}
                        </td>
                        <td className="py-3 px-5 text-right text-gray-600">{price === null ? '-' : `¥${price}`}</td>
                        <td className="py-3 px-5 text-right text-gray-500 whitespace-nowrap">{formatDate(p.createdTime)}</td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {p.product_id ? (
                            <>
                              <button onClick={() => setStatId(p.product_id)} className="text-green-600 hover:text-green-800 mr-3">统计</button>
                              <button
                                onClick={() => setEditTarget({ productId: p.product_id, currentPrice: price })}
                                className="text-blue-600 hover:text-blue-800 mr-3"
                              >改价</button>
                              <button onClick={() => setCompareTarget(toCompareTarget(p))} className="text-cyan-600 hover:text-cyan-800 mr-3">比价</button>
                              <button
                                onClick={() => handleRefresh(p)}
                                disabled={refreshingId === p.id || batchRefreshing}
                                className="text-orange-600 hover:text-orange-800 disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                {refreshingId === p.id ? '刷新中...' : '刷新'}
                              </button>
                            </>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between px-3 sm:px-5 py-3 border-t border-gray-200">
              <span className="text-xs sm:text-sm text-gray-500">第 {page} 页</span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => changePage(page - 1)}
                  disabled={page <= 1}
                  className="px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >上一页</button>
                <button
                  onClick={() => changePage(page + 1)}
                  disabled={!hasMore}
                  className="px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >下一页</button>
              </div>
            </div>
          </>
        )}
      </div>

      {viewing && (
        <ImageViewer
          images={viewing.imageUrls.length > 0 ? viewing.imageUrls : [viewing.imageUrl]}
          caption={viewing.description || viewing.title}
          price={viewing.price}
          onClose={() => setViewing(null)}
        />
      )}
      <ProductDetailDrawer productId={statId} onClose={() => setStatId(null)} />
      <PriceCompareDrawer product={compareTarget} onClose={() => setCompareTarget(null)} />
      {editTarget && (
        <PriceEditModal
          target={editTarget}
          onClose={() => setEditTarget(null)}
          onUpdated={(newPrice) => {
            const productId = editTarget.productId
            setPriceOverrides((prev) => ({ ...prev, [productId]: newPrice }))
          }}
        />
      )}
      {batchTargets && (
        <BatchPriceEditModal
          targets={batchTargets}
          onClose={() => setBatchTargets(null)}
          onUpdated={(updated) => {
            setPriceOverrides((prev) => ({ ...prev, ...updated }))
            setSelected((prev) => {
              const next = new Map(prev)
              for (const id of Object.keys(updated)) next.delete(id)
              return next
            })
          }}
        />
      )}
    </div>
  )
}
