import { useCallback, useEffect, useState } from 'react'
import type { SourceShop, TransferLabel, TransferSourceProduct } from '@statistic/shared'
import { api } from '../../lib/api'
import ShopPicker from './components/ShopPicker'
import SourceProductGrid from './components/SourceProductGrid'
import TransferDialog, { type TransferPlan } from './components/TransferDialog'
import TransferQueue from './components/TransferQueue'
import { useTransferQueue } from './useTransferQueue'

/** 搬图页：选源店铺 → 浏览勾选 → 弹窗定参数 → 队列逐件搬运 */
export default function Transfer() {
  const [shops, setShops] = useState<SourceShop[]>([])
  const [labels, setLabels] = useState<TransferLabel[]>([])
  const [currentUid, setCurrentUid] = useState('')
  const [shopName, setShopName] = useState('')
  const [items, setItems] = useState<TransferSourceProduct[]>([])
  const [loading, setLoading] = useState(false)
  const [browsing, setBrowsing] = useState(false)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [dialogItems, setDialogItems] = useState<TransferSourceProduct[] | null>(null)

  const refreshShops = useCallback(async () => {
    try {
      const res = await api.getTransferShops()
      setShops(res.shops)
    } catch { /* 店铺列表失败不阻塞浏览 */ }
  }, [])

  const loadList = useCallback(async (uid: string, p: number, kw: string) => {
    setBrowsing(true)
    setLoading(true)
    setError('')
    try {
      const res = await api.getTransferSourceList(uid, p, kw)
      setItems(res.items)
      setHasMore(res.has_more)
      setShopName(res.shop.name)
    } catch (e) {
      setItems([])
      setHasMore(false)
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
      setBrowsing(false)
    }
  }, [])

  useEffect(() => {
    api.getTransferShops().then((r) => setShops(r.shops)).catch(() => { /* 店铺列表失败不阻塞浏览 */ })
    api.getTransferLabels().then((r) => setLabels(r.labels)).catch(() => { /* 标签失败不阻塞浏览 */ })
  }, [])

  // 队列跑完：刷新列表「已搬运」角标 + 店铺累计数
  const handleQueueFinish = useCallback(() => {
    if (currentUid) void loadList(currentUid, page, keyword)
    void refreshShops()
  }, [currentUid, page, keyword, loadList, refreshShops])

  const queue = useTransferQueue(handleQueueFinish)

  const browse = (uid: string) => {
    setCurrentUid(uid)
    setPage(1)
    setKeyword('')
    void loadList(uid, 1, '')
    void refreshShops()
  }

  const selectShop = (uid: string) => {
    if (uid === currentUid) return
    browse(uid)
  }

  const removeShop = async (uid: string) => {
    try {
      await api.deleteTransferShop(uid)
      await refreshShops()
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    }
  }

  const handleDialogSubmit = (plan: TransferPlan) => {
    if (!currentUid) return
    queue.enqueue(plan.items.map((p) => ({
      code: p.code,
      description: p.description,
      price: p.price,
      sourceUid: currentUid,
      labels: plan.labels,
    })))
    setDialogItems(null)
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-800">商品搬运</h1>
        {shopName && <span className="text-sm text-gray-500">当前源店：{shopName}</span>}
      </div>

      <ShopPicker
        shops={shops}
        currentUid={currentUid}
        busy={browsing}
        onSelect={selectShop}
        onRemove={removeShop}
        onBrowse={browse}
      />

      {currentUid && (
        <SourceProductGrid
          items={items}
          loading={loading}
          error={error}
          keyword={keyword}
          onKeywordChange={setKeyword}
          onSearch={() => {
            setPage(1)
            void loadList(currentUid, 1, keyword)
          }}
          page={page}
          hasMore={hasMore}
          onPrev={() => {
            const p = Math.max(page - 1, 1)
            setPage(p)
            void loadList(currentUid, p, keyword)
          }}
          onNext={() => {
            const p = page + 1
            setPage(p)
            void loadList(currentUid, p, keyword)
          }}
          onTransfer={(item) => setDialogItems([item])}
          onBatchTransfer={(list) => setDialogItems(list)}
        />
      )}

      {queue.items.length > 0 && (
        <TransferQueue items={queue.items} onRetry={queue.retry} onClear={queue.clear} />
      )}

      {dialogItems && (
        <TransferDialog
          items={dialogItems}
          labels={labels}
          onClose={() => setDialogItems(null)}
          onSubmit={handleDialogSubmit}
        />
      )}
    </div>
  )
}
