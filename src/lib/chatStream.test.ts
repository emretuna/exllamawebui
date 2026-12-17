import { describe, expect, it } from 'vitest'
import { applyAssistantAcc, buildChatMessages, emptyChatAcc, overlayStream, reduceChatChunk } from '@/lib/chatStream'
import type { ChatMsg, ChatSession } from '@/lib/chatStore'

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

describe('overlayStream', () => {
  const msgs: ChatMsg[] = [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'partial', reasoning: 'think' },
  ]
  it('overlays only the last message and only while a view is active', () => {
    expect(overlayStream(msgs, null)).toBe(msgs)
    expect(overlayStream(msgs, { content: 'Hello', reasoning: '' })).toEqual([
      msgs[0],
      { role: 'assistant', content: 'Hello', reasoning: undefined },
    ])
  })
})

describe('applyAssistantAcc', () => {
  const session = (id: string, messages: ChatMsg[]): ChatSession => ({
    id,
    title: id,
    createdAt: 0,
    updatedAt: 0,
    systemPrompt: '',
    messages,
  })
  it('targets the named session only and rewrites its last assistant message', () => {
    const a = session('a', [{ role: 'user', content: 'q' }, { role: 'assistant', content: 'old', usage: { total_tokens: 1 } }])
    const b = session('b', [{ role: 'assistant', content: 'other' }])
    const out = applyAssistantAcc([a, b], 'a', { content: 'new', reasoning: 'why', finishReason: 'stop', usage: { total_tokens: 2 } })
    expect(out[0].messages[1]).toMatchObject({ content: 'new', reasoning: 'why', finishReason: 'stop', usage: { total_tokens: 2 } })
    expect(out[1]).toBe(b)
  })
  it('never rewrites a last message that is not an assistant reply', () => {
    const a = session('a', [{ role: 'assistant', content: 'done' }, { role: 'user', content: 'next' }])
    const out = applyAssistantAcc([a], 'a', { content: 'X', reasoning: '', finishReason: null, usage: null })
    expect(out[0].messages[1]).toEqual({ role: 'user', content: 'next' })
  })
  it('keeps the existing usage when the accumulator has none', () => {
    const a = session('a', [{ role: 'assistant', content: 'old', usage: { total_tokens: 9 } }])
    const out = applyAssistantAcc([a], 'a', { content: 'new', reasoning: '', finishReason: null, usage: null })
    expect(out[0].messages[0].usage).toEqual({ total_tokens: 9 })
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
