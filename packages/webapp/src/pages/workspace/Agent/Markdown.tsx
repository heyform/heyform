import { FC, memo } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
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
