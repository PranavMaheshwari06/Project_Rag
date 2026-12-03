import { describe, expect, it } from 'vitest'
import { readSse } from './sse'
import { chatEvents } from './client'

// the transcripts the real /chat/stream route wrote (make transcripts); tests/test_chat_transcripts.py keeps them fresh
const transcripts = import.meta.glob('../../fixtures/chat/*.sse', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

function streamOf(text: string, chunkSize = Infinity): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text)
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += Math.min(chunkSize, bytes.length)) c.enqueue(bytes.slice(i, i + chunkSize))
      c.close()
    },
  })
}

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = []
  for await (const x of it) out.push(x)
  return out
}

describe('SSE parser', () => {
  it('has the transcripts to test against', () => {
    expect(Object.keys(transcripts).length).toBeGreaterThanOrEqual(9)
  })

  for (const [file, text] of Object.entries(transcripts)) {
    const name = file.split('/').pop()
    it(`reads ${name} into typed events, ending in answer or error`, async () => {
      const events = await collect(chatEvents(streamOf(text)))
      expect(events.length).toBe(text.split('\n\n').filter((b) => b.trim()).length)
      expect(['answer', 'error']).toContain(events[events.length - 1].type)
    })

    it(`reads ${name} the same when frames are split across chunks`, async () => {
      const whole = await collect(readSse(streamOf(text)))
      for (let size = 1; size <= 7; size++) expect(await collect(readSse(streamOf(text, size)))).toEqual(whole)
    })
  }

  it('handles CRLF line ends split between chunks, comments, multi-line data and the default event name', async () => {
    const text = ': keep-alive\r\nevent: step\r\ndata: a\r\ndata: b\r\n\r\ndata: x\r\n\r\n'
    for (let size = 1; size <= 4; size++) {
      expect(await collect(readSse(streamOf(text, size)))).toEqual([
        { event: 'step', data: 'a\nb' },
        { event: 'message', data: 'x' },
      ])
    }
  })

  it('decodes a multi-byte character split across chunks', async () => {
    expect(await collect(readSse(streamOf('data: Gebühr 85 €\n\n', 1)))).toEqual([{ event: 'message', data: 'Gebühr 85 €' }])
  })

  it('treats an empty event name as "message"', async () => {
    expect(await collect(readSse(streamOf('event:\ndata: a\n\n')))).toEqual([{ event: 'message', data: 'a' }])
  })

  it('drops an unfinished last frame', async () => {
    expect(await collect(readSse(streamOf('data: a\n\ndata: cut off')))).toEqual([{ event: 'message', data: 'a' }])
  })

  it('refuses a frame larger than the cap instead of buffering without end', async () => {
    await expect(collect(readSse(streamOf('data: ' + 'x'.repeat(2_000_000))))).rejects.toThrow(/too large/)
  })
})

describe('chat events', () => {
  it('skips an event name it does not know', async () => {
    const events = await collect(chatEvents(streamOf('event: ping\ndata: {}\n\nevent: error\ndata: {"detail": "x"}\n\n')))
    expect(events).toEqual([{ type: 'error', data: { detail: 'x' } }])
  })

  it('rejects a known event whose payload breaks the contract', async () => {
    await expect(collect(chatEvents(streamOf('event: answer\ndata: {"text": 1}\n\n')))).rejects.toMatchObject({ kind: 'bad_response' })
    await expect(collect(chatEvents(streamOf('event: error\ndata: not json\n\n')))).rejects.toMatchObject({ kind: 'bad_response' })
  })
})
