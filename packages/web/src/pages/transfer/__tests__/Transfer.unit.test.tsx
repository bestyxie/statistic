import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SourceShop, TransferResult, TransferSourceProduct } from '@statistic/shared'

vi.mock('../../../lib/api', () => ({
  api: {
    getTransferShops: vi.fn(),
    deleteTransferShop: vi.fn(),
    getTransferSourceList: vi.fn(),
    getTransferLabels: vi.fn(),
    transferProduct: vi.fn(),
    priceCompareByImage: vi.fn(),
  },
}))

const { api } = await import('../../../lib/api')
const Transfer = (await import('../Transfer')).default

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const SHOP: SourceShop = { uid: 'uid-a', name: '欧美皮具', icon_url: '', last_used_at: '', transfer_count: 1 }

function srcItem(overrides: Partial<TransferSourceProduct> = {}): TransferSourceProduct {
  return {
    code: '1259736886',
    description: '源头工厂直销',
    price: 888,
    picture_count: 2,
    media_type: 0,
    is_video: false,
    pics: ['http://img/0.jpg'],
    created_time: null,
    source_uid: 'uid-a',
    transferred: false,
    ...overrides,
  }
}

async function pickShop(name = '欧美皮具（1 件）') {
  fireEvent.click(await screen.findByRole('button', { name: /选择历史店铺/ }))
  fireEvent.click(await screen.findByRole('button', { name }))
}

function okResult(): TransferResult {
  return {
    record: {
      id: 1, source_code: '1259736886', source_uid: 'uid-a', new_pid: 'pid', new_code: '1265240058',
      price: 888, labels: [], status: 'success', error: null, created_at: '', updated_at: '',
    },
    product: { pid: 'pid', code: '1265240058' },
  }
}

