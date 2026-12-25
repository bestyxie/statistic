import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Product, PriceCompareResult } from '@statistic/shared'
import { MessageContext, type MessageApi } from '../ui/message-context'

vi.mock('../../lib/api', () => ({
  api: { priceCompare: vi.fn(), priceCompareByImage: vi.fn(), updateProductPrice: vi.fn() },
}))

const { api } = await import('../../lib/api')
const PriceCompareDrawer = (await import('../PriceCompareDrawer')).default

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const product: Product = {
  id: 'p-1',
  shop_id: 'shop-1',
  name: '测试商品',
  image_url: 'http://img.example.com/cover.jpg',
  description: '腰带',
  sku: 'SKU-1',
  price: '160',
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
}

// 顺序同接口原样返回（不排序）：贵在前、最低价在中间
const result: PriceCompareResult = {
  myPrice: 160,
  items: [
    { id: 'gx-1', merchantUid: 'shop-b', description: '贵同款描述', merchant: '档口乙', price: 300, imageUrl: 'http://img.example.com/2.jpg', createdTime: 1796107649000 },
    { id: 'gx-2', merchantUid: 'shop-a', description: '便宜同款描述', merchant: '档口甲', price: 80, imageUrl: 'http://img.example.com/1.jpg', createdTime: 1795665961000 },
    { id: 'gx-3', merchantUid: '', description: '无价同款描述', merchant: '档口丙', price: null, imageUrl: 'http://img.example.com/3.jpg', createdTime: null },
  ],
}

