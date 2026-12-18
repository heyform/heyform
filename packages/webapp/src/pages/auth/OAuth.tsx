import { useTranslation } from 'react-i18next'

import { useRouter } from '@/utils'

import { EmptyState } from '@/components'

// This server only connects external accounts through form integrations.
// It cannot issue authorization codes to third-party clients.
export default function OAuth() {
  const { t } = useTranslation()
  const router = useRouter()

  return (
    <EmptyState
      headline={t('form.integrations.auth.accessDenied', { name: 'HeyForm' })}
      buttonTitle={t('dashboard.title')}
      onClick={() => router.replace('/', { extend: false })}
    />
  )
}
