import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ImageViewer from '../ImageViewer'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const images = ['http://img/0.jpg', 'http://img/1.jpg', 'http://img/2.jpg']

// 查看器的大图是装饰性图片（alt=""），无障碍角色为 presentation
function currentSrc(): string {
  return screen.getByRole('presentation').getAttribute('src') ?? ''
}

describe('ImageViewer', () => {
  it('默认显示第一张，计数为 1 / N', () => {
    render(<ImageViewer images={images} onClose={() => {}} />)
    expect(currentSrc()).toBe('http://img/0.jpg')
    expect(screen.getByText('1 / 3')).toBeInTheDocument()
  })

  it('点击下一张切到下一张，最后一张回到第一张', () => {
    render(<ImageViewer images={images} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '下一张' }))
    expect(currentSrc()).toBe('http://img/1.jpg')
    expect(screen.getByText('2 / 3')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '下一张' }))
    fireEvent.click(screen.getByRole('button', { name: '下一张' }))
    expect(currentSrc()).toBe('http://img/0.jpg')
  })

  it('点击上一张从第一张绕到最后一张', () => {
    render(<ImageViewer images={images} onClose={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: '上一张' }))
    expect(currentSrc()).toBe('http://img/2.jpg')
  })

  it('方向键切换图片', () => {
    render(<ImageViewer images={images} onClose={() => {}} />)
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(currentSrc()).toBe('http://img/1.jpg')
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(currentSrc()).toBe('http://img/0.jpg')
  })

  it('Esc、关闭按钮、点击背景都会关闭', () => {
    const onClose = vi.fn()
    const { unmount } = render(<ImageViewer images={images} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    fireEvent.click(screen.getByText('1 / 3').closest('.fixed') ?? document.body)
    expect(onClose).toHaveBeenCalledTimes(3)
    unmount()
  })

  it('点击图片本身不关闭', () => {
    const onClose = vi.fn()
    render(<ImageViewer images={images} onClose={onClose} />)
    fireEvent.click(screen.getByRole('presentation'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('关闭后不再响应方向键', () => {
    const onClose = vi.fn()
    const { unmount } = render(<ImageViewer images={images} onClose={onClose} />)
    unmount()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()
  })

  it('只有一张图时不显示切换按钮', () => {
    render(<ImageViewer images={['http://img/only.jpg']} onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: '上一张' })).toBeNull()
    expect(screen.queryByRole('button', { name: '下一张' })).toBeNull()
  })

  it('显示说明与价格，价格缺省时不显示价格行', () => {
    const { rerender } = render(<ImageViewer images={images} caption="源头工厂直销" price={888} onClose={() => {}} />)
    expect(screen.getByText('源头工厂直销')).toBeInTheDocument()
    expect(screen.getByText('¥888')).toBeInTheDocument()
    rerender(<ImageViewer images={images} caption="源头工厂直销" price={null} onClose={() => {}} />)
    expect(screen.queryByText('¥888')).toBeNull()
  })

  it('没有图片时不渲染', () => {
    const { container } = render(<ImageViewer images={[]} onClose={() => {}} />)
    expect(container).toBeEmptyDOMElement()
  })
})
