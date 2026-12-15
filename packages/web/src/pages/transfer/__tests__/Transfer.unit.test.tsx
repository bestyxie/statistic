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
    source_uid: 'uid-a',
    transferred: false,
    ...overrides,
  }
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
      shop: { uid: 'uid-a', name: '欧美皮具', icon_url: '' },
      items: [srcItem()],
      has_more: false,
    })
    vi.mocked(api.transferProduct).mockResolvedValue(okResult())
  })

  it('挂载即拉店铺与标签；点店铺卡浏览商品', async () => {
    render(<Transfer />)
    await waitFor(() => expect(api.getTransferShops).toHaveBeenCalled())
    await waitFor(() => expect(api.getTransferLabels).toHaveBeenCalled())

    fireEvent.click(screen.getByText('欧美皮具'))
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenCalledWith('uid-a', 1, ''))
    expect(await screen.findByText('源头工厂直销')).toBeInTheDocument()
  })

  it('单件搬运全链路：弹窗确认 → 队列执行 → 成功后刷新列表', async () => {
    render(<Transfer />)
    fireEvent.click(await screen.findByText('欧美皮具'))
    await screen.findByText('源头工厂直销')

    fireEvent.click(screen.getByText('搬运'))
    expect(screen.getByDisplayValue('888')).toBeInTheDocument()
    fireEvent.click(screen.getByText('宝格丽'))
    fireEvent.click(screen.getByText('确认搬运'))

    await waitFor(() => expect(api.transferProduct).toHaveBeenCalledWith({
      source_uid: 'uid-a', source_code: '1259736886', price: 888, labels: ['3395367'], description: '源头工厂直销',
    }))
    // 队列展示成功 + 新编码
    expect(await screen.findByText('1265240058')).toBeInTheDocument()
    // 成功后重拉列表刷新「已搬运」角标
    await waitFor(() => expect(api.getTransferSourceList).toHaveBeenCalledTimes(2))
  })

  it('移除店铺调删除接口并刷新', async () => {
    vi.mocked(api.deleteTransferShop).mockResolvedValue({ message: '已删除' })
    vi.mocked(api.getTransferShops)
      .mockResolvedValueOnce({ shops: [SHOP] })
      .mockResolvedValue({ shops: [] })
    render(<Transfer />)

    fireEvent.click(await screen.findByTitle('移除'))
    await waitFor(() => expect(api.deleteTransferShop).toHaveBeenCalledWith('uid-a'))
    await waitFor(() => expect(screen.queryByText('欧美皮具')).toBeNull())
  })
})
