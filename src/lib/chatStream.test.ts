import { describe, expect, it } from 'vitest'
import { buildChatMessages, emptyChatAcc, reduceChatChunk } from '@/lib/chatStream'
import type { ChatSession } from '@/lib/chatStore'

describe('reduceChatChunk', () => {
  it('accumulates content and reasoning, keeps earlier usage', () => {
    let acc = emptyChatAcc()
    acc = reduceChatChunk(acc, {
      choices: [{ delta: { content: 'Hel', reasoning_content: 'thin' } }],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    })
    acc = reduceChatChunk(acc, { choices: [{ delta: { content: 'lo' } }] })
    expect(acc.content).toBe('Hello')
    expect(acc.reasoning).toBe('thin')
    expect(acc.usage).toEqual({ prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 })
  })

  it('throws the chunk error message', () => {
    expect(() => reduceChatChunk(emptyChatAcc(), { error: { message: 'boom' } })).toThrow('boom')
  })

  it('records finish_reason when present', () => {
    const acc = reduceChatChunk(emptyChatAcc(), { choices: [{ delta: {}, finish_reason: 'stop' }] })
    expect(acc.finishReason).toBe('stop')
  })
})

describe('buildChatMessages', () => {
  it('puts system first, echoes reasoning, and expands image parts', () => {
    const session: ChatSession = {
      id: 's1',
      title: 't',
      createdAt: 0,
      updatedAt: 0,
      systemPrompt: 'Be terse',
      messages: [
        { role: 'user', content: 'pic', imageIds: ['img1'] },
        { role: 'assistant', content: 'nice', reasoning: 'saw it' },
      ],
    }
    const out = buildChatMessages(
      session,
      { content: 'next', imageIds: ['img2'], imageUrls: ['data:image/png;base64,AA'] },
      (id) => (id === 'img1' ? 'data:image/png;base64,BB' : undefined),
    )
    expect(out[0]).toEqual({ role: 'system', content: 'Be terse' })
    expect(out[1]?.content).toEqual([
      { type: 'text', text: 'pic' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,BB' } },
    ])
    expect(out[2]).toEqual({ role: 'assistant', content: 'nice', reasoning_content: 'saw it' })
    expect(out[3]?.content).toEqual([
      { type: 'text', text: 'next' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AA' } },
    ])
  })
})
