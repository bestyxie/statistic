import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import ProductDetailDrawer from '../components/ProductDetailDrawer'
import ProductFormModal from './products/ProductFormModal'
import TransactionModal from '../components/TransactionModal'
import TransactionListModal from './products/TransactionListModal'
import ProductSuppliersModal from './products/ProductSuppliersModal'
import AddSupplierModal from './products/AddSupplierModal'
import BatchAddSupplierModal from './products/BatchAddSupplierModal'
import SearchableSelect from '../components/SearchableSelect'
import SetLabelModal from './products/SetLabelModal'
import PriceCompareDrawer from '../components/PriceCompareDrawer'
import ProductNotesModal from '../components/ProductNotesModal'
import ProductNotesAddModal from '../components/ProductNotesAddModal'
import HoverPopup from '../components/HoverPopup'
import { useImagePreview } from '../components/mobile/MobileImagePreview'
import { useMessage } from '../components/ui/useMessage'
import type { Product, Shop, ProductLabel } from '@statistic/shared'

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export default function Products() {
  const message = useMessage()
  const navigate = useNavigate()
  const { show: showImage } = useImagePreview()
  const [searchParams, setSearchParams] = useSearchParams()
  const [products, setProducts] = useState<Product[]>([])
  const [drawerId, setDrawerId] = useState<string | null>(null)
  const [notesProduct, setNotesProduct] = useState<Product | null>(null)
  const [addNoteProduct, setAddNoteProduct] = useState<Product | null>(null)
  const [shops, setShops] = useState<Shop[]>([])
  const selectedShop = searchParams.get('shop') || ''
  const setSelectedShop = (v: string) => setSearchParams((p) => { p.delete('page'); if (v) p.set('shop', v); else p.delete('shop'); return p })
  const page = parseInt(searchParams.get('page') || '1')
  const setPage = (p: number) => setSearchParams((prev) => { prev.set('page', String(p)); return prev })
  const visitDate = searchParams.get('date') || ''
  const setVisitDate = (v: string) => setSearchParams((prev) => { prev.delete('page'); if (v) prev.set('date', v); else prev.delete('date'); return prev })
  const search = searchParams.get('search') || ''
  const [searchInput, setSearchInput] = useState(search)
  const doSearch = () => setSearchParams((prev) => { prev.delete('page'); if (searchInput) prev.set('search', searchInput); else prev.delete('search'); return prev })
  const sortBy = searchParams.get('sort_by') || 'created_at'
  const sortOrder = searchParams.get('sort_order') || 'desc'
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const pageSize = 30
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [refreshing, setRefreshing] = useState(false)
  const labelId = searchParams.get('label') || ''
  const setLabelId = (v: string) => setSearchParams((prev) => { prev.delete('page'); prev.delete('no_label'); if (v) prev.set('label', v); else prev.delete('label'); return prev })
  const noLabel = searchParams.get('no_label') === '1'
  const setNoLabel = (v: boolean) => setSearchParams((prev) => { prev.delete('page'); prev.delete('label'); if (v) prev.set('no_label', '1'); else prev.delete('no_label'); return prev })

  // 统一处理：标签选择器变化
  const handleLabelFilterChange = (value: string) => {
    if (value === '__NO_LABEL__') {
      setNoLabel(true)
    } else {
      setNoLabel(false)
      setLabelId(value)
    }
  }
  const labelFilterValue = noLabel ? '__NO_LABEL__' : labelId
  const [labels, setLabels] = useState<ProductLabel[]>([])
  const [syncingLabels, setSyncingLabels] = useState(false)
  const [syncProgress, setSyncProgress] = useState('')
  const abortSyncRef = useRef(false)

  // modal triggers: null = hidden, value = shown
  const [formTarget, setFormTarget] = useState<Product | null | 'new'>(null)
  const [txProduct, setTxProduct] = useState<Product | null>(null)
  const [txListProduct, setTxListProduct] = useState<Product | null>(null)
  const [suppliersProduct, setSuppliersProduct] = useState<Product | null>(null)
  const [addSupplierProduct, setAddSupplierProduct] = useState<Product | null>(null)
  const [batchSupplierIds, setBatchSupplierIds] = useState<string[] | null>(null)
  const [labelProduct, setLabelProduct] = useState<Product | null>(null)
  const [compareProduct, setCompareProduct] = useState<Product | null>(null)

  const load = () => {
    setLoading(true)
    api.getProducts(selectedShop || undefined, page, pageSize, visitDate || undefined, search || undefined, sortBy, sortOrder, labelId || undefined, noLabel || undefined).then((res) => {
      setProducts(res.items)
      setTotal(res.total)
    }).finally(() => setLoading(false))
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const pageIds = products.map((p) => p.id)
      const allSelected = pageIds.every((id) => next.has(id))
      for (const id of pageIds) {
        if (allSelected) next.delete(id); else next.add(id)
      }
      return next
    })
  }

  const handleRefresh = async () => {
    if (selectedIds.size === 0) return
    setRefreshing(true)
    try {
      const res = await api.refreshProducts([...selectedIds])
      message.success(`刷新成功，共刷新 ${res.count} 个商品`)
      setSelectedIds(new Set())
      load()
    } catch (err: unknown) {
      message.error(errMsg(err) || '刷新失败')
    } finally {
      setRefreshing(false)
    }
  }

  const toggleSort = (field: string) => {
    let newSortBy = field
    let newSortOrder = 'desc'
    if (sortBy === field) {
      if (sortOrder === 'desc') {
        newSortOrder = 'asc'
      } else {
        newSortBy = 'created_at'
        newSortOrder = 'desc'
      }
    }
    setSearchParams((prev) => {
      prev.delete('page')
      if (newSortBy !== 'created_at') {
        prev.set('sort_by', newSortBy)
        prev.set('sort_order', newSortOrder)
      } else {
        prev.delete('sort_by')
        prev.delete('sort_order')
      }
      return prev
    })
  }

  const getSortIcon = (field: string) => {
    if (sortBy !== field) return ' ⇅'
    return sortOrder === 'asc' ? ' ↑' : ' ↓'
  }

  const handleDelete = async (id: string) => {
    if (!confirm('确定删除此商品？关联的统计数据也会被删除。')) return
    try {
      await api.deleteProduct(id)
      load()
    } catch (err: unknown) {
      alert(errMsg(err))
    }
  }

  useEffect(() => { api.getShops().then(setShops) }, [])
  useEffect(() => { api.getLabels().then(setLabels).catch(() => {}) }, [])
  useEffect(() => {
    const run = async () => { await load() }
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedShop, page, visitDate, search, sortBy, sortOrder, labelId, noLabel])

  // URL 搜索变化时同步输入框（渲染期调整 state，避免 effect 级联渲染）
  const [lastUrlSearch, setLastUrlSearch] = useState(search)
  if (search !== lastUrlSearch) {
    setLastUrlSearch(search)
    setSearchInput(search)
  }

  const runLabelSync = async () => {
    setSyncingLabels(true)
    setSyncProgress('同步中...')
    abortSyncRef.current = false
    try {
      let synced = 0
      while (!abortSyncRef.current) {
        const res = await api.syncProductLabels(5)
        synced += res.synced
        setSyncProgress(`同步中 ${synced}/${synced + res.remaining}`)
        if (res.remaining === 0) break
      }
      if (abortSyncRef.current) {
        setSyncProgress(`已暂停 (${synced} 已同步)`)
      } else {
        setSyncProgress(`完成，共同步 ${synced} 个商品`)
      }
      api.getLabels().then(setLabels).catch(() => {})
      load()
    } catch (err: unknown) {
      setSyncProgress(`同步失败: ${errMsg(err)}`)
    } finally {
      setSyncingLabels(false)
    }
  }

  const handleImportLabels = async () => {
    try {
      const res = await api.importLabels()
      message.success(`导入成功，共 ${res.imported} 个标签`)
      api.getLabels().then(setLabels).catch(() => {})
    } catch (err: unknown) {
      message.error(`导入失败: ${errMsg(err)}`)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">商品管理</h1>
        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:flex-none">
            <input
              type="text"
              placeholder="搜索商品描述..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && doSearch()}
              className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 w-full sm:w-40 pr-7"
            />
            {searchInput && (
              <button type="button" onClick={() => { setSearchInput(''); setSearchParams((prev) => { prev.delete('search'); prev.delete('page'); return prev }) }} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs">&#x2715;</button>
            )}
          </div>
          <button onClick={doSearch} className="px-3 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700">搜索</button>
          <select
            value={selectedShop}
            onChange={(e) => setSelectedShop(e.target.value)}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">全部店铺</option>
            {shops.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="relative">
            <input
              type="date"
              value={visitDate}
              onChange={(e) => setVisitDate(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 pr-7"
            />
            {visitDate && (
              <button type="button" onClick={() => setVisitDate('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs">&#x2715;</button>
            )}
          </div>
          <SearchableSelect
            className="w-48"
            options={[{ value: '', label: '全部标签' }, { value: '__NO_LABEL__', label: '无标签' }, ...labels.map((l) => ({ value: l.label_id, label: l.label_name }))]}
            value={labelFilterValue}
            onChange={handleLabelFilterChange}
            placeholder="全部标签"
            searchPlaceholder="搜索标签..."
            emptyText="无匹配标签"
          />
          <button onClick={handleImportLabels} className="px-4 py-2 bg-teal-600 text-white rounded-md hover:bg-teal-700 text-sm">
            导入标签
          </button>
          {syncingLabels ? (
            <button onClick={() => { abortSyncRef.current = true }} className="px-4 py-2 bg-yellow-600 text-white rounded-md hover:bg-yellow-700 text-sm">
              暂停 {syncProgress}
            </button>
          ) : syncProgress ? (
            <button onClick={runLabelSync} className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 text-sm">
              继续同步 {syncProgress}
            </button>
          ) : (
            <button onClick={runLabelSync} className="px-4 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 text-sm">
              同步标签
            </button>
          )}
          {formTarget === null && (
            <button
              onClick={() => setFormTarget('new')}
              className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-sm"
            >
              添加商品
            </button>
          )}
          {selectedIds.size > 0 && (
            <button onClick={handleRefresh} disabled={refreshing} className="px-4 py-2 bg-orange-600 text-white rounded-md hover:bg-orange-700 text-sm disabled:opacity-50">
              {refreshing ? '刷新中...' : `刷新选中 (${selectedIds.size})`}
            </button>
          )}
          {selectedIds.size > 0 && (
            <button onClick={() => setBatchSupplierIds([...selectedIds])} className="px-4 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 text-sm">
              批量添加供应商 ({selectedIds.size})
            </button>
          )}
          <button onClick={() => navigate('/product-ranking')} className="px-4 py-2 border border-blue-600 text-blue-600 rounded-md hover:bg-blue-50 text-sm">7日排行榜</button>
          <button onClick={() => navigate('/label-trend')} className="px-4 py-2 border border-blue-600 text-blue-600 rounded-md hover:bg-blue-50 text-sm">品牌访客追踪</button>
        </div>
      </div>

      <ProductFormModal
        product={formTarget}
        shops={shops}
        onClose={() => setFormTarget(null)}
        onSaved={() => { setFormTarget(null); load() }}
      />
      {/* 持续挂载（非条件渲染），让 Modal 壳的退出动画有机会播放 */}
      <TransactionModal product={txProduct} onClose={() => setTxProduct(null)} onSaved={load} />
      <TransactionListModal product={txListProduct} onClose={() => setTxListProduct(null)} />
      <ProductSuppliersModal product={suppliersProduct} onClose={() => setSuppliersProduct(null)} />
      <AddSupplierModal product={addSupplierProduct} onClose={() => setAddSupplierProduct(null)} />
      <BatchAddSupplierModal productIds={batchSupplierIds} onClose={() => setBatchSupplierIds(null)} onSuccess={() => setSelectedIds(new Set())} />
      <SetLabelModal product={labelProduct} onClose={() => setLabelProduct(null)} />
      <PriceCompareDrawer product={compareProduct} onClose={() => setCompareProduct(null)} />
      <ProductNotesModal product={notesProduct} onClose={() => setNotesProduct(null)} onChanged={load} />
      <ProductNotesAddModal product={addNoteProduct} onClose={() => setAddNoteProduct(null)} onChanged={load} />

      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        {loading ? (
          <p className="text-center py-12 text-gray-400">加载中...</p>
        ) : products.length === 0 ? (
          <p className="text-center py-12 text-gray-400">暂无商品</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 bg-gray-50">
                    <th className="text-center py-3 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={products.length > 0 && products.every((p) => selectedIds.has(p.id))}
                        onChange={toggleSelectAll}
                        className="rounded border-gray-300"
                      />
                    </th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">图片</th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">商品描述</th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">备注</th>
                    <th className="text-left py-3 px-5 text-gray-500 font-medium">价格</th>
                    <th
                      className="text-right py-3 px-5 text-gray-500 font-medium cursor-pointer hover:bg-gray-100"
                      onClick={() => toggleSort('visitors')}
                    >
                      {visitDate ? `${visitDate.slice(5)} 访客` : '昨日访客'}{getSortIcon('visitors')}
                    </th>
                    <th
                      className="text-right py-3 px-5 text-gray-500 font-medium cursor-pointer hover:bg-gray-100"
                      onClick={() => toggleSort('transactions')}
                    >
                      成交数{getSortIcon('transactions')}
                    </th>
                    <th className="text-right py-3 px-5 text-gray-500 font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id} className={`border-b border-gray-100 hover:bg-gray-50 ${selectedIds.has(p.id) ? 'bg-blue-50' : ''}`}>
                      <td className="py-3 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleSelect(p.id)}
                          className="rounded border-gray-300"
                        />
                      </td>
                      <td className="py-3 px-5">
                        {p.image_url ? (
                          <HoverPopup popupClassName="w-48 h-48 p-1" popup={<img src={p.image_url} alt="" className="w-full h-full rounded object-cover" />}>
                            <img src={p.image_url} alt="" onClick={() => showImage(p.image_url!)} className="w-12 h-12 rounded object-cover bg-gray-100 cursor-pointer" />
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
                      <td className="py-3 px-5 text-gray-600">
                        <div className="flex items-center gap-2">
                          {p.latest_note_content ? (
                            <HoverPopup side="bottom-right" interactive popup={<div className="p-3 max-w-sm text-sm text-gray-700 whitespace-normal break-all select-text">{p.latest_note_content}</div>}>
                              <span className="text-blue-600 hover:text-blue-800 cursor-pointer truncate block max-w-[140px]" onClick={() => setNotesProduct(p)}>{p.latest_note_content}</span>
                            </HoverPopup>
                          ) : (
                            <span className="text-gray-400 text-sm">暂无</span>
                          )}
                          <button type="button" onClick={() => setAddNoteProduct(p)} className="text-blue-600 hover:text-blue-800 text-xs shrink-0">添加</button>
                        </div>
                      </td>
                      <td className="py-3 px-5 text-gray-600">{p.price || '-'}</td>
                      <td className="py-3 px-5 text-right font-medium">{p.yesterday_visitors || 0}</td>
                      <td className="py-3 px-5 text-right">
                        <button
                          onClick={() => setTxListProduct(p)}
                          className={`font-medium cursor-pointer hover:underline ${(p.transaction_count || 0) > 0 ? 'text-orange-600 hover:text-orange-700' : 'text-gray-400 hover:text-gray-500'}`}
                        >
                          {p.transaction_count || 0}
                        </button>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button onClick={() => setDrawerId(p.id)} className="text-green-600 hover:text-green-800 mr-3">统计</button>
                        <button onClick={() => setTxProduct(p)} className="text-orange-600 hover:text-orange-800 mr-3">成交</button>
                        <button onClick={() => setNotesProduct(p)} className="text-blue-600 hover:text-blue-800 mr-3">备注</button>
                        <button onClick={() => setCompareProduct(p)} className="text-cyan-600 hover:text-cyan-800 mr-3">比价</button>
                        <HoverPopup
                          side="bottom-right"
                          interactive
                          popupClassName="py-1 min-w-[80px]"
                          popup={
                            <div className="flex flex-col">
                              <button onClick={() => setSuppliersProduct(p)} className="text-left px-3 py-1.5 text-sm text-purple-600 hover:bg-gray-50 whitespace-nowrap">供应商</button>
                              <button onClick={() => setAddSupplierProduct(p)} className="text-left px-3 py-1.5 text-sm text-purple-600 hover:bg-gray-50 whitespace-nowrap">添加供应商</button>
                              <button onClick={() => setLabelProduct(p)} className="text-left px-3 py-1.5 text-sm text-teal-600 hover:bg-gray-50 whitespace-nowrap">设置标签</button>
                              <button onClick={() => setFormTarget(p)} className="text-left px-3 py-1.5 text-sm text-blue-600 hover:bg-gray-50 whitespace-nowrap">编辑</button>
                              <button onClick={() => handleDelete(p.id)} className="text-left px-3 py-1.5 text-sm text-red-500 hover:bg-gray-50 whitespace-nowrap">删除</button>
                            </div>
                          }
                        >
                          <button className="text-gray-500 hover:text-gray-700 pb-2">更多 ▾</button>
                        </HoverPopup>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {total > pageSize && (() => {
              const totalPages = Math.ceil(total / pageSize)
              const pages: (number | '...')[] = []
              if (totalPages <= 7) {
                for (let i = 1; i <= totalPages; i++) pages.push(i)
              } else {
                pages.push(1)
                if (page > 3) pages.push('...')
                for (let i = Math.max(2, page - 1); i <= Math.min(totalPages - 1, page + 1); i++) pages.push(i)
                if (page < totalPages - 2) pages.push('...')
                pages.push(totalPages)
              }
              return (
                <div className="flex flex-col sm:flex-row items-center justify-between px-3 sm:px-5 py-3 border-t border-gray-200 gap-2">
                  <span className="text-xs sm:text-sm text-gray-500">
                    共 {total} 条，第 {page}/{totalPages} 页
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setPage(page - 1)}
                      disabled={page <= 1}
                      className="px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >上一页</button>
                    {pages.map((p, i) =>
                      p === '...' ? (
                        <span key={`dots-${i}`} className="px-2 text-gray-400">...</span>
                      ) : (
                        <button
                          key={p}
                          onClick={() => setPage(p)}
                          className={`px-3 py-1 text-sm rounded-md border ${p === page ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 hover:bg-gray-50'}`}
                        >{p}</button>
                      )
                    )}
                    <button
                      onClick={() => setPage(page + 1)}
                      disabled={page >= totalPages}
                      className="px-3 py-1 text-sm border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >下一页</button>
                    <span className="hidden sm:inline mx-2 text-gray-400">|</span>
                    <span className="hidden sm:inline text-sm text-gray-500">跳至</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      className="hidden sm:block w-14 px-2 py-1 text-sm border border-gray-300 rounded-md text-center"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const v = parseInt((e.target as HTMLInputElement).value)
                          if (v >= 1 && v <= totalPages) setPage(v)
                        }
                      }}
                    />
                    <span className="hidden sm:inline text-sm text-gray-500">页</span>
                  </div>
                </div>
              )
            })()}
          </>
        )}
      </div>

      <ProductDetailDrawer productId={drawerId} onClose={() => setDrawerId(null)} />
    </div>
  )
}
