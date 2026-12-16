import type { UsageStats } from '@/api/types'
import { putImage } from '@/lib/imageStore'

export interface ChatMsg {
  role: string
  content: string
  reasoning?: string
  imageIds?: string[]
  finishReason?: string | null
  usage?: UsageStats | null
}

export interface ChatSession {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  systemPrompt: string
  messages: ChatMsg[]
}

export const CHAT_V2_KEY = 'exllamawebui.chat.v2'
export const CHAT_V1_KEY = 'exllamawebui.chat.v1'
export const CHAT_CURRENT_KEY = 'exllamawebui.chat.currentId'

interface V1Msg {
  role: string
  content: string
  reasoning?: string
  imageDataUrls?: string[]
  finishReason?: string | null
  usage?: UsageStats | null
}

interface V1Session {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  systemPrompt: string
  messages: V1Msg[]
}

export function saveSessions(sessions: ChatSession[]): void {
  localStorage.setItem(CHAT_V2_KEY, JSON.stringify(sessions))
}

export async function loadSessions(): Promise<ChatSession[]> {
  try {
    const rawV2 = localStorage.getItem(CHAT_V2_KEY)
    if (rawV2) {
      const parsed: unknown = JSON.parse(rawV2)
      return Array.isArray(parsed) ? (parsed as ChatSession[]) : []
    }
  } catch {
    return []
  }
  let v1: V1Session[] = []
  try {
    const rawV1 = localStorage.getItem(CHAT_V1_KEY)
    if (!rawV1) return []
    const parsed: unknown = JSON.parse(rawV1)
    if (!Array.isArray(parsed)) return []
    v1 = parsed as V1Session[]
  } catch {
    return []
  }
  const migrated: ChatSession[] = []
  for (const s of v1) {
    const messages: ChatMsg[] = []
    for (const m of s.messages) {
      const { imageDataUrls, ...rest } = m
      let imageIds: string[] | undefined
      if (imageDataUrls && imageDataUrls.length > 0) {
        imageIds = []
        for (const url of imageDataUrls) {
          const id = crypto.randomUUID()
          await putImage(id, url)
          imageIds.push(id)
        }
      }
      messages.push({ ...rest, ...(imageIds ? { imageIds } : {}) })
    }
    migrated.push({ ...s, messages })
  }
  saveSessions(migrated)
  try {
    localStorage.removeItem(CHAT_V1_KEY)
  } catch {
    // v2 is already written; a stale v1 key is harmless.
  }
  return migrated
}

export function newSession(): ChatSession {
  const now = Date.now()
  return { id: crypto.randomUUID(), title: 'New chat', createdAt: now, updatedAt: now, systemPrompt: '', messages: [] }
}
