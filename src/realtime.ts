import type { RealtimeMessage } from './types'

export const createRealtimeClient = (onMessage: (message: RealtimeMessage) => void, authToken?: string) => {
  let socket: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let connectTimer: ReturnType<typeof setTimeout> | undefined
  let stopped = false
  const pending: RealtimeMessage[] = []
  const subscriptions = new Map<string, RealtimeMessage>()

  const connect = () => {
    if (stopped) return
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    socket = new WebSocket(`${protocol}//${window.location.host}/ws`)
    socket.onopen = () => {
      onMessage({ type: 'state' })
      while (pending.length) socket?.send(JSON.stringify(pending.shift()))
      subscriptions.forEach((message) => socket?.send(JSON.stringify(message)))
    }
    socket.onmessage = (event) => {
      try { onMessage(JSON.parse(event.data) as RealtimeMessage) } catch { /* ignore malformed frames */ }
    }
    socket.onclose = () => { if (!stopped) retry = setTimeout(connect, 1200) }
    socket.onerror = () => socket?.close()
  }
  connectTimer = setTimeout(() => {
    connectTimer = undefined
    connect()
  }, 0)

  return {
    send(message: RealtimeMessage) {
      if (message.type === 'subscribe' && (message.overlayId || message.overlaySlug)) {
        subscriptions.set(message.overlayId ?? message.overlaySlug!, message)
        if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
        return
      }
      const currentToken = authToken ?? (typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem('frameforge-control-token'))
      const authenticated = (message.type === 'publish' || message.type === 'delete') && currentToken ? { ...message, authToken: currentToken } : message
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(authenticated))
      else pending.push(authenticated)
    },
    close() {
      stopped = true
      if (retry) clearTimeout(retry)
      if (connectTimer) clearTimeout(connectTimer)
      socket?.close()
    },
  }
}