import { useRef } from 'react'
import type { ComponentPropsWithoutRef } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { toast } from 'sonner'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'

function CodeBlock({ children, ...props }: ComponentPropsWithoutRef<'pre'>) {
  const ref = useRef<HTMLPreElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ref.current?.textContent ?? '')
      toast.success('Copied')
    } catch {
      toast.error('Copy failed')
    }
  }
  return (
    <div className="group relative my-2">
      <Button
        type="button"
        variant="secondary"
        size="icon-xs"
        className="absolute top-2 right-2 z-10 opacity-0 group-hover:opacity-100"
        aria-label="Copy code"
        onClick={() => void copy()}
      >
        <Copy />
      </Button>
      <pre ref={ref} {...props}>
        {children}
      </pre>
    </div>
  )
}

export default function MarkdownView({ content }: { content: string }) {
  return (
    <div className="typeset typeset-notes">
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[rehypeKatex, rehypeHighlight]}
      components={{
        pre: CodeBlock,
        img: ({ src, alt }) => {
          const s = typeof src === 'string' ? src : ''
          if (s.startsWith('data:')) return <img src={s} alt={alt ?? ''} className="max-h-64 rounded-md" />
          return (
            <a href={s} target="_blank" rel="noreferrer">
              {s}
            </a>
          )
        },
      }}
    >
      {content}
    </ReactMarkdown>
    </div>
  )
}
