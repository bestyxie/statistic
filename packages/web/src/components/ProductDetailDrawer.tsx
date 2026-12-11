import { useState, useEffect } from 'react'
import { api } from '../lib/api'
import VisitorProductsModal from './VisitorProductsModal'
import TimeRangePicker from './TimeRangePicker'
import Modal from './ui/Modal'
import { useMessage } from './ui/useMessage'
import PriceCompareDrawer from './PriceCompareDrawer'
import type { Product, Visitor } from '@statistic/shared'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts'

function tsToDateStr(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

function defaultRange(): [number, number] {
  const now = new Date()
  const s = new Date(now); s.setHours(0, 0, 0, 0); s.setDate(s.getDate() - 29)
  const e = new Date(now); e.setHours(23, 59, 59, 999)
  return [s.getTime(), e.getTime()]
}

interface DailyStat {
  date: string
  view_count: number
  viewer_count: number
  tx_count: number
}

type VisitorWithDate = Visitor & { date: string }

interface Props {
  productId: string | null
  onClose: () => void
}

export default function ProductDetailDrawer({ productId, onClose }: Props) {
  const message = useMessage()
  const [product, setProduct] = useState<Product | null>(null)
  const [stats, setStats] = useState<DailyStat[]>([])
  const [range, setRange] = useState<[number, number] | null>(defaultRange())
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [visitorModal, setVisitorModal] = useState<{ open: boolean; date: string; visitors: VisitorWithDate[]; loading: boolean }>({ open: false, date: '', visitors: [], loading: false })
  const [visitorProductsModal, setVisitorProductsModal] = useState<{ visitor: VisitorWithDate | null }>({ visitor: null })
  const [labels, setLabels] = useState<{ label_id: string; label_name: string }[]>([])
  const [compareProduct, setCompareProduct] = useState<Product | null>(null)

  const start = range ? tsToDateStr(range[0]) : ''
  const end = range ? tsToDateStr(range[1]) : ''

  const fetchData = async () => {
    if (!productId) return
    setLoading(true)
    try {
      const res = await api.getProductStats(productId, start, end)
      setProduct(res.product as Product)
      setStats(res.stats)
    } catch (err: any) {
      alert(err.message)
    } finally {
      setLoading(false)
    }
  }

  // 刷新当前商品（与商品列表「刷新选中」一致：调第三方接口刷新该商品）
  const handleRefresh = async () => {
    if (!productId) return
    setRefreshing(true)
    try {
      const res = await api.refreshProducts([productId])
      message.success(`刷新成功，共刷新 ${res.count} 个商品`)
      await fetchData()
    } catch (err: unknown) {
      message.error(err instanceof Error ? err.message : '刷新失败')
    } finally {
      setRefreshing(false)
    }
  }

  useEffect(() => {
    if (!productId) return
    setProduct(null)
    setStats([])
    setLabels([])
    const dr = defaultRange()
    setRange(dr)
    setLoading(true)
    api.getProductStats(productId, tsToDateStr(dr[0]), tsToDateStr(dr[1]))
      .then((res) => {
        setProduct(res.product as Product)
        setStats(res.stats)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
    // 商品标签与统计时间无关，仅在切换商品时拉取一次
    api.getProductLabels(productId).then(setLabels).catch(() => {})
  }, [productId])

  const totalViews = stats.reduce((sum, s) => sum + s.view_count, 0)
  const totalViewers = stats.reduce((sum, s) => sum + s.viewer_count, 0)
  const totalTx = stats.reduce((sum, s) => sum + (s.tx_count || 0), 0)
  const statsWithData = stats.filter((s) => s.view_count > 0 || s.viewer_count > 0 || (s.tx_count || 0) > 0)

  const fetchVisitors = async (date: string) => {
    if (!productId) return
    setVisitorModal({ open: true, date, visitors: [], loading: true })
    setVisitorProductsModal({ visitor: null })
    try {
      const visitors = await api.getProductVisitors(productId, date)
      setVisitorModal({ open: true, date, visitors: visitors as VisitorWithDate[], loading: false })
    } catch {
      setVisitorModal({ open: true, date, visitors: [], loading: false })
    }
  }

  // 不做「!productId 提前 return null」：持续挂载让 Modal 壳的退出动画可播，
  // open 由触发值是否非空决定
  return (
    <>
      <Modal open={!!productId} onClose={onClose} variant="drawer">
      <div className="bg-gray-50 h-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b border-gray-200 bg-white shrink-0">
          <h1 className="text-xl font-bold text-gray-800">商品统计</h1>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" viewBox="0 0 20 20" fill="currentColor">
              <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
            </svg>
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 space-y-4 sm:space-y-6">
          {loading && !product ? (
            <p className="text-gray-400 text-center py-12">加载中...</p>
          ) : product ? (
            <>
              {/* Product info */}
              <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                <div className="flex items-start gap-3 sm:gap-4">
                  {product.image_url ? (
                    <img src={product.image_url} alt="" className="w-12 h-12 sm:w-16 sm:h-16 rounded-lg object-cover bg-gray-100 shrink-0" />
                  ) : (
                    <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-lg bg-gray-100 flex items-center justify-center text-gray-300 text-xs shrink-0">无图</div>
                  )}
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-lg font-semibold text-gray-800 break-all">{product.description || product.name}</h2>
                    {(product.sku || labels.length > 0 || product.price) && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        {product.sku && <span className="text-sm text-gray-500 font-mono">SKU: {product.sku}</span>}
                        {labels.map((l) => (
                          <span key={l.label_id} className="inline-block px-2 py-0.5 rounded text-xs bg-teal-50 text-teal-700 border border-teal-200">{l.label_name}</span>
                        ))}
                        {product.price && (
                          <span className="inline-block px-2 py-0.5 rounded text-xs bg-orange-50 text-orange-700 border border-orange-200">¥{product.price}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Filters */}
              <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                <div className="flex flex-wrap gap-3 sm:gap-4 items-end">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">统计时间</label>
                    <TimeRangePicker value={range} onChange={setRange} showTime={false} clearable={false} />
                  </div>
                  <button
                    onClick={fetchData}
                    disabled={loading}
                    className="px-6 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-sm disabled:opacity-50"
                  >
                    {loading ? '查询中...' : '查询'}
                  </button>
                </div>
              </div>

              {/* Summary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                  <p className="text-xs sm:text-sm text-gray-500">总浏览次数</p>
                  <p className="text-xl sm:text-2xl font-bold text-gray-800 mt-1">{totalViews.toLocaleString()}</p>
                </div>
                <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                  <p className="text-xs sm:text-sm text-gray-500">总访客数</p>
                  <p className="text-xl sm:text-2xl font-bold text-gray-800 mt-1">{totalViewers.toLocaleString()}</p>
                </div>
                <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                  <p className="text-xs sm:text-sm text-gray-500">总成交数</p>
                  <p className="text-xl sm:text-2xl font-bold text-orange-600 mt-1">{totalTx.toLocaleString()}</p>
                </div>
              </div>

              {/* Trend chart */}
              <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                <h2 className="text-base sm:text-lg font-semibold text-gray-800 mb-3 sm:mb-4">每日趋势</h2>
                {stats.length > 0 ? (
                  <ResponsiveContainer width="100%" height={250} className="sm:!h-[300px]">
                    <LineChart data={stats}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                      <YAxis width={32} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="view_count" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} name="浏览次数" />
                      <Line type="monotone" dataKey="viewer_count" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} name="访客数" />
                      <Line type="monotone" dataKey="tx_count" stroke="#f97316" strokeWidth={2} dot={{ r: 3 }} name="成交数" />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-center text-gray-400 py-12">暂无数据</p>
                )}
              </div>

              {/* Daily data table */}
              {statsWithData.length > 0 && (
                <div className="bg-white rounded-lg border border-gray-200 p-3 sm:p-5">
                  <h2 className="text-base sm:text-lg font-semibold text-gray-800 mb-3 sm:mb-4">每日明细</h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-gray-200 bg-gray-50">
                          <th className="text-left py-2 px-3 text-gray-500 font-medium">日期</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">浏览次数</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">访客数</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">成交数</th>
                          <th className="text-right py-2 px-3 text-gray-500 font-medium">访客列表</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...statsWithData].reverse().map((s) => (
                          <tr key={s.date} className="border-b border-gray-100 hover:bg-gray-50">
                            <td className="py-2 px-3 text-gray-800">{s.date}</td>
                            <td className="py-2 px-3 text-right font-medium">{s.view_count}</td>
                            <td className="py-2 px-3 text-right font-medium">{s.viewer_count}</td>
                            <td className="py-2 px-3 text-right font-medium text-orange-600">{s.tx_count || 0}</td>
                            <td className="py-2 px-3 text-right">
                              <button
                                onClick={() => fetchVisitors(s.date)}
                                className="text-blue-600 hover:text-blue-800 text-sm"
                              >
                                查看访客
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Visitor modal */}
              {visitorModal.open && (
                <Modal open onClose={() => { setVisitorModal({ ...visitorModal, open: false }); setVisitorProductsModal({ visitor: null }) }} size="lg">
                  <div className="overflow-hidden">
                    <div className="flex items-center justify-between px-3 sm:px-5 py-3 sm:py-4 border-b border-gray-200">
                      <h3 className="text-lg font-semibold text-gray-800">{visitorModal.date} 访客列表</h3>
                      <button onClick={() => { setVisitorModal({ ...visitorModal, open: false }); setVisitorProductsModal({ visitor: null }) }} className="text-gray-400 hover:text-gray-600">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
                        </svg>
                      </button>
                    </div>
                    <div className="p-3 sm:p-5 overflow-y-auto max-h-[60vh]">
                      {visitorModal.loading ? (
                        <p className="text-center text-gray-400 py-8">加载中...</p>
                      ) : visitorModal.visitors.length === 0 ? (
                        <p className="text-center text-gray-400 py-8">暂无访客记录</p>
                      ) : (
                        <div className="space-y-3">
                          {visitorModal.visitors.map((v) => (
                            <div key={v.id} className="flex items-center gap-3 p-3 rounded-lg bg-gray-50">
                              <img
                                src={v.icon_url || ''}
                                alt={v.nick_name}
                                className="w-10 h-10 rounded-full object-cover bg-gray-200 shrink-0"
                                onError={(e) => { (e.target as HTMLImageElement).src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect fill="%23e5e7eb" width="40" height="40"/><text x="50%" y="55%" text-anchor="middle" fill="%239ca3af" font-size="16">?</text></svg>' }}
                              />
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-gray-900 truncate">{v.nick_name || '未知'}</p>
                                <p className="text-xs text-gray-500 truncate">
                                  {v.city_name ? `${v.city_name} · ` : ''}{v.description || ''}
                                </p>
                              </div>
                              <button
                                onClick={() => setVisitorProductsModal({ visitor: v })}
                                className="text-blue-600 hover:text-blue-800 text-sm shrink-0"
                              >
                                查看商品
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </Modal>
              )}

              {/* 访客商品弹窗 */}
              <VisitorProductsModal
                visitor={visitorProductsModal.visitor}
                onClose={() => setVisitorProductsModal({ visitor: null })}
              />
            </>
          ) : (
            <p className="text-center text-gray-400 py-12">商品不存在</p>
          )}
        </div>

        {/* 底部操作栏（固定，不随内容滚动） */}
        <div className="shrink-0 bg-white border-t border-gray-200 px-4 sm:px-6 py-3 flex justify-end gap-2">
          <button
            onClick={() => setCompareProduct(product)}
            disabled={!product}
            className="px-4 py-2 border border-cyan-300 text-cyan-600 rounded-md hover:bg-cyan-50 text-sm disabled:opacity-50"
          >
            比价
          </button>
          <button
            onClick={handleRefresh}
            disabled={refreshing || !productId}
            className="px-4 py-2 border border-gray-300 rounded-md hover:bg-gray-50 text-sm disabled:opacity-50"
          >
            {refreshing ? '刷新中...' : '刷新'}
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-sm"
          >
            关闭
          </button>
        </div>
      </div>
      </Modal>

      {/* 点击比价 → 复用比价抽屉（同 z-50，DOM 在后叠在本抽屉之上） */}
      <PriceCompareDrawer product={compareProduct} onClose={() => setCompareProduct(null)} />
    </>
  )
}
