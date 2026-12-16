import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import type { ChatMsg } from '@/lib/chatStore'
import { useImage } from '@/hooks/useImage'
import MarkdownView from '@/components/chat/MarkdownView'
import ReasoningBlock from '@/components/chat/ReasoningBlock'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Button } from '@/components/ui/button'
import { Message, MessageContent, MessageFooter } from '@/components/ui/message'
import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from '@/components/ui/message-scroller'
import { Spinner } from '@/components/ui/spinner'

function UserImage({ id }: { id: string }) {
  const url = useImage(id)
  if (!url) return null
  return <img src={url} alt="attachment" className="max-h-64 rounded-xl border" />
}

function usageText(m: ChatMsg): string | null {
  const parts: string[] = []
  const u = m.usage
  if (u) {
    parts.push(`prompt ${u.prompt_tokens ?? '?'} · completion ${u.completion_tokens ?? '?'} · total ${u.total_tokens ?? '?'}`)
    const rate = typeof u.completion_tokens_per_sec === 'number' ? u.completion_tokens_per_sec : typeof u.prompt_tokens_per_sec === 'number' ? u.prompt_tokens_per_sec : undefined
    if (rate !== undefined) parts.push(`@ ${rate.toFixed(1)} tok/s`)
  }
  if (m.finishReason === 'abort') parts.push('abort')
  return parts.length ? parts.join(' · ') : null
}

export default function ChatThread({ messages, markdown, busy }: { messages: ChatMsg[]; markdown: boolean; busy: boolean }) {
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent>
            {messages.map((m, i) => {
              const isLast = i === messages.length - 1
              const running = busy && isLast && m.role === 'assistant' && !m.finishReason
              if (m.role === 'user') {
                return (
                  <MessageScrollerItem key={i} messageId={`m-${i}`} scrollAnchor>
                    <div className="flex flex-col items-end gap-2">
                      {m.imageIds && m.imageIds.length > 0 ? (
                        <div className="flex flex-wrap justify-end gap-2">
                          {m.imageIds.map((id) => (
                            <UserImage key={id} id={id} />
                          ))}
                        </div>
                      ) : null}
                      {m.content ? (
                        <Message align="end">
                          <Bubble variant="muted" align="end">
                            <BubbleContent>
                              {markdown ? <MarkdownView content={m.content} /> : <span className="whitespace-pre-wrap">{m.content}</span>}
                            </BubbleContent>
                          </Bubble>
                        </Message>
                      ) : null}
                    </div>
                  </MessageScrollerItem>
                )
              }
              const usage = usageText(m)
              return (
                <MessageScrollerItem key={i} messageId={`m-${i}`}>
                  <Message>
                    <MessageContent>
                      <Bubble variant="ghost">
                        <BubbleContent>
                          {m.reasoning ? <ReasoningBlock text={m.reasoning} running={running} /> : null}
                          {m.content ? (
                            markdown ? <MarkdownView content={m.content} /> : <div className="whitespace-pre-wrap">{m.content}</div>
                          ) : running ? (
                            <Spinner />
                          ) : null}
                        </BubbleContent>
                      </Bubble>
                      {usage || (m.content && !running) ? (
                        <MessageFooter className="gap-2">
                          {usage ? <span>{usage}</span> : null}
                          {m.content && !running ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              onClick={() => {
                                void navigator.clipboard
                                  .writeText(m.content)
                                  .then(() => toast.success('Copied'))
                                  .catch(() => toast.error('Copy failed'))
                              }}
                            >
                              <Copy data-icon="inline-start" />
                              Copy
                            </Button>
                          ) : null}
                        </MessageFooter>
                      ) : null}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>
              )
            })}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
