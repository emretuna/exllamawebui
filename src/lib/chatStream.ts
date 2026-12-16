import type { ChatMessageIn, ChatStreamChunk, UsageStats } from '@/api/types'
import type { ChatMsg, ChatSession } from '@/lib/chatStore'

export interface ChatAcc {
  content: string
  reasoning: string
  finishReason?: string | null
  usage?: UsageStats | null
}

export function emptyChatAcc(): ChatAcc {
  return { content: '', reasoning: '', finishReason: null, usage: null }
}

function toMessageIn(
  m: ChatMsg,
  resolveImageUrl?: (id: string) => string | undefined,
  imageUrlsForThis?: string[],
): ChatMessageIn {
  const urls = imageUrlsForThis ?? (m.imageIds ?? []).map((id) => resolveImageUrl?.(id)).filter((u): u is string => Boolean(u))
  const extra = m.reasoning ? { reasoning_content: m.reasoning } : {}
  if (urls.length > 0) {
    const parts: ChatMessageIn['content'] = [
      ...(m.content ? [{ type: 'text' as const, text: m.content }] : []),
      ...urls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
    ]
    return { role: m.role, content: parts, ...extra }
  }
  return { role: m.role, content: m.content, ...extra }
}

export function buildChatMessages(
  session: Pick<ChatSession, 'systemPrompt' | 'messages'>,
  user: { content: string; imageIds: string[]; imageUrls: string[] },
  resolveImageUrl?: (id: string) => string | undefined,
): ChatMessageIn[] {
  const out: ChatMessageIn[] = []
  if (session.systemPrompt.trim()) out.push({ role: 'system', content: session.systemPrompt })
  for (const m of session.messages) out.push(toMessageIn(m, resolveImageUrl))
  const userMsg: ChatMsg = {
    role: 'user',
    content: user.content,
    ...(user.imageIds.length ? { imageIds: user.imageIds } : {}),
  }
  out.push(toMessageIn(userMsg, resolveImageUrl, user.imageUrls))
  return out
}

export function reduceChatChunk(acc: ChatAcc, chunk: ChatStreamChunk): ChatAcc {
  const err = chunk.error
  if (err) {
    throw new Error(typeof err === 'string' ? err : (err.message ?? JSON.stringify(err)))
  }
  const choice = chunk.choices?.[0]
  const delta = choice?.delta
  const reasoningDelta = delta?.reasoning_content ?? delta?.reasoning ?? ''
  const contentDelta = delta?.content ?? ''
  return {
    content: acc.content + (typeof contentDelta === 'string' ? contentDelta : ''),
    reasoning: acc.reasoning + (typeof reasoningDelta === 'string' ? reasoningDelta : ''),
    finishReason: choice?.finish_reason != null ? choice.finish_reason : acc.finishReason,
    usage: chunk.usage ? chunk.usage : acc.usage,
  }
}
