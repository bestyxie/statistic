import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import Modal from './ui/Modal'
import HoverPopup from './HoverPopup'
import { useImagePreview } from './mobile/MobileImagePreview'
import type { PriceCompareItem, PriceCompareResult } from '@statistic/shared'

/** 发起比价所需的最小商品信息（Product、LabelProductStat 均结构兼容） */
export interface PriceCompareTarget {
  id: string
  image_url: string
  description: string
  sku: string
}

interface Props {
  product: PriceCompareTarget | null
  onClose: () => void
}

/** 有报价的结果项（null 价已过滤，便于比较与取最低价） */
type PricedItem = PriceCompareItem & { price: number }

function formatDate(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export default function PriceCompareDrawer({ product, onClose }: Props) {
  const { show: showImage } = useImagePreview()
  const [result, setResult] = useState<PriceCompareResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  // 重试计数：变更即重新请求
  const [retryCount, setRetryCount] = useState(0)

  // 改价弹窗（嵌套在抽屉内）：本地记录改成功的价，抽屉里即时生效
  const [editing, setEditing] = useState(false)
  const [editPrice, setEditPrice] = useState('')
  const [saving, setSaving] = useState(false)
  const [editError, setEditError] = useState('')
  const [localPrice, setLocalPrice] = useState<number | null>(null)

  useEffect(() => {
    if (!product) return
    const run = async () => {
      setLoading(true)
      setError('')
      setResult(null)
      setLocalPrice(null)
      try {
        setResult(await api.priceCompare(product.id))
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : '比价失败')
      } finally {
        setLoading(false)
      }
    }
    run()
  }, [product, retryCount])

  const items = result?.items ?? []
  const myPrice = localPrice ?? result?.myPrice ?? null
  // 列表按接口原顺序展示，最低价从全部有价项中取
  const priced = items.filter((i): i is PricedItem => i.price !== null)
  const minPrice = priced.length > 0 ? Math.min(...priced.map((i) => i.price)) : null
  const cheaperCount = myPrice !== null ? priced.filter((i) => i.price < myPrice).length : 0

  // 改价提交：成功后关弹窗、本店价格即时切到新价；失败留在弹窗内展示源站错误
  const newPrice = Number(editPrice)
  const validPrice = editPrice !== '' && Number.isFinite(newPrice) && newPrice > 0

  const openEdit = () => {
    setEditPrice(myPrice !== null ? String(myPrice) : '')
    setEditError('')
    setEditing(true)
  }

  const submitPrice = async () => {
    if (!product || !validPrice) return
    setSaving(true)
    setEditError('')
    try {
      await api.updateProductPrice(product.id, newPrice)
      setLocalPrice(newPrice)
      setEditing(false)
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : '改价失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={!!product} onClose={onClose} variant="drawer">
      <div className="p-3 sm:p-6 overflow-hidden flex flex-col">
        <div className="flex items-center justify-between mb-3 sm:mb-4">
          <h2 className="text-sm sm:text-lg font-semibold max-w-[250px] sm:max-w-[400px] truncate" title={product?.description || product?.sku}>比价 — {product?.description || product?.sku}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-2xl leading-none">&times;</button>
        </div>

        {/* 本商品信息卡 */}
        <div className="flex items-center gap-3 p-2 sm:p-3 mb-3 bg-gray-50 rounded-lg">
          {product?.image_url ? (
            <img src={product.image_url} alt="" className="w-14 h-14 rounded object-cover bg-gray-100 shrink-0" />
          ) : (
            <div className="w-14 h-14 rounded bg-gray-200 flex items-center justify-center text-gray-400 text-xs shrink-0">无图</div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm text-gray-800 truncate">{product?.description || '-'}</p>
            <p className="text-sm text-gray-500 mt-1">
              本店价格 <span className="font-medium text-gray-700">{myPrice !== null ? `¥${myPrice}` : '—'}</span>
              <button onClick={openEdit} className="ml-2 text-xs text-blue-600 hover:text-blue-700 hover:underline">改价</button>
            </p>
          </div>
        </div>

        {loading ? (
          <div className="text-center py-12 text-gray-400">比价中...</div>
        ) : error ? (
          <div className="text-center py-12">
            <p className="text-red-500 mb-3">{error}</p>
            <button onClick={() => setRetryCount((n) => n + 1)} className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700">重试</button>
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-12 text-gray-400">没有找到相似商品</div>
        ) : (
          <>
            <p className="text-xs sm:text-sm text-gray-500 mb-2 sm:mb-3">
              共 {items.length} 家{minPrice !== null && <> · 最低 <span className="text-red-600 font-medium">¥{minPrice}</span></>}{myPrice !== null && <> · 低于本店 {cheaperCount} 家</>}
            </p>
            <div className="flex-1 overflow-auto -mx-1 px-1">
              <ul className="divide-y divide-gray-100">
                {items.map((item) => {
                  const cheaper = item.price !== null && myPrice !== null && item.price < myPrice
                  return (
                    <li key={`${item.merchant}-${item.description}-${item.price}`} className="flex items-center gap-3 py-2.5">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt=""
                          loading="lazy"
                          onClick={() => showImage(item.imageUrl)}
                          className="w-16 h-16 rounded object-cover bg-gray-100 cursor-pointer shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded bg-gray-100 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-gray-800 font-medium truncate">{item.merchant || '—'}</p>
                        {/* 外部描述自带换行：去换行单行截断；wrapper 置 block 才有省略号
                            （默认 inline-block 不受列宽约束）；悬停弹层锚定鼠标右下角看全文 */}
                        <HoverPopup
                          anchor="mouse"
                          interactive
                          wrapClassName="block"
                          popup={<div className="p-3 max-w-sm text-sm text-gray-700 whitespace-normal break-all select-text">{item.description}</div>}
                        >
                          <p className="text-xs text-gray-500 mt-0.5 truncate">{item.description.replace(/\r?\n+/g, ' ')}</p>
                        </HoverPopup>
                      </div>
                      <span className={`text-sm font-medium shrink-0 ${cheaper ? 'text-red-600' : 'text-gray-500'}`}>
                        {item.price !== null ? `¥${item.price}` : '—'}
                      </span>
                      {item.createdTime !== null && (
                        <span className="shrink-0 text-xs text-gray-400" title="商品上架时间">上架 {formatDate(item.createdTime)}</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          </>
        )}
      </div>

      {/* 改价弹窗：嵌套在抽屉之上，Esc/遮罩只作用于顶层 */}
      {editing && (
        <Modal open onClose={() => setEditing(false)} size="sm" disableClose>
          <div className="p-5">
            <h3 className="text-base font-bold text-gray-800 mb-4">修改价格</h3>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-400">¥</span>
              <input
                aria-label="新价格"
                type="number"
                autoFocus
                value={editPrice}
                onChange={(e) => setEditPrice(e.target.value)}
                disabled={saving}
                className="w-32 border border-gray-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-xs text-gray-400">当前 {myPrice !== null ? `¥${myPrice}` : '—'}</span>
            </div>
            {editError && <p className="text-xs text-red-500 mt-2">{editError}</p>}
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setEditing(false)} disabled={saving}
                className="px-4 py-2 border border-gray-300 rounded-md text-sm text-gray-600 hover:bg-gray-50">取 消</button>
              <button onClick={submitPrice} disabled={!validPrice || saving}
                className="px-4 py-2 bg-blue-600 text-white text-sm rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed">
                {saving ? '改价中...' : '确 定'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  )
}
