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
  it('输入框、浏览按钮与历史店铺下拉同一行并排', () => {
    setup()
    const input = screen.getByPlaceholderText('粘贴店铺链接或输入店铺 uid')
    const selectTrigger = screen.getByRole('button', { name: /选择历史店铺/ })
    const browse = screen.getByText('浏览')
    // 同一个 flex 容器的直接子节点 = 一行并排（trigger 的父节点是 SearchableSelect 根节点）
    expect(input.parentElement).toBe(selectTrigger.parentElement?.parentElement)
    expect(input.parentElement).toBe(browse.parentElement)
    expect(input.parentElement?.className).toContain('flex')
    // 历史店铺选择在 uid 输入框之前
    expect(selectTrigger.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('有历史店铺时显示下拉框，选项带店名与累计搬运数', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: /选择历史店铺/ }))
    expect(screen.getByRole('button', { name: '欧美皮具（3 件）' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '奢品工厂（0 件）' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '选择历史店铺' })).toBeInTheDocument()
  })

  it('下拉选择店铺触发 onSelect，占位项不触发', () => {
    const props = setup()
    fireEvent.click(screen.getByRole('button', { name: /选择历史店铺/ }))
    fireEvent.click(screen.getByRole('button', { name: '欧美皮具（3 件）' }))
    expect(props.onSelect).toHaveBeenCalledWith('uid-a')
    fireEvent.click(screen.getByRole('button', { name: /选择历史店铺/ }))
    fireEvent.click(screen.getByRole('button', { name: '选择历史店铺' }))
    expect(props.onSelect).toHaveBeenCalledTimes(1)
  })

  it('当前店铺为下拉选中值', () => {
    setup({ currentUid: 'uid-a' })
    expect(screen.getByTitle('欧美皮具（3 件）')).toBeInTheDocument()
  })

  it('未选中店铺时移除按钮禁用', () => {
    setup()
    expect(screen.getByTitle('移除')).toBeDisabled()
  })

  it('移除按钮移除当前选中店铺', () => {
    const props = setup({ currentUid: 'uid-b' })
    fireEvent.click(screen.getByTitle('移除'))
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
