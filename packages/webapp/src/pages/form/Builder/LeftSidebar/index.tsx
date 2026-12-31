import { Content, Description, Overlay, Portal, Root, Title } from '@radix-ui/react-dialog'
import { VisuallyHidden } from '@radix-ui/react-visually-hidden'
import { IconSettings, IconSparkles } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components'
import { useModal } from '@/store'

import { type BuilderView, useStoreContext } from '../store'
import QuestionList from './QuestionList'
import SidebarHeader from './SidebarHeader'

const BuilderLeftSidebarComponent = () => {
  return (
    <>
      <SidebarHeader />
      <QuestionList />
    </>
  )
}

export const BuilderLeftSidebarModal = () => {
  const { t } = useTranslation()
  const { dispatch } = useStoreContext()
  const { isOpen, onOpenChange } = useModal('BuilderLeftSidebarModal')

  function openView(activeTabName: BuilderView) {
    onOpenChange(false)
    dispatch({ type: 'setActiveTabName', payload: { activeTabName } })
  }

  return (
    <Root open={isOpen} onOpenChange={onOpenChange}>
      <Portal>
        <Overlay className="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-10 bg-black/60" />
        <Content
          onOpenAutoFocus={event => {
            event.preventDefault()
            const dialog = event.currentTarget as HTMLElement
            dialog.focus()
          }}
          className="border-accent-light bg-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 ltr:data-[state=open]:slide-in-from-bottom-[80%] rtl:data-[state=open]:slide-in-from-right-[80%] fixed z-10 flex flex-col rounded-lg border shadow-lg duration-200 ltr:inset-x-0 ltr:bottom-0 ltr:h-[80vh] rtl:inset-y-2 rtl:start-2 rtl:w-72 rtl:max-w-[calc(100vw-1rem)]"
        >
          <Title>
            <VisuallyHidden>{t('form.builder.sidebar.questions')}</VisuallyHidden>
          </Title>
          <Description>
            <VisuallyHidden />
          </Description>
          <BuilderLeftSidebarComponent />
          <div className="flex shrink-0 flex-wrap p-2 [&>button]:grow">
            <Button.Link onClick={() => openView('agent')}>
              <IconSparkles className="size-5" />
              {t('agent.title')}
            </Button.Link>
            <Button.Link onClick={() => openView('settings')}>
              <IconSettings className="size-5" />
              {t('form.settings.title')}
            </Button.Link>
          </div>
        </Content>
      </Portal>
    </Root>
  )
}

export default function BuilderLeftSidebar() {
  return (
    <div className="builder-sidebar bg-foreground border-accent-light relative flex h-full w-[16rem] shrink-0 flex-col border-e max-lg:hidden">
      <BuilderLeftSidebarComponent />
    </div>
  )
}
