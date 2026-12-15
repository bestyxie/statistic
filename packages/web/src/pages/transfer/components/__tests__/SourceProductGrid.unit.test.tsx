import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TransferSourceProduct } from '@statistic/shared'
import SourceProductGrid from '../SourceProductGrid'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function item(overrides: Partial<TransferSourceProduct> = {}): TransferSourceProduct {
  return {
    code: '1259736886',
    description: '源头工厂直销 头层牛皮',
    price: 888,
    picture_count: 2,
    media_type: 0,
    is_video: false,
    pics: ['http://img/0.jpg', 'http://img/1.jpg'],
    source_uid: 'uid-a',
    transferred: false,
    ...overrides,
  }
}

function setup(overrides: Partial<Parameters<typeof SourceProductGrid>[0]> = {}) {
  const props = {
    items: [item(), item({ code: '222', description: '第二个商品', price: 66, picture_count: 3 })],
    loading: false,
    error: '',
    keyword: '',
    onKeywordChange: vi.fn(),
    onSearch: vi.fn(),
    page: 1,
    hasMore: true,
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onTransfer: vi.fn(),
    onBatchTransfer: vi.fn(),
    ...overrides,
  }
  render(<SourceProductGrid {...props} />)
  return props
}

describe('SourceProductGrid', () => {
  it('渲染商品卡：描述、价格、首图、张数', () => {
    setup()
    expect(screen.getByText('源头工厂直销 头层牛皮')).toBeInTheDocument()
    expect(screen.getByText('¥888')).toBeInTheDocument()
    expect(screen.getByAltText('源头工厂直销 头层牛皮')).toHaveAttribute('src', 'http://img/0.jpg')
    expect(screen.getByText('2 张')).toBeInTheDocument()
  })

  it('已搬运商品显示角标', () => {
    setup({ items: [item({ transferred: true })] })
    expect(screen.getByText('已搬运')).toBeInTheDocument()
  })

  it('视频商品显示标记且不可勾选', () => {
    setup({ items: [item({ is_video: true, media_type: 1, description: '视频包' })] })
    expect(screen.getByText('视频')).toBeInTheDocument()
    expect(screen.getByRole('checkbox')).toBeDisabled()
  })

  it('点单件搬运按钮触发 onTransfer', () => {
    const props = setup({ items: [item()] })
    fireEvent.click(screen.getByText('搬运'))
    expect(props.onTransfer).toHaveBeenCalledWith(expect.objectContaining({ code: '1259736886' }))
  })

  it('勾选后显示已选数，批量搬运传出选中件', () => {
    const props = setup()
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    expect(screen.getByText('已选 1 件')).toBeInTheDocument()
    fireEvent.click(screen.getByText('批量搬运'))
    expect(props.onBatchTransfer).toHaveBeenCalledWith([expect.objectContaining({ code: '1259736886' })])
  })

  it('翻页按钮禁用逻辑与回调', () => {
    const props = setup({ page: 2, hasMore: false })
    expect(screen.getByText('上一页')).toBeEnabled()
    expect(screen.getByText('下一页')).toBeDisabled()
    fireEvent.click(screen.getByText('上一页'))
    expect(props.onPrev).toHaveBeenCalled()
  })

  it('第一页时上一页禁用', () => {
    setup({ page: 1 })
    expect(screen.getByText('上一页')).toBeDisabled()
    expect(screen.getByText('下一页')).toBeEnabled()
  })

  it('关键词回车触发搜索', () => {
    const props = setup({ keyword: '绿色' })
    fireEvent.keyDown(screen.getByPlaceholderText('搜索商品描述...'), { key: 'Enter' })
    expect(props.onSearch).toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('搜索商品描述...'), { target: { value: '红色' } })
    expect(props.onKeywordChange).toHaveBeenCalledWith('红色')
  })

  it('加载中与错误态', () => {
    setup({ items: [], loading: true })
    expect(screen.getByText('加载中...')).toBeInTheDocument()
    cleanup()
    setup({ items: [], error: '上游接口请求失败' })
    expect(screen.getByText('上游接口请求失败')).toBeInTheDocument()
  })

  it('空列表提示', () => {
    setup({ items: [], hasMore: false })
    expect(screen.getByText('该店铺暂无商品')).toBeInTheDocument()
  })
})
