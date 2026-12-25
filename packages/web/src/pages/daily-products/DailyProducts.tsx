import { useState } from 'react'
import type { DailyProduct, Product } from '@statistic/shared'
import type { PriceCompareTarget } from '../../components/PriceCompareDrawer'
import { useDailyProducts } from '../../hooks/useDailyProducts'
import SearchableSelect from '../../components/SearchableSelect'
import HoverPopup from '../../components/HoverPopup'
import ProductDetailDrawer from '../../components/ProductDetailDrawer'
import TransactionModal from '../../components/TransactionModal'
import PriceCompareDrawer from '../../components/PriceCompareDrawer'
import { useImagePreview } from '../../components/mobile/MobileImagePreview'

function formatTime(ts: number | null): string {
  if (ts === null) return '-'
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// 列表商品不一定入库，一律按封面图直比；现价由列表行带入
function toCompareTarget(p: DailyProduct): PriceCompareTarget {
  return {
    id: null,
    image_url: p.imageUrl,
    description: p.description,
    sku: p.code,
    sourcePrice: p.price,
  }
}

function toLocalProduct(p: DailyProduct): Product {
  return {
    id: p.product_id,
    shop_id: p.shop_id,
    name: p.title || p.description || p.code,
    image_url: p.imageUrl,
    description: p.description,
    sku: p.code,
    price: p.price === null ? '' : String(p.price),
    created_at: '',
    updated_at: '',
  }
}

export default function DailyProducts() {
  const { show: showImage } = useImagePreview()
  const [drawerId, setDrawerId] = useState<string | null>(null)
  const [txProduct, setTxProduct] = useState<Product | null>(null)
  const [compareProduct, setCompareProduct] = useState<PriceCompareTarget | null>(null)
  const {
    labels,
    shops,
    labelId,
    changeLabel,
    shopId,
    changeShop,
    keywordInput,
    setKeywordInput,
    search,
    date,
    changeDate,
    page,
    changePage,
    reload,
    items,
    info,
    hasMore,
    loading,
    error,
  } = useDailyProducts()

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">当日刷新商品列表</h1>
        <span className="text-sm text-gray-500">
          今日上传 {info.day_upload} · 近30天上传 {info.mouth_upload}
        </span>
      </div>

      <div className="flex flex-wrap items-end gap-3 bg-white rounded-lg border border-gray-200 p-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">入库店铺</label>
          <select
            value={shopId}
            onChange={(e) => changeShop(e.target.value)}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">默认店铺</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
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
          <p className="text-center py-12 text-gray-400">当日暂无商品</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">图片</th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">商品描述</th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">价格</th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">上传时间</th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((p) => (
                    <tr key={p.id} className="border-b border-gray-100 hover:bg-gray-50">
                      <td className="py-3 px-5">
                        {p.imageUrl ? (
                          <HoverPopup popupClassName="w-48 h-48 p-1" popup={<img src={p.imageUrl} alt="" className="w-full h-full rounded object-cover" />}>
                            <img src={p.imageUrl} alt="" onClick={() => showImage(p.imageUrl)} className="w-12 h-12 rounded object-cover bg-gray-100 cursor-pointer" />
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
                      <td className="py-3 px-5 text-right text-gray-600">{p.price === null ? '-' : `¥${p.price}`}</td>
                      <td className="py-3 px-5 text-right text-gray-500 whitespace-nowrap">{formatTime(p.createdTime)}</td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {/* 统计、成交读写本地数据：未入库的商品没有，按钮禁用并说明原因 */}
                        {p.product_id ? (
                          <>
                            <button onClick={() => setDrawerId(p.product_id)} className="text-green-600 hover:text-green-800 mr-3">统计</button>
                            <button onClick={() => setTxProduct(toLocalProduct(p))} className="text-orange-600 hover:text-orange-800 mr-3">成交</button>
                          </>
                        ) : (
                          <>
                            <HoverPopup side="bottom-right" popup={<div className="px-2 py-1 text-xs text-white bg-gray-800 rounded whitespace-nowrap">该商品没有访问数据</div>}>
                              <span className="inline-block mr-3 text-gray-300 cursor-not-allowed select-none" aria-disabled="true">统计</span>
                            </HoverPopup>
                            <HoverPopup side="bottom-right" popup={<div className="px-2 py-1 text-xs text-white bg-gray-800 rounded whitespace-nowrap">该商品没有本地记录，无法登记成交</div>}>
                              <span className="inline-block mr-3 text-gray-300 cursor-not-allowed select-none" aria-disabled="true">成交</span>
                            </HoverPopup>
                          </>
                        )}
                        <button
                          onClick={() => setCompareProduct(toCompareTarget(p))}
                          disabled={!p.imageUrl}
                          title={p.imageUrl ? undefined : '该商品没有封面图，无法比价'}
                          className="text-cyan-600 hover:text-cyan-800 disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:text-gray-300"
                        >比价</button>
                      </td>
                    </tr>
                  ))}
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

      <ProductDetailDrawer productId={drawerId} onClose={() => setDrawerId(null)} />
      <TransactionModal product={txProduct} onClose={() => setTxProduct(null)} onSaved={reload} />
      <PriceCompareDrawer product={compareProduct} onClose={() => setCompareProduct(null)} />
    </div>
  )
}
