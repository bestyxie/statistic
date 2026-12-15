import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TransferResult } from '@statistic/shared'

vi.mock('../../../lib/api', () => ({
  api: { transferProduct: vi.fn() },
}))

const { api } = await import('../../../lib/api')
const { useTransferQueue } = await import('../useTransferQueue')
import type { QueueInput } from '../useTransferQueue'

afterEach(() => {
  vi.clearAllMocks()
})

function input(overrides: Partial<QueueInput> = {}): QueueInput {
  return {
    code: '1259736886',
    description: '源头工厂直销',
    price: 878,
    sourceUid: 'uid-a',
    labels: ['3395367'],
    term: 1,
    serviceId: '1',
    ...overrides,
  }
}

function okResult(code = '1265240058'): TransferResult {
  return {
    record: {
      id: 1, source_code: '1259736886', source_uid: 'uid-a', new_pid: 'pid-1', new_code: code,
      price: 878, labels: [], status: 'success', error: null, created_at: '', updated_at: '',
    },
    product: { pid: 'pid-1', code },
  }
}

const status409 = Object.assign(new Error('该商品已搬运过'), { status: 409 })

describe('useTransferQueue', () => {
  it('顺序执行：上一件完成前不发起下一件', async () => {
    let release!: (v: TransferResult) => void
    vi.mocked(api.transferProduct)
      .mockReturnValueOnce(new Promise<TransferResult>((r) => { release = r }))
      .mockResolvedValueOnce(okResult('2'))
    const { result } = renderHook(() => useTransferQueue())

    act(() => result.current.enqueue([input(), input({ code: '222' })]))
    expect(result.current.items.map((i) => i.status)).toEqual(['running', 'waiting'])
    expect(api.transferProduct).toHaveBeenCalledTimes(1)

    await act(async () => release(okResult()))
    await waitFor(() => expect(api.transferProduct).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.items.every((i) => i.status === 'success')).toBe(true))
    expect(result.current.items[0].newCode).toBe('1265240058')
    expect(result.current.items[1].newCode).toBe('2')
  })

  it('请求参数带 source_uid/code/price/labels/description/term/service_id', async () => {
    vi.mocked(api.transferProduct).mockResolvedValue(okResult())
    const { result } = renderHook(() => useTransferQueue())

    act(() => result.current.enqueue([input({ description: '改价描述' })]))
    await waitFor(() => expect(result.current.items[0].status).toBe('success'))
    expect(api.transferProduct).toHaveBeenCalledWith({
      source_uid: 'uid-a', source_code: '1259736886', price: 878, labels: ['3395367'], description: '改价描述',
      term: 1, service_id: '1', force: undefined,
    })
  })

  it('普通失败标 failed 带原因，409 标 duplicate，队列继续', async () => {
    vi.mocked(api.transferProduct)
      .mockRejectedValueOnce(new Error('第 0 张图片下载失败'))
      .mockRejectedValueOnce(status409)
      .mockResolvedValueOnce(okResult())
    const { result } = renderHook(() => useTransferQueue())

    act(() => result.current.enqueue([input(), input({ code: '222' }), input({ code: '333' })]))
    await waitFor(() => expect(result.current.items.map((i) => i.status)).toEqual(['failed', 'duplicate', 'success']))
    expect(result.current.items[0].error).toBe('第 0 张图片下载失败')
    expect(result.current.items[1].error).toBe('该商品已搬运过')
  })

  it('全部结束后回调 onFinish（成功后刷新列表角标）', async () => {
    const onFinish = vi.fn()
    vi.mocked(api.transferProduct).mockResolvedValue(okResult())
    const { result } = renderHook(() => useTransferQueue(onFinish))

    act(() => result.current.enqueue([input()]))
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1))
  })

  it('失败件重试走全新流程，强制重搬带 force', async () => {
    vi.mocked(api.transferProduct)
      .mockRejectedValueOnce(new Error('网络断了'))
      .mockResolvedValueOnce(okResult())
    const { result } = renderHook(() => useTransferQueue())

    act(() => result.current.enqueue([input()]))
    await waitFor(() => expect(result.current.items[0].status).toBe('failed'))

    act(() => result.current.retry('1259736886', true))
    await waitFor(() => expect(result.current.items[0].status).toBe('success'))
    expect(api.transferProduct).toHaveBeenLastCalledWith(expect.objectContaining({ force: true }))
  })

  it('clear 清空队列', async () => {
    vi.mocked(api.transferProduct).mockResolvedValue(okResult())
    const { result } = renderHook(() => useTransferQueue())

    act(() => result.current.enqueue([input()]))
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    act(() => result.current.clear())
    expect(result.current.items).toHaveLength(0)
  })
})
