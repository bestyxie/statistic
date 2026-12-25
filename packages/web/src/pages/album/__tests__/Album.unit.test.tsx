import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DailyProduct, DailyProductsResult } from '@statistic/shared'
import Album from '../Album'
import { api } from '../../../lib/api'
import { MessageContext, type MessageApi } from '../../../components/ui/message-context'

// mock 工厂在提升后先于一切执行，内部只能用工厂自己创建的对象
vi.mock('../../../lib/api', () => ({
  api: {
    importDailyProducts: vi.fn(),
    getLabels: vi.fn(),
    getShops: vi.fn(),
    refreshProducts: vi.fn(),
    refreshProductsByImages: vi.fn(),
    priceCompare: vi.fn(),
    priceCompareByImage: vi.fn(),
    updateProductPrice: vi.fn(),
    getProductStats: vi.fn(),
    getProductLabels: vi.fn(),
    getProductVisitors: vi.fn(),
  },
}))

const IMG = (n: number) => `http://img/person/uid/source-${n}/${n}.jpg`

function product(n: number, overrides: Partial<DailyProduct> = {}): DailyProduct {
  return {
    id: `row-${n}`,
    product_id: '',
    shop_id: 'shop-1',
    code: `12608562${String(n).padStart(2, '0')}`,
    title: `标题${n}`,
    description: `商品描述${n}`,
    price: 100 + n,
    imageUrl: IMG(n),
    imageUrls: [IMG(n)],
    shopCode: '23923',
    createdTime: 1796795960000 + n,
    ...overrides,
  }
}

function resultOf(items: DailyProduct[]): DailyProductsResult {
  return { items, page: 1, page_size: 30, has_more: false, imported: 0, shop_id: 'shop-1', info: { day_upload: '0', mouth_upload: '0' } }
}

function rowOf(description: string): HTMLElement {
  const cell = screen.getByText(description)
  return cell.closest('tr') ?? document.createElement('tr')
}

// 页面的操作结果通过 useMessage 提示，不渲染进 DOM；注入 mock 后断言调用的文案
let message: MessageApi

async function renderWith(items: DailyProduct[]) {
  vi.mocked(api.importDailyProducts).mockResolvedValue(resultOf(items))
  render(
    <MessageContext.Provider value={message}>
      <Album />
    </MessageContext.Provider>,
  )
  await waitFor(() => expect(screen.getByText(items[0].description)).toBeInTheDocument())
}

beforeEach(() => {
  vi.resetAllMocks()
  message = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
  vi.mocked(api.getLabels).mockResolvedValue([])
  vi.mocked(api.getShops).mockResolvedValue([])
})

afterEach(() => {
  cleanup()
})

describe('Album — 列表直接展示第三方数据，不依赖入库', () => {
  it('渲染上游返回的商品：描述、价格、日期', async () => {
    await renderWith([product(1), product(2)])

    expect(screen.getByText('商品描述1')).toBeInTheDocument()
    expect(screen.getByText('商品描述2')).toBeInTheDocument()
    expect(screen.getByText('¥101')).toBeInTheDocument()
    expect(screen.getByText('¥102')).toBeInTheDocument()
    expect(screen.getAllByText('2026-12-09')).toHaveLength(2)
  })

  it('未入库的商品（无 product_id）复选框可用，可以勾选并全选', async () => {
    await renderWith([product(1), product(2)])

    const first = within(rowOf('商品描述1')).getByRole('checkbox')
    expect(first).toBeEnabled()
    fireEvent.click(first)
    expect(first).toBeChecked()
    expect(screen.getByText('已选 1 个商品')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '批量改价' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: '全选' }))
    expect(within(rowOf('商品描述2')).getByRole('checkbox')).toBeChecked()
    expect(screen.getByText('已选 2 个商品')).toBeInTheDocument()
  })

  it('统计：未入库的商品显示为禁用，鼠标移上去提示「该商品没有访问数据」', async () => {
    await renderWith([product(1)])

    const stat = within(rowOf('商品描述1')).getByText('统计')
    expect(stat).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('button', { name: '统计' })).toBeNull()
    expect(api.getProductStats).not.toHaveBeenCalled()

    fireEvent.mouseEnter(stat)
    expect(await screen.findByText('该商品没有访问数据')).toBeInTheDocument()
  })

  it('统计：已入库的商品是可点击的按钮，点击后用本地商品 id 请求访问数据', async () => {
    // 统计抽屉打开后会拉取数据：按接口契约给最小的返回值
    const row = product(1, { product_id: 'local-1' })
    vi.mocked(api.getProductStats).mockResolvedValue({
      product: { id: 'local-1', shop_id: 'shop-1', name: row.title, image_url: IMG(1), description: row.description, sku: row.code, price: '101', created_at: '', updated_at: '' },
      stats: [],
    })
    // 抽屉打开时还会拉一次商品标签
    vi.mocked(api.getProductLabels).mockResolvedValue([])
    await renderWith([row])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('button', { name: '统计' }))

    await waitFor(() => expect(api.getProductStats).toHaveBeenCalledWith('local-1', expect.any(String), expect.any(String)))
    expect(screen.queryByText('该商品没有访问数据')).toBeNull()
  })

  it('改价、比价、刷新三个按钮对未入库的商品同样可用', async () => {
    await renderWith([product(1)])
    const row = rowOf('商品描述1')

    expect(within(row).getByRole('button', { name: '改价' })).toBeEnabled()
    expect(within(row).getByRole('button', { name: '比价' })).toBeEnabled()
    expect(within(row).getByRole('button', { name: '刷新' })).toBeEnabled()
  })
})