describe('Transfer 页面', () => {
  beforeEach(() => {
    vi.mocked(api.getTransferShops).mockResolvedValue({ shops: [SHOP] })
    vi.mocked(api.getTransferLabels).mockResolvedValue({ labels: [{ label_id: '3395367', label_name: '宝格丽', sort: 22 }] })
    vi.mocked(api.getTransferSourceList).mockResolvedValue({
      shop: { uid: 'uid-a', name: '欧美皮具', icon_url: '', labels: [{ label_id: '4190557', label_name: '古奇', label_url: '', sort: 0 }] },
      items: [srcItem()],
      has_more: false,
    })
    vi.mocked(api.transferProduct).mockResolvedValue(okResult())
  })

  it('挂载即拉店铺与标签；下拉选择店铺浏览商品', async () => {
    render(<Transfer />)
    await waitFor(() => expect(api.getTransferShops).toHaveBeenCalled())
    await waitFor(() => expect(api.getTransferLabels).toHaveBeenCalled())

    await pickShop()
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenCalledWith('uid-a', 1, '', ''))
    expect(await screen.findByText('源头工厂直销')).toBeInTheDocument()
  })

  it('单件搬运全链路：弹窗确认 → 队列执行 → 成功后刷新列表', async () => {
    render(<Transfer />)
    await pickShop()
    await screen.findByText('源头工厂直销')

    fireEvent.click(screen.getByText('搬运'))
    expect(screen.getByDisplayValue('888')).toBeInTheDocument()
    fireEvent.click(screen.getByText('宝格丽'))
    fireEvent.click(screen.getByText('确认搬运'))

    await waitFor(() => expect(api.transferProduct).toHaveBeenCalledWith({
      source_uid: 'uid-a', source_code: '1259736886', price: 888, labels: ['3395367'], description: '源头工厂直销',
      term: 1, service_id: '1',
    }))
    // 队列展示成功 + 新编码
    expect(await screen.findByText('1265240058')).toBeInTheDocument()
    // 成功后重拉列表刷新「已搬运」角标
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenCalledTimes(2))
  })

  it('点比价打开比价抽屉：按首图直比、源价参与比较', async () => {
    vi.mocked(api.priceCompareByImage).mockResolvedValue({
      myPrice: 888,
      items: [{ id: 'gx-1', merchantUid: '', description: '同款描述', merchant: '档口甲', price: 666, imageUrl: '', createdTime: null }],
    })
    render(<Transfer />)
    await pickShop()
    await screen.findByText('源头工厂直销')

    fireEvent.click(screen.getByText('比价'))
    await waitFor(() => expect(api.priceCompareByImage).toHaveBeenCalledWith('http://img/0.jpg', 888))
    expect(await screen.findByText('档口甲')).toBeInTheDocument()
  })

  it('切源店标签触发按 label_id 重拉列表', async () => {
    render(<Transfer />)
    await pickShop()
    await screen.findByText('源头工厂直销')

    fireEvent.click(screen.getByText('全部标签'))
    fireEvent.click(screen.getByText('古奇'))
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenLastCalledWith('uid-a', 1, '', '4190557'))
  })

  it('移除店铺调删除接口并刷新', async () => {
    // 删除前返回有店，删除后的刷新返回空（避免 mock 时序与 browse 的刷新竞争）
    let deleted = false
    vi.mocked(api.deleteTransferShop).mockImplementation(async () => {
      deleted = true
      return { message: '已删除' }
    })
    vi.mocked(api.getTransferShops).mockImplementation(async () => (deleted ? { shops: [] } : { shops: [SHOP] }))
    render(<Transfer />)

    // 先选中店铺（移除按钮作用于当前选中项），再移除
    await pickShop()
    fireEvent.click(screen.getByTitle('移除'))
    await waitFor(() => expect(api.deleteTransferShop).toHaveBeenCalledWith('uid-a'))
    await waitFor(() => expect(screen.queryByRole('button', { name: /选择历史店铺/ })).toBeNull())
  })

  it('批量搬运确认后清空全部选中，取消不清空', async () => {
    const items = [
      srcItem(),
      srcItem({ code: '222', description: '第二件', price: 66, pics: ['http://img/1.jpg'] }),
    ]
    vi.mocked(api.getTransferSourceList).mockResolvedValue({
      shop: { uid: 'uid-a', name: '欧美皮具', icon_url: '', labels: [] },
      items,
      has_more: false,
    })
    render(<Transfer />)
    await pickShop()
    await screen.findByText('源头工厂直销')

    const checkboxes = screen.getAllByRole('checkbox')
    fireEvent.click(checkboxes[0])
    fireEvent.click(checkboxes[1])
    expect(screen.getByText('已选 2 件')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '批量搬运' }))
    expect(screen.getByText('批量搬运 2 件')).toBeInTheDocument()
    fireEvent.click(screen.getByText('取 消'))
    expect(screen.queryByText('批量搬运 2 件')).toBeNull()
    expect(screen.getByText('已选 2 件')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '批量搬运' }))
    fireEvent.click(screen.getByText('确认搬运'))
    await waitFor(() => expect(api.transferProduct).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText(/已选/)).toBeNull())
    for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked()
  })

  it('下一页后点回到首页重拉第 1 页', async () => {
    vi.mocked(api.getTransferSourceList).mockResolvedValue({
      shop: { uid: 'uid-a', name: '欧美皮具', icon_url: '', labels: [] },
      items: [srcItem()],
      has_more: true,
    })
    render(<Transfer />)
    await pickShop()
    await screen.findByText('源头工厂直销')

    fireEvent.click(screen.getAllByRole('button', { name: '下一页' })[0])
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenLastCalledWith('uid-a', 2, '', ''))
    expect(screen.getAllByText('第 2 页')).toHaveLength(2)

    fireEvent.click(screen.getAllByRole('button', { name: '回到首页' })[0])
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenLastCalledWith('uid-a', 1, '', ''))
    expect(screen.getAllByText('第 1 页')).toHaveLength(2)
  })
})
