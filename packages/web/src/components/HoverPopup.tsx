import { useState, useRef, useLayoutEffect, type ReactNode, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import { createPortal } from 'react-dom'

type Side = 'right' | 'overlay' | 'bottom-right' | 'bottom-left'

interface Props {
  children: ReactNode
  popup: ReactNode
  side?: Side
  /** 'element'（默认）锚定触发元素矩形；'mouse' 锚定进入时的鼠标坐标（弹层出现在光标右下角，越界翻转） */
  anchor?: 'element' | 'mouse'
  /** 触发元素外层 span 的样式类，非空时整体替换默认的 'inline-block'。截断长文本时
      传 'block'：默认 inline-block 不受父容器宽度约束（shrink-to-fit 到内容宽），
      truncate 的省略号会失效 */
  wrapClassName?: string
  popupClassName?: string
  interactive?: boolean
}

const GAP = 8
const VIEWPORT_PAD = 8
const CLOSE_DELAY_MS = 120

export default function HoverPopup({
  children,
  popup,
  side = 'right',
  anchor = 'element',
  wrapClassName = '',
  popupClassName = '',
  interactive = false,
}: Props) {
  const [show, setShow] = useState(false)
  const [style, setStyle] = useState<CSSProperties>({ top: 0, left: -9999 })
  const wrapRef = useRef<HTMLSpanElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const closeTimer = useRef<number | null>(null)
  // 鼠标锚点：进入（或点击）那一刻的光标坐标，compute 用它定位
  const cursor = useRef<{ x: number; y: number } | null>(null)

  const cancelClose = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const compute = () => {
    const wrap = wrapRef.current
    if (!wrap) return
    const pw = popupRef.current?.offsetWidth || 0
    const ph = popupRef.current?.offsetHeight || 0
    const vw = window.innerWidth
    const vh = window.innerHeight

    let top: number
    let left: number

    if (anchor === 'mouse' && cursor.current) {
      // 光标右下角；越出视口时向左/上翻转
      top = cursor.current.y + GAP
      left = cursor.current.x + GAP
      if (left + pw > vw - VIEWPORT_PAD) left = cursor.current.x - pw - GAP
      if (top + ph > vh - VIEWPORT_PAD) top = cursor.current.y - ph - GAP
    } else {
      const tr = wrap.getBoundingClientRect()

      switch (side) {
        case 'overlay':
          top = tr.top
          left = tr.left
          break
        case 'bottom-right':
          top = tr.bottom + GAP
          left = tr.right - pw
          break
        case 'bottom-left':
          top = tr.bottom + GAP
          left = tr.left
          break
        case 'right':
        default:
          top = tr.top
          left = tr.right + GAP
          break
      }

      if (side === 'right' && left + pw > vw - VIEWPORT_PAD) {
        left = tr.left - pw - GAP
      }
      if ((side === 'bottom-right' || side === 'bottom-left') && top + ph > vh - VIEWPORT_PAD) {
        top = tr.top - ph - GAP
      }
    }

    top = Math.max(VIEWPORT_PAD, Math.min(top, vh - ph - VIEWPORT_PAD))
    left = Math.max(VIEWPORT_PAD, Math.min(left, vw - pw - VIEWPORT_PAD))

    setStyle({ top, left })
  }

  useLayoutEffect(() => {
    if (!show) return
    compute()
    const handler = () => compute()
    window.addEventListener('scroll', handler, true)
    window.addEventListener('resize', handler)
    return () => {
      window.removeEventListener('scroll', handler, true)
      window.removeEventListener('resize', handler)
    }
  }, [show])

  useLayoutEffect(() => () => cancelClose(), [])

  const handleEnter = (e: ReactMouseEvent) => {
    cancelClose()
    // 只记触发元素上的坐标；弹层自身的 mouseenter 只负责取消关闭，不更新锚点
    if (anchor === 'mouse') cursor.current = { x: e.clientX, y: e.clientY }
    setShow(true)
  }

  const handlePopupEnter = () => {
    cancelClose()
    setShow(true)
  }

  const handleLeave = () => {
    if (interactive) {
      cancelClose()
      closeTimer.current = window.setTimeout(() => setShow(false), CLOSE_DELAY_MS)
    } else {
      setShow(false)
    }
  }

  return (
    <span
      ref={wrapRef}
      className={wrapClassName || 'inline-block'}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onClick={(e) => {
        e.stopPropagation()
        cancelClose()
        if (anchor === 'mouse') cursor.current = { x: e.clientX, y: e.clientY }
        setShow((s) => !s)
      }}
    >
      {children}
      {show &&
        createPortal(
          // 必须挂到 body：常驻场景是弹窗内悬停看大图，而 Modal 面板因动画
          // fill-mode both 残留 transform（scale(1)/translateX(0)），transform
          // 非 none 的元素是 fixed 后代的包含块，留在面板内时按视口算出的
          // top/left 会被当作面板内坐标，弹层大幅偏移
          <div
            ref={popupRef}
            className={`fixed z-[80] bg-white rounded-lg shadow-xl border border-gray-200 ${popupClassName}`}
            style={style}
            onMouseEnter={handlePopupEnter}
            onMouseLeave={handleLeave}
          >
            {popup}
          </div>,
          document.body,
        )}
    </span>
  )
}
