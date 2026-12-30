import { FC, memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

function externalHost(href?: string) {
  if (!href) return
  try {
    const url = new URL(href, document.baseURI)
    if (url.origin !== location.origin) return url.hostname
  } catch {
    // An invalid link has no destination to show.
  }
}

const components: Components = {
  a: ({ href, children }) => {
    const host = externalHost(href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
        {host && (
          <bdi dir="ltr" className="break-all">
            {' '}
            ({host})
          </bdi>
        )}
      </a>
    )
  },
  // Never load images. An answer someone wrote could make the agent show one whose address
  // carries data out of the workspace.
  img: ({ alt }) => alt,
  table: ({ children }) => (
    <div className="hf-markdown-table">
      <table>{children}</table>
    </div>
  )
}

interface MarkdownProps {
  children: string
}

export const Markdown: FC<MarkdownProps> = memo(({ children }) => (
  <div className="hf-markdown" dir="auto">
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  </div>
))
