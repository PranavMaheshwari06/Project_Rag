// Server-sent events over a fetch body. EventSource cannot POST, so /chat/stream is read with fetch and parsed here
// (the WHATWG event-stream format: frames end with a blank line; CR, LF or CRLF line ends; ':' lines are comments).

export interface SseFrame {
  event: string
  data: string
}

export class SseError extends Error {}

const MAX_FRAME_CHARS = 1_000_000 // the server is untrusted: a frame that never ends must not fill memory

export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseFrame> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let pendingCR = false // a CR at a chunk's end may be half of a CRLF split between chunks
  try {
    for (;;) {
      const { value, done } = await reader.read()
      let text: string = (pendingCR ? '\r' : '') + (done ? decoder.decode() : decoder.decode(value, { stream: true }))
      pendingCR = !done && text.endsWith('\r')
      if (pendingCR) text = text.slice(0, -1)
      let from = Math.max(0, buffer.length - 1) // only new text can end a frame: never rescan the whole buffer
      buffer += text.replace(/\r\n?/g, '\n')
      let end: number
      while ((end = buffer.indexOf('\n\n', from)) >= 0) {
        const frame = parseFrame(buffer.slice(0, end))
        buffer = buffer.slice(end + 2)
        from = 0
        if (frame) yield frame
      }
      if (buffer.length > MAX_FRAME_CHARS) throw new SseError('event stream frame too large')
      if (done) return // an unfinished last frame is dropped, as the format says
    }
  } finally {
    reader.cancel().catch(() => {}) // the consumer may stop early; release the connection
  }
}

function parseFrame(block: string): SseFrame | null {
  let event = 'message'
  const data: string[] = []
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '')
    if (field === 'event') event = value || 'message'
    else if (field === 'data') data.push(value)
  }
  return data.length ? { event, data: data.join('\n') } : null
}
