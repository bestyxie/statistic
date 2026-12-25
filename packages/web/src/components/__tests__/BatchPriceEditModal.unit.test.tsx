import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({
  api: { updateProductPrice: vi.fn() },
}))

const { api } = await import('../../lib/api')
const BatchPriceEditModal = (await import('../BatchPriceEditModal')).default

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

const targets = [
  { code: '1260856249', label: '商品一', currentPrice: 100 },
  { code: '1260856250', label: '商品二', currentPrice: 200 },
]

describe('BatchPriceEditModal', () => {
  it('绝对价格：依次调用改价接口，全部成功后回调新价并关闭', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 99 })
    const onClose = vi.fn()
    const onUpdated = vi.fn()
    render(<BatchPriceEditModal targets={targets} onClose={onClose} onUpdated={onUpdated} />)

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '99' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 2000 })
    expect(api.updateProductPrice).toHaveBeenNthCalledWith(1, '1260856249', 99)
    expect(api.updateProductPrice).toHaveBeenNthCalledWith(2, '1260856250', 99)
    expect(onUpdated).toHaveBeenCalledWith({ '1260856249': 99, '1260856250': 99 })
  })

  it('相对增减：按各商品当前价计算新价', async () => {
    vi.mocked(api.updateProductPrice).mockResolvedValue({ price: 90 })
    const onClose = vi.fn()
    const onUpdated = vi.fn()
    render(<BatchPriceEditModal targets={targets} onClose={onClose} onUpdated={onUpdated} />)

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '-10' } })
    expect(screen.getByText('将按各商品当前价统一 -10')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled(), { timeout: 2000 })
    expect(api.updateProductPrice).toHaveBeenNthCalledWith(1, '1260856249', 90)
    expect(api.updateProductPrice).toHaveBeenNthCalledWith(2, '1260856250', 190)
    expect(onUpdated).toHaveBeenCalledWith({ '1260856249': 90, '1260856250': 190 })
  })

  it('部分失败：回调成功项并展示失败原因，不自动关闭', async () => {
    vi.mocked(api.updateProductPrice)
      .mockResolvedValueOnce({ price: 99 })
      .mockRejectedValueOnce(new Error('服务器繁忙'))
    const onClose = vi.fn()
    const onUpdated = vi.fn()
    render(<BatchPriceEditModal targets={targets} onClose={onClose} onUpdated={onUpdated} />)

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '99' } })
    fireEvent.click(screen.getByRole('button', { name: '确 定' }))

    await waitFor(() => expect(screen.getByText('商品二：服务器繁忙')).toBeInTheDocument(), { timeout: 2000 })
    expect(onClose).not.toHaveBeenCalled()
    expect(onUpdated).toHaveBeenCalledWith({ '1260856249': 99 })
    expect(screen.getByText(/成功/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '关 闭' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('价格为空、非正数或减后不大于 0 时确定按钮禁用，取消直接关闭', () => {
    const onClose = vi.fn()
    render(<BatchPriceEditModal targets={targets} onClose={onClose} onUpdated={() => {}} />)
    const confirm = screen.getByRole('button', { name: '确 定' })
    expect(confirm).toBeDisabled()

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '0' } })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '-500' } })
    expect(confirm).toBeDisabled()
    expect(screen.getByText('部分商品调整后价格不大于 0')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '+10' } })
    expect(confirm).not.toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: '取 消' }))
    expect(onClose).toHaveBeenCalled()
    expect(api.updateProductPrice).not.toHaveBeenCalled()
  })

  it('相对增减时存在无当前价格的商品，确定按钮禁用并提示', () => {
    const noPriceTargets = [
      { code: '1260856249', label: '商品一', currentPrice: 100 },
      { code: '1260856250', label: '商品二', currentPrice: null },
    ]
    render(<BatchPriceEditModal targets={noPriceTargets} onClose={() => {}} onUpdated={() => {}} />)

    fireEvent.change(screen.getByLabelText('新价格'), { target: { value: '+10' } })
    expect(screen.getByText('部分商品没有当前价格，无法按增减改价')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '确 定' })).toBeDisabled()
  })
})
