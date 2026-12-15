import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TransferQueue, { type QueueItem } from '../TransferQueue'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function qItem(overrides: Partial<QueueItem> = {}): QueueItem {
  return {
    code: '1259736886',
    description: '源头工厂直销',
    price: 878,
    status: 'waiting',
    error: '',
    newCode: '',
    ...overrides,
  }
}

function setup(items: QueueItem[], overrides: Partial<Parameters<typeof TransferQueue>[0]> = {}) {
  const props = {
    items,
    onRetry: vi.fn(),
    onClear: vi.fn(),
    ...overrides,
  }
  render(<TransferQueue {...props} />)
  return props
}

describe('TransferQueue', () => {
  it('各状态文案：排队/进行中/成功带新编码', () => {
    setup([
      qItem(),
      qItem({ code: '2', status: 'running' }),
      qItem({ code: '3', status: 'success', newCode: '1265240058' }),
    ])
    expect(screen.getByText('排队中')).toBeInTheDocument()
    expect(screen.getByText('搬运中...')).toBeInTheDocument()
    expect(screen.getByText(/成功/)).toBeInTheDocument()
    expect(screen.getByText('1265240058')).toBeInTheDocument()
  })

  it('失败行展示原因并支持重试', () => {
    const props = setup([qItem({ status: 'failed', error: '没有登录或登陆超时，请重新登录！' })])
    expect(screen.getByText(/没有登录或登陆超时/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('重试'))
    expect(props.onRetry).toHaveBeenCalledWith('1259736886', false)
  })

  it('重复行展示历史并支持强制重搬', () => {
    const props = setup([qItem({ status: 'duplicate', error: '该商品已搬运过' })])
    fireEvent.click(screen.getByText('仍然搬运'))
    expect(props.onRetry).toHaveBeenCalledWith('1259736886', true)
  })

  it('进行中不可清空，全部终态后可清空', () => {
    setup([qItem(), qItem({ status: 'running' })])
    expect(screen.queryByText('清空记录')).toBeNull()

    const done = setup([qItem({ status: 'success', newCode: '1265' }), qItem({ status: 'failed', error: 'x' })])
    fireEvent.click(screen.getByText('清空记录'))
    expect(done.onClear).toHaveBeenCalled()
  })

  it('头部统计 成功/总数', () => {
    setup([qItem({ status: 'success', newCode: '1' }), qItem({ status: 'failed', error: 'x' }), qItem()])
    expect(screen.getByText('1 / 3')).toBeInTheDocument()
  })
})
