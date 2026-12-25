import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import type { TransferShopLabel, TransferSourceProduct } from '@statistic/shared'
import SourceProductGrid from '../SourceProductGrid'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const shopLabels: TransferShopLabel[] = [
  { label_id: '4190557', label_name: '古奇', label_url: '', sort: 0 },
  { label_id: '4190391', label_name: '路易威登', label_url: '', sort: 1 },
]

function item(overrides: Partial<TransferSourceProduct> = {}): TransferSourceProduct {
  return {
    code: '1259736886',
    description: '源头工厂直销 头层牛皮',
    price: 888,
    picture_count: 2,
    media_type: 0,
    is_video: false,
    pics: ['http://img/0.jpg', 'http://img/1.jpg'],
    created_time: new Date(2026, 10, 30, 12).getTime(),
    source_uid: 'uid-a',
    transferred: false,
    ...overrides,
  }
}

function setupProps(overrides: Partial<Parameters<typeof SourceProductGrid>[0]> = {}) {
  return {
    items: [
      item(),
      item({ code: '222', description: '第二个商品', price: 66, picture_count: 3, created_time: new Date(2026, 10, 29, 12).getTime() }),
    ],
    loading: false,
    error: '',
    keyword: '',
    onKeywordChange: vi.fn(),
    onSearch: vi.fn(),
    shopLabels,
    label: '',
    onLabelChange: vi.fn(),
    page: 1,
    hasMore: true,
    selectionResetKey: 0,
    onFirst: vi.fn(),
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onTransfer: vi.fn(),
    onBatchTransfer: vi.fn(),
    onCompare: vi.fn(),
    ...overrides,
  }
}

function setup(overrides: Partial<Parameters<typeof SourceProductGrid>[0]> = {}) {
  const props = setupProps(overrides)
  render(<SourceProductGrid {...props} />)
  return props
}