describe('PriceCompareDrawer', () => {
  beforeEach(() => {
    vi.mocked(api.priceCompare).mockResolvedValue(result)
  })

  it('打开时请求比价接口并展示加载态', async () => {
    let resolve!: (v: PriceCompareResult) => void
    vi.mocked(api.priceCompare).mockReturnValue(new Promise<PriceCompareResult>((r) => { resolve = r }))
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)
    expect(api.priceCompare).toHaveBeenCalledWith('p-1')
    expect(screen.getByText('比价中...')).toBeInTheDocument()
    resolve(result)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())
  })

  it('渲染结果列表：低价红色高亮、统计行、本店价格', async () => {
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    // 统计行：3 家、最低 80、低于本店 1 家（null 价不计）——最低价在嵌套 span 里，断整段 textContent
    const stats = screen.getByText(/共 3 家/)
    expect(stats.textContent).toContain('最低')
    expect(stats.textContent).toContain('¥80')
    expect(stats.textContent).toContain('低于本店 1 家')

    // 本店价格
    expect(screen.getAllByText('¥160').length).toBeGreaterThan(0)

    // 低于本店价 → 红色（统计行最低价与列表项两处）；高于 → 灰色；null → 占位符
    for (const el of screen.getAllByText('¥80')) {
      expect(el.className).toContain('text-red-600')
    }
    const expensive = screen.getByText('¥300')
    expect(expensive.className).toContain('text-gray-500')
    expect(screen.getByText('—')).toBeInTheDocument()

    // 展示商品上架时间；缺失（null）的不显示
    expect(screen.getByText('上架 2026-12-01')).toBeInTheDocument()
    expect(screen.getByText('上架 2026-11-26')).toBeInTheDocument()
    expect(screen.queryByText('上架 -')).toBeNull()

    // 店名渲染成源店铺外链（新 tab）；无 uid 的保持纯文本
    const link = screen.getByRole('link', { name: '档口甲' })
    expect(link).toHaveAttribute('href', 'https://gxhy1688.com/Shopindex?marketCode=gz&uid=shop-a')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(screen.queryByRole('link', { name: '档口丙' })).toBeNull()
  })

  it('请求失败显示错误与重试按钮，重试成功后渲染结果', async () => {
    vi.mocked(api.priceCompare)
      .mockRejectedValueOnce(new Error('比价服务暂不可用'))
      .mockResolvedValueOnce(result)
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)

    await waitFor(() => expect(screen.getByText('比价服务暂不可用')).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())
    expect(api.priceCompare).toHaveBeenCalledTimes(2)
  })

  it('改价：弹窗预填当前价，确定后调接口并即时更新本店价格', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 128 })
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '改价' }))
    expect(screen.getByLabelText('新价格')).toHaveValue('160')

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '128' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    // 改价按商品 code（源站商品编码），不再用本地商品 id
    await waitFor(() => expect(api.updateProductPrice).toHaveBeenCalledWith('SKU-1', 128))
    // 弹窗关闭、本店价格显示新价
    await waitFor(() => expect(screen.queryByLabelText('新价格')).toBeNull())
    expect(screen.getAllByText('¥128').length).toBeGreaterThan(0)
  })

  it('改价支持相对增减：输入 +10 按当前价计算并提交', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 170 })
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '改价' }))
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '+10' } })
    expect(screen.getByText('调整后价格：¥170')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(api.updateProductPrice).toHaveBeenCalledWith('SKU-1', 170))
    await waitFor(() => expect(screen.queryByLabelText('新价格')).toBeNull())
    expect(screen.getAllByText('¥170').length).toBeGreaterThan(0)
  })

  it('改价失败：弹窗内展示源站错误且不关闭', async () => {
    vi.mocked(api.updateProductPrice).mockRejectedValue(new Error('服务器繁忙，请稍后再试！'))
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '改价' }))
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '99' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(screen.getByText('服务器繁忙，请稍后再试！')).toBeInTheDocument())
    expect(screen.getByLabelText('新价格')).toBeInTheDocument()
    expect(api.updateProductPrice).toHaveBeenCalledWith('SKU-1', 99)
  })

  it('价格为空或非正数时确定按钮禁用，取消直接关闭', async () => {
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    fireEvent.click(screen.getByRole('button', { name: '改价' }))
    const confirm = screen.getByRole('button', { name: '确 定' })

    // 清空 → 禁用；0 → 禁用
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '0' } })
    expect(confirm).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '取 消' }))
    expect(screen.queryByLabelText('新价格')).toBeNull()
    expect(api.updateProductPrice).not.toHaveBeenCalled()
  })

  it('入库商品没有 sku（手动建的商品）时不出现改价入口，避免点了必然失败', async () => {
    render(<PriceCompareDrawer product={{ ...product, sku: '' }} onClose={() => {}} />)
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    expect(screen.queryByRole('button', { name: '改价' })).toBeNull()
  })

  it('源站商品（无 id）按图直比：调 priceCompareByImage，不出现改价入口', async () => {
    vi.mocked(api.priceCompareByImage).mockResolvedValue(result)
    render(
      <PriceCompareDrawer
        product={{ id: null, image_url: 'http://img.example.com/cover.jpg', description: '源站腰带', sku: '1259736886', sourcePrice: 160 }}
        onClose={() => {}}
      />,
    )

    await waitFor(() => expect(api.priceCompareByImage).toHaveBeenCalledWith('http://img.example.com/cover.jpg', 160))
    expect(api.priceCompare).not.toHaveBeenCalled()
    expect(await screen.findByText('档口甲')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '改价' })).toBeNull()
    // 比价结果里的「本店价格」用调用方传入的现价
    expect(screen.getByText('¥160')).toBeInTheDocument()
  })

  it('点复制 uid 把 holder 写入剪贴板；无 uid 的行不渲染按钮', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    const message: MessageApi = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
    render(
      <MessageContext.Provider value={message}>
        <PriceCompareDrawer product={product} onClose={() => {}} />
      </MessageContext.Provider>,
    )
    await waitFor(() => expect(screen.getByText('档口甲')).toBeInTheDocument())

    const buttons = screen.getAllByRole('button', { name: '复制 uid' })
    // 3 行里只有 2 行有 merchantUid
    expect(buttons).toHaveLength(2)

    fireEvent.click(buttons[1]) // 档口甲 → shop-a
    expect(writeText).toHaveBeenCalledWith('shop-a')
    await waitFor(() => expect(message.success).toHaveBeenCalledWith('已复制 uid'))

    // 复制失败走错误提示
    vi.mocked(writeText).mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(buttons[0]) // 档口乙 → shop-b
    expect(writeText).toHaveBeenCalledWith('shop-b')
    await waitFor(() => expect(message.error).toHaveBeenCalledWith('复制失败'))
  })

  it('product 为空时不请求、不渲染面板内容', () => {
    render(<PriceCompareDrawer product={null} onClose={() => {}} />)
    expect(api.priceCompare).not.toHaveBeenCalled()
    expect(screen.queryByText('比价中...')).toBeNull()
  })

  it('结果描述去换行单行截断，悬停浮层显示完整原文', async () => {
    vi.mocked(api.priceCompare).mockResolvedValueOnce({
      myPrice: null,
      items: [{ id: 'gx-9', merchantUid: '', description: '福袋托特\n松弛感通勤天花板', merchant: '档口甲', price: 80, imageUrl: '', createdTime: null }],
    })
    render(<PriceCompareDrawer product={product} onClose={() => {}} />)

    const line = await screen.findByText('福袋托特 松弛感通勤天花板')
    expect(line.className).toContain('truncate')
    // 不再用原生 title，悬停由浮层承接
    expect(line.getAttribute('title')).toBeNull()

    const wrap = line.parentElement!
    fireEvent.mouseEnter(wrap)
    // 浮层 portal 到 body（z-[80]），内容为原始完整描述（含换行）
    const popup = document.querySelector('div[class*="z-[80]"]')
    expect(popup?.parentElement).toBe(document.body)
    expect(popup?.textContent).toBe('福袋托特\n松弛感通勤天花板')
  })
})
