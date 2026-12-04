import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import type { Product } from '@statistic/shared'

vi.mock('../../lib/api', () => ({
  api: { getProductStats: vi.fn(), getProductLabels: vi.fn() },
}))

// 桩掉子弹窗与图表，只验证比价按钮的打开时机与传参
vi.mock('../VisitorProductsModal', () => ({ default: () => null }))
vi.mock('../PriceCompareDrawer', () => ({
  default: ({ product }: { product: { id: string } | null }) =>
    product ? <div data-testid="compare-drawer">{product.id}</div> : null,
}))
vi.mock('recharts', () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  LineChart: () => null,
  Line: () => null,
  XAxis: () => null,
  YAxis: () => null,
  CartesianGrid: () => null,
  Tooltip: () => null,
  Legend: () => null,
}))

const { api } = await import('../../lib/api')
const ProductDetailDrawer = (await import('../ProductDetailDrawer')).default

const product: Product = {
  id: 'p-1',
  shop_id: 'shop-1',
  name: '腰带',
  image_url: 'http://img.example.com/1.jpg',
  description: '牛皮腰带',
  sku: 'SKU-1',
  price: '160',
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ProductDetailDrawer', () => {
  beforeEach(() => {
    vi.mocked(api.getProductStats).mockResolvedValue({ product, stats: [] })
    vi.mocked(api.getProductLabels).mockResolvedValue([])
  })

  it('底部操作栏有比价按钮，点击打开比价抽屉并传入当前商品', async () => {
    render(<ProductDetailDrawer productId="p-1" onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('牛皮腰带')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '比价' }))
    expect(screen.getByTestId('compare-drawer').textContent).toBe('p-1')
  })
})
