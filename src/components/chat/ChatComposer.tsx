import { useRef } from 'react'
import { Paperclip, Send, Square, X } from 'lucide-react'
import { useImage } from '@/hooks/useImage'
import {
  Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentGroup, AttachmentMedia, AttachmentTitle,
} from '@/components/ui/attachment'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

export interface PendingImage {
  id: string
  name: string
  type: string
  size: number
}

export const ACCEPTED_IMAGE_TYPES = 'image/png,image/jpeg,image/webp,image/gif,image/bmp'

function PendingAttachment({ pending, onRemove }: { pending: PendingImage; onRemove: (id: string) => void }) {
  const url = useImage(pending.id)
  const sizeMb = pending.size >= 1024 * 1024 ? `${(pending.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(pending.size / 1024))} KB`
  return (
    <Attachment>
      <AttachmentMedia variant="image">{url ? <img src={url} alt={pending.name} /> : null}</AttachmentMedia>
      <AttachmentContent>
        <AttachmentTitle>{pending.name}</AttachmentTitle>
        <AttachmentDescription>
          {pending.type} · {sizeMb}
        </AttachmentDescription>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction aria-label={`Remove ${pending.name}`} onClick={() => onRemove(pending.id)}>
          <X />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}

export default function ChatComposer({
  draft,
  onDraftChange,
  pending,
  onAddFiles,
  onRemovePending,
  onSend,
  onStop,
  busy,
  markdown,
  onMarkdownChange,
  sendDisabled,
}: {
  draft: string
  onDraftChange: (v: string) => void
  pending: PendingImage[]
  onAddFiles: (files: FileList | File[]) => void
  onRemovePending: (id: string) => void
  onSend: () => void
  onStop: () => void
  busy: boolean
  markdown: boolean
  onMarkdownChange: (v: boolean) => void
  sendDisabled: boolean
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const canSend = !busy && !sendDisabled && (draft.trim().length > 0 || pending.length > 0)

  return (
    <InputGroup
      onPaste={(e) => {
        if (e.clipboardData.files.length) onAddFiles(e.clipboardData.files)
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) onAddFiles(e.dataTransfer.files)
      }}
    >
      {pending.length > 0 ? (
        <div className="w-full px-2.5 pt-2">
          <AttachmentGroup>
            {pending.map((p) => (
              <PendingAttachment key={p.id} pending={p} onRemove={onRemovePending} />
            ))}
          </AttachmentGroup>
        </div>
      ) : null}
      <InputGroupTextarea
        value={draft}
        placeholder="Message (Enter to send, Shift+Enter for a new line; paste/drop images here)"
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (canSend) onSend()
          }
        }}
      />
      <InputGroupAddon align="block-end">
        <InputGroupButton type="button" size="icon-sm" aria-label="Attach images" onClick={() => fileRef.current?.click()}>
          <Paperclip data-icon="inline-start" />
        </InputGroupButton>
        <input
          ref={fileRef}
          type="file"
          accept={ACCEPTED_IMAGE_TYPES}
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) onAddFiles(e.target.files)
            e.target.value = ''
          }}
        />
        <span className="flex-1" />
        <Label htmlFor="composer-markdown" className="text-sm font-normal">
          Markdown
        </Label>
        <Switch id="composer-markdown" checked={markdown} onCheckedChange={onMarkdownChange} />
        {busy ? (
          <Button type="button" variant="destructive" onClick={onStop}>
            <Square data-icon="inline-start" /> Stop
          </Button>
        ) : (
          <Button type="button" disabled={!canSend} onClick={onSend}>
            <Send data-icon="inline-start" /> Send
          </Button>
        )}
      </InputGroupAddon>
    </InputGroup>
  )
}