describe('Album — 刷新用图片地址，不依赖本地商品 id', () => {
  it('单条刷新：把该商品的封面图地址交给刷新接口', async () => {
    vi.mocked(api.refreshProductsByImages).mockResolvedValue({ success: true, count: 1, refreshed_at: 'now' })
    await renderWith([product(1)])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('button', { name: '刷新' }))

    await waitFor(() => expect(api.refreshProductsByImages).toHaveBeenCalledWith([IMG(1)]))
    // 不再走按本地商品 id 的旧入参
    expect(api.refreshProducts).not.toHaveBeenCalled()
    expect(message.success).toHaveBeenCalledWith('刷新成功，共刷新 1 个商品')
  })

  it('批量刷新：把所有选中商品的封面图地址一次交给刷新接口，成功后清空选中', async () => {
    vi.mocked(api.refreshProductsByImages).mockResolvedValue({ success: true, count: 2, refreshed_at: 'now' })
    await renderWith([product(1), product(2), product(3)])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('checkbox'))
    fireEvent.click(within(rowOf('商品描述3')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '批量刷新' }))

    await waitFor(() => expect(api.refreshProductsByImages).toHaveBeenCalledWith([IMG(1), IMG(3)]))
    await waitFor(() => expect(screen.queryByText('已选 2 个商品')).toBeNull())
  })

  it('源站拒绝刷新时（如超出每日次数），把源站的提示显示给用户，且不清空选中', async () => {
    vi.mocked(api.refreshProductsByImages).mockRejectedValue(new Error('今日刷新次数已达上限'))
    await renderWith([product(1)])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '批量刷新' }))

    await waitFor(() => expect(message.error).toHaveBeenCalledWith('今日刷新次数已达上限'))
    expect(message.success).not.toHaveBeenCalled()
    expect(screen.getByText('已选 1 个商品')).toBeInTheDocument()
  })

  it('没有封面图的商品：刷新与比价按钮禁用并说明原因', async () => {
    await renderWith([product(1, { imageUrl: '', imageUrls: [] })])
    const row = rowOf('商品描述1')

    const refresh = within(row).getByRole('button', { name: '刷新' })
    const compare = within(row).getByRole('button', { name: '比价' })
    expect(refresh).toBeDisabled()
    expect(compare).toBeDisabled()
    expect(refresh).toHaveAttribute('title', '该商品没有封面图，无法刷新')
    expect(compare).toHaveAttribute('title', '该商品没有封面图，无法比价')
  })
})

describe('Album — 改价与比价用商品 code / 封面图，不依赖本地商品 id', () => {
  it('单条改价：按商品 code 提交，成功后列表里显示新价', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 88 })
    await renderWith([product(1)])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('button', { name: '改价' }))
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '88' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(api.updateProductPrice).toHaveBeenCalledWith('1260856201', 88))
    await waitFor(() => expect(screen.queryByLabelText('新价格')).toBeNull())
    expect(screen.getByText('¥88')).toBeInTheDocument()
    expect(screen.queryByText('¥101')).toBeNull()
  })

  it('改价后，批量改价的「当前价」按新价计算', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 50 })
    await renderWith([product(1)])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('button', { name: '改价' }))
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))
    await waitFor(() => expect(screen.queryByLabelText('新价格')).toBeNull())

    fireEvent.click(within(rowOf('商品描述1')).getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: '批量改价' }))
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '+10' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(api.updateProductPrice).toHaveBeenLastCalledWith('1260856201', 60))
  })

  it('批量改价：每个选中商品各按自己的 code 提交', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 66 })
    await renderWith([product(1), product(2)])

    fireEvent.click(screen.getByRole('checkbox', { name: '全选' }))
    fireEvent.click(screen.getByRole('button', { name: '批量改价' }))
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '66' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(api.updateProductPrice).toHaveBeenCalledWith('1260856201', 66))
    await waitFor(() => expect(api.updateProductPrice).toHaveBeenCalledWith('1260856202', 66))
    // 两行都显示新价
    expect(screen.getAllByText('¥66')).toHaveLength(2)
    expect(message.success).toHaveBeenCalledWith('批量改价成功，共 2 个商品')
  })

  it('比价：按封面图直比，并把列表里的现价带过去', async () => {
    vi.mocked(api.priceCompareByImage).mockResolvedValue({ myPrice: 101, items: [] })
    await renderWith([product(1)])

    fireEvent.click(within(rowOf('商品描述1')).getByRole('button', { name: '比价' }))

    await waitFor(() => expect(api.priceCompareByImage).toHaveBeenCalledWith(IMG(1), 101))
    expect(api.priceCompare).not.toHaveBeenCalled()
    expect(await screen.findByText('没有找到相似商品')).toBeInTheDocument()
  })
})
