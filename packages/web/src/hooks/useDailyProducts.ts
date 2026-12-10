import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { DailyProduct, ProductLabel, Shop } from '@statistic/shared'

const PAGE_SIZE = 30

function todayStr(): string {
  return new Date().toISOString().slice(0, 10)
}

interface Query {
  labelId: string
  keyword: string
  date: string
  page: number
  shopId: string
}

export function useDailyProducts(initialDate: string = todayStr()) {
  const [labels, setLabels] = useState<ProductLabel[]>([])
  const [shops, setShops] = useState<Shop[]>([])
  const [keywordInput, setKeywordInput] = useState('')
  const [query, setQuery] = useState<Query>(() => ({ labelId: '', keyword: '', date: initialDate, page: 1, shopId: '' }))
  const [items, setItems] = useState<DailyProduct[]>([])
  const [info, setInfo] = useState({ day_upload: '0', mouth_upload: '0' })
  const [imported, setImported] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api.getLabels().then(setLabels).catch(() => {})
    api.getShops().then(setShops).catch(() => {})
  }, [])

  const load = useCallback(() => {
    let cancelled = false
    api.importDailyProducts({
      label_id: query.labelId || undefined,
      keyword: query.keyword || undefined,
      date: query.date,
      page: query.page,
      page_size: PAGE_SIZE,
      shop_id: query.shopId || undefined,
    })
      .then((res) => {
        if (cancelled) return
        setItems(res.items)
        setInfo(res.info)
        setImported(res.imported)
        setHasMore(res.has_more)
        setError('')
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setItems([])
        setImported(0)
        setHasMore(false)
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [query])

  useEffect(() => { load() }, [load])

  const startLoading = () => {
    setLoading(true)
    setError('')
  }

  const changeLabel = (value: string) => {
    startLoading()
    setQuery((q) => ({ ...q, labelId: value, page: 1 }))
  }

  const changeShop = (value: string) => {
    startLoading()
    setQuery((q) => ({ ...q, shopId: value, page: 1 }))
  }

  const changeDate = (value: string) => {
    startLoading()
    setQuery((q) => ({ ...q, date: value, page: 1 }))
  }

  const search = () => {
    startLoading()
    setQuery((q) => ({ ...q, keyword: keywordInput.trim(), page: 1 }))
  }

  const changePage = (value: number) => {
    startLoading()
    setQuery((q) => ({ ...q, page: value }))
  }

  const reload = () => {
    startLoading()
    setQuery((q) => ({ ...q }))
  }

  return {
    labels,
    shops,
    labelId: query.labelId,
    changeLabel,
    shopId: query.shopId,
    changeShop,
    keywordInput,
    setKeywordInput,
    search,
    date: query.date,
    changeDate,
    page: query.page,
    changePage,
    reload,
    items,
    info,
    imported,
    hasMore,
    loading,
    error,
  }
}
