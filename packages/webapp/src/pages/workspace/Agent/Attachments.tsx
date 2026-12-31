import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import { IconFileText, IconX } from '@tabler/icons-react'
import { useUnmount } from 'ahooks'
import type { FileUIPart } from 'ai'
import { FC, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/utils'
import { nanoid } from '@heyform-inc/utils'

import { Loader, useToast } from '@/components'

import { isImage, preparedFile } from './files'

export interface Attachment {
  id: string
  name: string
  // Not set while it is being prepared
  file?: File
  // Only for images
  preview?: string
}

// The files of a message that wasn't sent yet
export function useAttachments() {
  const { t } = useTranslation()
  const toast = useToast()
  const [items, setItems] = useState<Attachment[]>([])
  // Several can be added before the next render
  const latest = useRef(items)

  function update(next: Attachment[]) {
    for (const { preview } of latest.current)
      if (preview && !next.some(item => item.preview === preview)) URL.revokeObjectURL(preview)
    latest.current = next
    setItems(next)
  }

  useUnmount(() => update([]))

  const remove = (id: string) => update(latest.current.filter(item => item.id !== id))

  async function add(files: File[]) {
    const free = Math.max(0, AGENT_FILES.maxCount - latest.current.length)
    if (files.length > free)
      toast({
        title: t('components.error.title'),
        message: t('agent.files.tooMany', { max: AGENT_FILES.maxCount })
      })

    const added = files.slice(0, free).map(source => ({ id: nanoid(), name: source.name, source }))
    update([...latest.current, ...added.map(({ id, name }) => ({ id, name }))])

    // One by one, as a large photo takes a lot of memory
    for (const { id, name, source } of added) {
      const isRemoved = () => !latest.current.some(item => item.id === id)
      if (isRemoved()) continue
      try {
        const file = await preparedFile(source)
        if (isRemoved()) continue
        const total = latest.current.reduce((sum, item) => sum + (item.file?.size ?? 0), file.size)
        if (total > AGENT_FILES.maxTotalSize) throw new Error(t('agent.files.tooLargeTogether'))
        const preview = isImage(file) ? URL.createObjectURL(file) : undefined
        update(
          latest.current.map(item =>
            item.id === id ? { id, name: file.name, file, preview } : item
          )
        )
      } catch (error) {
        if (isRemoved()) continue
        remove(id)
        toast({ title: name, message: (error as Error).message })
      }
    }
  }

  return { items, add, remove, clear: () => update([]) }
}

const cardStyle =
  'hf-card-muted flex h-14 max-w-full items-center gap-2 overflow-hidden text-sm/6 whitespace-nowrap'

interface AttachmentListProps {
  items: Attachment[]
  isDisabled: boolean
  onRemove: (id: string) => void
}

export const AttachmentList: FC<AttachmentListProps> = ({ items, isDisabled, onRemove }) => {
  const { t } = useTranslation()

  return (
    <ul
      className="scrollbar flex max-h-40 flex-wrap gap-2 p-1 pb-2"
      aria-label={t('agent.files.title')}
    >
      {items.map(({ id, name, file, preview }) => (
        <li key={id} className="relative max-w-full" title={name}>
          {preview ? (
            <img className="hf-card-muted size-14 object-cover" src={preview} alt={name} />
          ) : (
            <div className={cn(cardStyle, 'pe-9 ps-3')}>
              {file ? (
                <IconFileText className="text-secondary size-5 shrink-0" aria-hidden="true" />
              ) : (
                <Loader className="size-5 shrink-0" />
              )}
              <bdi className="max-w-40 truncate">{name}</bdi>
            </div>
          )}
          <button
            type="button"
            className="bg-foreground text-secondary hover:text-primary ring-accent-light absolute end-1 top-1 flex size-5 items-center justify-center rounded-full ring-1 after:absolute after:-inset-1 disabled:opacity-50"
            aria-label={t('agent.files.remove', { name })}
            disabled={isDisabled}
            onClick={() => onRemove(id)}
          >
            <IconX className="size-3.5" />
          </button>
        </li>
      ))}
    </ul>
  )
}

// The files of a message in the chat. Only the owner of the chat gets something from the address.
export const SentFiles: FC<{ files: FileUIPart[] }> = ({ files }) => {
  const { t } = useTranslation()

  return (
    <ul className="flex flex-wrap items-end justify-end gap-2" aria-label={t('agent.files.title')}>
      {files.map(file => {
        const { url, filename = '', mediaType } = file
        return (
          <li key={url} className="max-w-full" title={filename}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                isImage({ type: mediaType, name: filename })
                  ? 'hf-card-muted block overflow-hidden'
                  : cn(cardStyle, 'hover:bg-accent-light px-3')
              )}
            >
              {isImage({ type: mediaType, name: filename }) ? (
                // The height is set so the chat doesn't jump when it has loaded
                <img
                  className="h-40 max-w-full object-contain text-xs/5"
                  src={url}
                  alt={filename}
                />
              ) : (
                <>
                  <IconFileText className="text-secondary size-5 shrink-0" aria-hidden="true" />
                  <bdi className="max-w-56 truncate">{filename}</bdi>
                </>
              )}
            </a>
          </li>
        )
      })}
    </ul>
  )
}
