import { createContext } from 'react'

export type MessageType = 'success' | 'error' | 'info'

export interface MessageApi {
  success: (text: string) => void
  error: (text: string) => void
  info: (text: string) => void
}

const noop = () => {}
export const MessageContext = createContext<MessageApi>({ success: noop, error: noop, info: noop })
