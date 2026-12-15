import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SourceShop } from '@statistic/shared'
import ShopPicker from '../ShopPicker'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const shops: SourceShop[] = [
  { uid: 'uid-a', name: '欧美皮具', icon_url: '', last_used_at: '2026-12-15 00:00:00', transfer_count: 3 },
  { uid: 'uid-b', name: '奢品工厂', icon_url: '', last_used_at: '2026-12-14 00:00:00', transfer_count: 0 },
]

const UID = '44c0ac3d612e4220b2507d91bd8c863d'

function setup(overrides: Partial<Parameters<typeof ShopPicker>[0]> = {}) {
  const props = {
    shops,
    currentUid: '',
    onSelect: vi.fn(),
    onRemove: vi.fn(),
    onBrowse: vi.fn(),
    ...overrides,
  }
  render(<ShopPicker {...props} />)
  return props
}

describe('ShopPicker', () => {
  it('渲染历史店铺卡片，点击选择，显示累计搬运数', () => {
    const props = setup()
    fireEvent.click(screen.getByText('欧美皮具'))
    expect(props.onSelect).toHaveBeenCalledWith('uid-a')
    expect(screen.getByText('3 件')).toBeInTheDocument()
  })

  it('当前店铺高亮', () => {
    setup({ currentUid: 'uid-a' })
    const chip = screen.getByText('欧美皮具').closest('button')
    expect(chip?.className).toContain('border-blue-500')
  })

  it('点 ✕ 移除店铺', () => {
    const props = setup()
    fireEvent.click(screen.getAllByTitle('移除')[1])
    expect(props.onRemove).toHaveBeenCalledWith('uid-b')
  })

  it('输入裸 uid 点浏览 → onBrowse(uid)', () => {
    const props = setup()
    fireEvent.change(screen.getByPlaceholderText('粘贴店铺链接或输入店铺 uid'), { target: { value: UID } })
    fireEvent.click(screen.getByText('浏览'))
    expect(props.onBrowse).toHaveBeenCalledWith(UID)
  })

  it('粘贴完整店铺链接自动提取 uid', () => {
    const props = setup()
    fireEvent.change(screen.getByPlaceholderText('粘贴店铺链接或输入店铺 uid'), {
      target: { value: `https://gxhy1688.com/shopindex?userCode=${UID}` },
    })
    fireEvent.click(screen.getByText('浏览'))
    expect(props.onBrowse).toHaveBeenCalledWith(UID)
  })

  it('回车等同浏览', () => {
    const props = setup()
    fireEvent.change(screen.getByPlaceholderText('粘贴店铺链接或输入店铺 uid'), { target: { value: UID } })
    fireEvent.keyDown(screen.getByPlaceholderText('粘贴店铺链接或输入店铺 uid'), { key: 'Enter' })
    expect(props.onBrowse).toHaveBeenCalledWith(UID)
  })

  it('无效输入点浏览不触发并提示', () => {
    const props = setup()
    fireEvent.change(screen.getByPlaceholderText('粘贴店铺链接或输入店铺 uid'), { target: { value: '瞎写的' } })
    fireEvent.click(screen.getByText('浏览'))
    expect(props.onBrowse).not.toHaveBeenCalled()
    expect(screen.getByText('无法识别店铺，请粘贴完整链接或 32 位 uid')).toBeInTheDocument()
  })

  it('浏览中按钮禁用', () => {
    setup({ busy: true })
    expect(screen.getByText('浏览')).toBeDisabled()
  })
})
