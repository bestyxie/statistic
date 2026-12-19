import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TransferLabel, TransferSourceProduct } from '@statistic/shared'
import TransferDialog from '../TransferDialog'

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
    created_time: null,
    source_uid: 'uid-a',
    transferred: false,
    ...overrides,
  }
}

const labels: TransferLabel[] = [
  { label_id: '3395367', label_name: '宝格丽', sort: 22 },
  { label_id: '1122', label_name: '古驰', sort: 23 },
]

function setup(items: TransferSourceProduct[], overrides: Partial<Parameters<typeof TransferDialog>[0]> = {}) {
  const props = {
    items,
    labels,
    onClose: vi.fn(),
    onSubmit: vi.fn(),
    ...overrides,
  }
  render(<TransferDialog {...props} />)
  return props
}

describe('TransferDialog 单件', () => {
  it('价格预填源价，描述预填源描述', () => {
    setup([item()])
    expect(screen.getByDisplayValue('888')).toBeInTheDocument()
    expect(screen.getByDisplayValue('源头工厂直销 头层牛皮')).toBeInTheDocument()
  })

  it('改价改描述勾标签后提交，传出最终参数', () => {
    const props = setup([item()])
    fireEvent.change(screen.getByDisplayValue('888'), { target: { value: '878' } })
    fireEvent.change(screen.getByDisplayValue('源头工厂直销 头层牛皮'), { target: { value: '改价后描述' } })
    fireEvent.click(screen.getByLabelText('宝格丽'))
    fireEvent.click(screen.getByText('确认搬运'))
    expect(props.onSubmit).toHaveBeenCalledWith({
      items: [{ code: '1259736886', price: 878, description: '改价后描述' }],
      labels: ['3395367'],
      term: 1,
      serviceId: '1',
    })
  })

  it('发货时效/售后服务默认 24小时内发货 + 7天可退换，改选后随提交传出', () => {
    const props = setup([item()])
    expect(screen.getByLabelText('发货时效')).toHaveValue('1')
    expect(screen.getByLabelText('售后服务')).toHaveValue('1')
    fireEvent.change(screen.getByLabelText('发货时效'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('售后服务'), { target: { value: '5' } })
    fireEvent.click(screen.getByText('确认搬运'))
    expect(props.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ term: 5, serviceId: '5' }))
  })

  it('价格非法时确认禁用', () => {
    setup([item()])
    fireEvent.change(screen.getByDisplayValue('888'), { target: { value: '0' } })
    expect(screen.getByText('确认搬运')).toBeDisabled()
  })

  it('取消关闭', () => {
    const props = setup([item()])
    fireEvent.click(screen.getByText('取 消'))
    expect(props.onClose).toHaveBeenCalled()
  })
})

describe('TransferDialog 批量', () => {
  const batch = [item(), item({ code: '222', description: '第二件', price: 66 })]

  it('默认原价策略，清单显示每件原价；描述原样搬运', () => {
    setup(batch)
    expect(screen.getByText('按源描述原样搬运')).toBeInTheDocument()
    expect(screen.getByText('¥888')).toBeInTheDocument()
    expect(screen.getByText('¥66')).toBeInTheDocument()
  })

  it('选减价策略后清单与提交价都按 原价−N 计算', () => {
    const props = setup(batch)
    fireEvent.click(screen.getByLabelText('统一减价'))
    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '20' } })
    expect(screen.getByText('¥868')).toBeInTheDocument()
    expect(screen.getByText('¥46')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('古驰'))
    fireEvent.click(screen.getByText('确认搬运'))
    expect(props.onSubmit).toHaveBeenCalledWith({
      items: [
        { code: '1259736886', price: 868, description: batch[0].description },
        { code: '222', price: 46, description: batch[1].description },
      ],
      labels: ['1122'],
      term: 1,
      serviceId: '1',
    })
  })

  it('减价后出现非正价的件时确认禁用', () => {
    setup([item(), item({ code: '222', description: '便宜件', price: 15 })])
    fireEvent.click(screen.getByLabelText('统一减价'))
    fireEvent.change(screen.getByDisplayValue('10'), { target: { value: '20' } })
    expect(screen.getByText('确认搬运')).toBeDisabled()
  })
})
