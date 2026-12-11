import { useContext } from 'react'
import { MessageContext, type MessageApi } from './message-context'

export function useMessage(): MessageApi {
  return useContext(MessageContext)
}
