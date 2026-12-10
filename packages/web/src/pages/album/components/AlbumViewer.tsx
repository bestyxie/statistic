import { useEffect, useState } from 'react'
import type { DailyProduct } from '@statistic/shared'

interface Props {
  product: DailyProduct
  onClose: () => void
}

function resolveImages(product: DailyProduct): string[] {
  if (product.imageUrls.length > 0) return product.imageUrls
  return product.imageUrl ? [product.imageUrl] : []
}

export default function AlbumViewer({ product, onClose }: Props) {
  const images = resolveImages(product)
  const count = images.length
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (count === 0) return
      if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + count) % count)
      if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % count)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [count, onClose])

  if (count === 0) return null

  const prev = () => setIndex((i) => (i - 1 + count) % count)
  const next = () => setIndex((i) => (i + 1) % count)

  return (
    <div className="fixed inset-0 z-[70] bg-black/85 flex flex-col" onClick={onClose}>
      <div
        className="flex shrink-0 items-center justify-between gap-4 px-4 py-3 text-sm text-white/90"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="shrink-0 tabular-nums">{index + 1} / {count}</span>
        <button onClick={onClose} className="ml-auto text-2xl leading-none text-white/80 hover:text-white" aria-label="关闭">&times;</button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4 pb-3">
        <img
          src={images[index]}
          alt=""
          className="max-h-full max-w-full rounded object-contain"
          onClick={(e) => e.stopPropagation()}
        />
        {count > 1 && (
          <>
            <button
              onClick={(e) => { e.stopPropagation(); prev() }}
              className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/25"
              aria-label="上一张"
            >‹</button>
            <button
              onClick={(e) => { e.stopPropagation(); next() }}
              className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-2xl text-white hover:bg-white/25"
              aria-label="下一张"
            >›</button>
          </>
        )}
      </div>

      <div className="shrink-0 px-4 pb-4 text-center" onClick={(e) => e.stopPropagation()}>
        {(product.description || product.title) && (
          <p className="mx-auto max-w-3xl text-sm text-white/85 line-clamp-2">{product.description || product.title}</p>
        )}
        {product.price !== null && <p className="mt-1 text-base font-medium text-white">¥{product.price}</p>}
      </div>
    </div>
  )
}
