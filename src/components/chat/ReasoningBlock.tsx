import { useState } from 'react'
import { LoaderCircleIcon } from 'lucide-react'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace'

export default function ReasoningBlock({ text, running }: { text: string; running: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null)
  return (
    <Trace>
      <TraceCollapsible open={open ?? running} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine status={running ? 'running' : undefined}>
            <TraceIcon>{running ? <LoaderCircleIcon className="animate-spin" /> : null}</TraceIcon>
            <TraceTitle>{running ? 'Thinking' : 'Thought'}</TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          <div className="whitespace-pre-wrap">{text}</div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
