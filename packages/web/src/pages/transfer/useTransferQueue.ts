import { useCallback, useRef, useState } from 'react'
import { api } from '../../lib/api'

export type QueueStatus = 'waiting' | 'running' | 'success' | 'failed' | 'duplicate'

export interface QueueItem {
  code: string
  description: string
  price: number
  status: QueueStatus
  error: string
  newCode: string
}

export interface QueueInput {
  code: string
  description: string
  price: number
  sourceUid: string
  labels: string[]
  /** 发货时效（term）与售后服务（serviceId），弹窗里选定的计划值 */
  term: number
  serviceId: string
}

/** request() 抛错时挂的 status 字段（见 lib/api.ts） */
function httpStatusOf(e: unknown): number | undefined {
  if (typeof e === 'object' && e !== null && 'status' in e) {
    const status = (e as { status?: unknown }).status
    if (typeof status === 'number') return status
  }
  return undefined
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : '搬运失败'
}

/**
 * 前端驱动的搬运队列：逐件串行调 POST /transfer（天然限速），
 * 409 → duplicate（可强制重搬），其它错误 → failed（可重试）。
 */
export function useTransferQueue(onFinish?: () => void) {
  const [items, setItems] = useState<QueueItem[]>([])
  /** 待执行 code 的先进先出队列（ref 而非 state，避免 drain 闭包读到旧值） */
  const pendingRef = useRef<string[]>([])
  const inputsRef = useRef(new Map<string, QueueInput>())
  /** 本次重跑需要 force 的 code（消费即删） */
  const forceRef = useRef(new Set<string>())
  const runningRef = useRef(false)

  const patch = useCallback((code: string, patchObj: Partial<QueueItem>) => {
    setItems((prev) => prev.map((i) => (i.code === code ? { ...i, ...patchObj } : i)))
  }, [])

  const runOne = useCallback(async (input: QueueInput, force: boolean) => {
    patch(input.code, { status: 'running', error: '', newCode: '' })
    try {
      const result = await api.transferProduct({
        source_uid: input.sourceUid,
        source_code: input.code,
        price: input.price,
        labels: input.labels,
        description: input.description,
        term: input.term,
        service_id: input.serviceId,
        ...(force ? { force: true } : {}),
      })
      patch(input.code, { status: 'success', newCode: result.product.code })
    } catch (e) {
      if (httpStatusOf(e) === 409) {
        patch(input.code, { status: 'duplicate', error: messageOf(e) })
      } else {
        patch(input.code, { status: 'failed', error: messageOf(e) })
      }
    }
  }, [patch])

  const drain = useCallback(async () => {
    if (runningRef.current) return
    runningRef.current = true
    try {
      while (pendingRef.current.length > 0) {
        const code = pendingRef.current.shift()
        if (code === undefined) break
        const input = inputsRef.current.get(code)
        if (!input) continue
        const force = forceRef.current.has(code)
        forceRef.current.delete(code)
        await runOne(input, force)
      }
    } finally {
      runningRef.current = false
      onFinish?.()
    }
  }, [runOne, onFinish])

  const enqueue = useCallback((inputs: QueueInput[]) => {
    setItems((prev) => [
      ...prev,
      ...inputs.map<QueueItem>((i) => ({ code: i.code, description: i.description, price: i.price, status: 'waiting', error: '', newCode: '' })),
    ])
    for (const i of inputs) {
      inputsRef.current.set(i.code, i)
      pendingRef.current.push(i.code)
    }
    void drain()
  }, [drain])

  const retry = useCallback((code: string, force: boolean) => {
    if (!inputsRef.current.has(code)) return
    if (force) forceRef.current.add(code)
    pendingRef.current.push(code)
    patch(code, { status: 'waiting', error: '', newCode: '' })
    void drain()
  }, [patch, drain])

  const clear = useCallback(() => {
    setItems([])
    inputsRef.current.clear()
    pendingRef.current = []
  }, [])

  return { items, enqueue, retry, clear }
}