describe('SourceProductGrid', () => {
  it('渲染商品卡：描述、价格、首图、张数、上架日期', () => {
    setup()
    expect(screen.getByText('源头工厂直销 头层牛皮')).toBeInTheDocument()
    expect(screen.getByText('¥888')).toBeInTheDocument()
    expect(screen.getByAltText('源头工厂直销 头层牛皮')).toHaveAttribute('src', 'http://img/0.jpg')
    expect(screen.getByText('2 张')).toBeInTheDocument()
    expect(screen.getByText('上架 2026-11-30')).toBeInTheDocument()
    expect(screen.getByText('上架 2026-11-29')).toBeInTheDocument()
  })

  it('图片超过 9 张的卡片提示只搬运前 9 张', () => {
    setup({ items: [item({ picture_count: 12 })] })
    expect(screen.getByText('12 张')).toBeInTheDocument()
    expect(screen.getByText('（搬运前 9 张）')).toBeInTheDocument()
  })

  it('图片不超过 9 张的卡片不显示截断提示', () => {
    setup({ items: [item({ picture_count: 9 })] })
    expect(screen.getByText('9 张')).toBeInTheDocument()
    expect(screen.queryByText(/搬运前/)).toBeNull()
  })

  it('点击商品图片打开全屏查看器，可翻到该商品的全部图片', () => {
    const pics = Array.from({ length: 12 }, (_, i) => `http://img/${i}.jpg`)
    setup({ items: [item({ picture_count: 12, pics })] })

    fireEvent.click(screen.getByRole('button', { name: '查看大图' }))
    const viewerImg = screen.getByRole('presentation')
    expect(viewerImg).toHaveAttribute('src', 'http://img/0.jpg')
    expect(screen.getByText('1 / 12')).toBeInTheDocument()

    // 第 10 张之后的图也能看：搬运时的 9 张截断不影响浏览
    for (let i = 0; i < 10; i++) fireEvent.click(screen.getByRole('button', { name: '下一张' }))
    expect(viewerImg).toHaveAttribute('src', 'http://img/10.jpg')
    expect(screen.getByText('11 / 12')).toBeInTheDocument()
    // 卡片与查看器各显示一次价格
    expect(screen.getAllByText('¥888')).toHaveLength(2)
  })

  it('查看器按 Esc 关闭', () => {
    setup({ items: [item()] })
    fireEvent.click(screen.getByRole('button', { name: '查看大图' }))
    expect(screen.getByText('1 / 2')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('1 / 2')).toBeNull()
  })

  it('无图商品没有查看大图入口', () => {
    setup({ items: [item({ pics: [] })] })
    expect(screen.getByText('无图')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '查看大图' })).toBeNull()
  })

  it('无上架日期时不显示日期', () => {
    setup({ items: [item({ created_time: null })] })
    expect(screen.queryByTitle('商品上架时间')).toBeNull()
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

  it('点比价按钮触发 onCompare', () => {
    const props = setup({ items: [item()] })
    fireEvent.click(screen.getByText('比价'))
    expect(props.onCompare).toHaveBeenCalledWith(expect.objectContaining({ code: '1259736886' }))
  })

  it('勾选后显示已选数，批量搬运传出选中件', () => {
    const props = setup()
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    expect(screen.getByText('已选 1 件')).toBeInTheDocument()
    fireEvent.click(screen.getByText('批量搬运'))
    expect(props.onBatchTransfer).toHaveBeenCalledWith([expect.objectContaining({ code: '1259736886' })])
  })

  it('selectionResetKey 变化后清空全部勾选', () => {
    const props = setupProps()
    const { rerender } = render(<SourceProductGrid {...props} />)
    fireEvent.click(screen.getAllByRole('checkbox')[0])
    fireEvent.click(screen.getAllByRole('checkbox')[1])
    expect(screen.getByText('已选 2 件')).toBeInTheDocument()
    rerender(<SourceProductGrid {...props} selectionResetKey={1} />)
    expect(screen.queryByText(/已选/)).toBeNull()
    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked()
  })

  it('顶/底都有分页按钮；第 2 页可回上一页、下一页禁用', () => {
    const props = setup({ page: 2, hasMore: false })
    const prevButtons = screen.getAllByRole('button', { name: '上一页' })
    const nextButtons = screen.getAllByRole('button', { name: '下一页' })
    expect(prevButtons).toHaveLength(2)
    expect(nextButtons).toHaveLength(2)
    expect(prevButtons.every((b) => b.hasAttribute('disabled') === false)).toBe(true)
    expect(nextButtons.every((b) => b.hasAttribute('disabled'))).toBe(true)
    fireEvent.click(prevButtons[0])
    fireEvent.click(prevButtons[1])
    expect(props.onPrev).toHaveBeenCalledTimes(2)
  })

  it('第一页时回到首页、上一页禁用，下一页启用', () => {
    setup({ page: 1 })
    const firstButtons = screen.getAllByRole('button', { name: '回到首页' })
    expect(firstButtons).toHaveLength(2)
    expect(firstButtons.every((b) => b.hasAttribute('disabled'))).toBe(true)
    const prevButtons = screen.getAllByRole('button', { name: '上一页' })
    expect(prevButtons.every((b) => b.hasAttribute('disabled'))).toBe(true)
    const nextButtons = screen.getAllByRole('button', { name: '下一页' })
    expect(nextButtons.every((b) => b.hasAttribute('disabled') === false)).toBe(true)
  })

  it('第 2 页点回到首页触发 onFirst（顶/底均可）', () => {
    const props = setup({ page: 2 })
    const firstButtons = screen.getAllByRole('button', { name: '回到首页' })
    expect(firstButtons.every((b) => b.hasAttribute('disabled') === false)).toBe(true)
    fireEvent.click(firstButtons[0])
    fireEvent.click(firstButtons[1])
    expect(props.onFirst).toHaveBeenCalledTimes(2)
  })

  it('关键词回车触发搜索', () => {
    const props = setup({ keyword: '绿色' })
    fireEvent.keyDown(screen.getByPlaceholderText('搜索商品描述...'), { key: 'Enter' })
    expect(props.onSearch).toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('搜索商品描述...'), { target: { value: '红色' } })
    expect(props.onKeywordChange).toHaveBeenCalledWith('红色')
  })

  it('源店标签下拉：展开选项、选择触发 onLabelChange（含清空）', () => {
    // label 是受控值，用带状态的壳模拟父级回填，触发器才会显示已选标签名
    const onChange = vi.fn()
    const Harness = () => {
      const [label, setLabel] = useState('')
      return (
        <SourceProductGrid
          {...setupProps()}
          label={label}
          onLabelChange={(v) => { setLabel(v); onChange(v) }}
        />
      )
    }
    render(<Harness />)
    fireEvent.click(screen.getByText('全部标签'))
    fireEvent.click(screen.getByText('路易威登'))
    expect(onChange).toHaveBeenCalledWith('4190391')

    // 选中后触发器显示标签名，再点开选「全部标签」清空筛选
    fireEvent.click(screen.getByText('路易威登'))
    fireEvent.click(screen.getByText('全部标签'))
    expect(onChange).toHaveBeenLastCalledWith('')
  })

  it('加载中与错误态', () => {
    setup({ items: [], loading: true })
    expect(screen.getByText('加载中...')).toBeInTheDocument()
    cleanup()
    setup({ items: [], error: '上游接口请求失败' })
    expect(screen.getByText('上游接口请求失败')).toBeInTheDocument()
  })

  it('空列表提示且不渲染底部分页', () => {
    setup({ items: [], hasMore: false })
    expect(screen.getByText('该店铺暂无商品')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: '回到首页' })).toHaveLength(1)
  })
})
