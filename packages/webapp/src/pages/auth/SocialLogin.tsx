import { IconBrandAppleFilled, IconLock } from '@tabler/icons-react'
import { FC, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { cn, getDeviceId, useRouter } from '@/utils'

import IconGoogle from '@/assets/google.svg?react'
import { Button, Divider } from '@/components'
import {
  DISABLE_LOGIN_WITH_APPLE,
  DISABLE_LOGIN_WITH_GOOGLE,
  DISABLE_LOGIN_WITH_OIDC,
  DISABLE_LOGIN_WITH_PASSWORD,
  OIDC_DISPLAY_ICON_URL,
  OIDC_DISPLAY_NAME,
  isRegistrationDisabled
} from '@/consts'

interface SocialLoginProps {
  isSignUp?: boolean
}

const SocialIcon: FC<{ children: ReactNode }> = ({ children }) => (
  <span aria-hidden="true" className="inline-flex size-4 shrink-0 items-center justify-center">
    {children}
  </span>
)

const SocialLogin: FC<SocialLoginProps> = ({ isSignUp }) => {
  const { t } = useTranslation()
  const router = useRouter()
  const providers = [
    !DISABLE_LOGIN_WITH_GOOGLE
      ? {
          id: 'google',
          label: 'Google',
          icon: (
            <SocialIcon>
              <IconGoogle className="block h-full w-full" />
            </SocialIcon>
          )
        }
      : null,
    !DISABLE_LOGIN_WITH_APPLE
      ? {
          id: 'apple',
          label: 'Apple',
          icon: (
            <SocialIcon>
              <IconBrandAppleFilled
                size={16}
                aria-hidden="true"
                className="shrink-0"
                color="currentColor"
              />
            </SocialIcon>
          )
        }
      : null,
    !DISABLE_LOGIN_WITH_OIDC
      ? {
          id: 'oidc',
          label: OIDC_DISPLAY_NAME,
          icon: (
            <SocialIcon>
              {OIDC_DISPLAY_ICON_URL ? (
                <img
                  src={OIDC_DISPLAY_ICON_URL}
                  className="block h-full w-full object-contain"
                  alt=""
                />
              ) : (
                <IconLock size={16} aria-hidden="true" className="shrink-0" color="currentColor" />
              )}
            </SocialIcon>
          )
        }
      : null
  ].filter(Boolean) as Array<{ id: string; label: string; icon: ReactNode }>

  function handleConnect(type: string) {
    router.redirect(`/connect/${type}`, {
      query: {
        state: getDeviceId()
      },
      exclude: ['error'],
      extend: true
    })
  }

  if (providers.length < 1 || (isSignUp && isRegistrationDisabled())) {
    return null
  }

  return (
    <>
      <div className={providers.length === 1 ? 'grid grid-cols-1 gap-4' : 'grid grid-cols-2 gap-4'}>
        {providers.map((provider, index) => (
          <Button.Ghost
            key={provider.id}
            className={cn(
              'focus-visible:ring-primary focus-visible:ring-offset-foreground w-full rounded-lg focus-visible:ring-2 focus-visible:ring-offset-2',
              providers.length > 1 &&
                providers.length % 2 === 1 &&
                index === providers.length - 1 &&
                'col-span-2'
            )}
            onClick={() => handleConnect(provider.id)}
          >
            {provider.icon}
            <span className="truncate" title={provider.id === 'oidc' ? provider.label : undefined}>
              {provider.label}
            </span>
          </Button.Ghost>
        ))}
      </div>

      {!DISABLE_LOGIN_WITH_PASSWORD && <Divider>{t('login.continueWith')}</Divider>}
    </>
  )
}

export default SocialLogin
