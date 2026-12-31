import { Suspense, createElement, lazy } from 'react'
import { Navigate, useParams } from 'react-router-dom'

import { hasInvitationCookie } from '@/utils'

import { isRegistrationDisabled } from '@/consts'
import { AuthLayout, BaseLayout, WorkspaceGuard, WorkspaceLayout } from '@/layouts'
import ForgotPassword from '@/pages/auth/ForgotPassword'
import Login from '@/pages/auth/Login'
import OAuth from '@/pages/auth/OAuth'
import ResetPassword from '@/pages/auth/ResetPassword'
import SignUp from '@/pages/auth/SignUp'
import VerifyEmail from '@/pages/auth/VerifyEmail'
import FormAnalytics from '@/pages/form/Analytics'
import FormBuilder from '@/pages/form/Builder'
import FormIntegrations from '@/pages/form/Integrations'
import FormRender from '@/pages/form/Render'
import FormSettings from '@/pages/form/Settings'
import FormShare from '@/pages/form/Share'
import FormSubmissions from '@/pages/form/Submissions'
import ProjectForms from '@/pages/project/Forms'
import ProjectMembers from '@/pages/project/Members'
import ProjectTrash from '@/pages/project/Trash'
import AIAgentSettings from '@/pages/workspace/AIAgentSettings'
import CreateWorkspace from '@/pages/workspace/Create'
import WorkspaceDashboard from '@/pages/workspace/Dashboard'
import WorkspaceInvitation from '@/pages/workspace/Invitation'
import WorkspaceMembers from '@/pages/workspace/Members'
import {
  WorkspaceConnectedAccountsSettings,
  WorkspaceGeneralSettings
} from '@/pages/workspace/Settings'

const SignUpRoute = () =>
  isRegistrationDisabled() && !hasInvitationCookie()
    ? createElement(Navigate, { to: '/login', replace: true })
    : createElement(SignUp)

// Opens the first page of a part of the workspace settings
const redirectTo = (page: string) => () => {
  const { workspaceId } = useParams()
  return createElement(Navigate, {
    to: `/workspace/${workspaceId}/settings/${page}`,
    replace: true
  })
}
const SettingsRoute = redirectTo('general')
const AIAgentRoute = redirectTo('ai-agent/providers')
const AIAgentProvidersRoute = () => createElement(AIAgentSettings, { page: 'providers' })
const AIAgentDefaultModelsRoute = () => createElement(AIAgentSettings, { page: 'default-models' })

// Loaded on its own, because the chat and Markdown libraries are only used here
const Agent = lazy(() => import('@/pages/workspace/Agent'))
const AgentRoute = () => createElement(Suspense, null, createElement(Agent))

const routes = [
  {
    path: '/login',
    component: Login,
    layout: AuthLayout,
    options: {
      title: 'login.title'
    }
  },
  {
    path: '/sign-up',
    component: SignUpRoute,
    layout: AuthLayout,
    options: {
      title: 'signUp.title'
    }
  },
  {
    path: '/forgot-password',
    component: ForgotPassword,
    layout: AuthLayout,
    options: {
      title: 'forgotPassword.title'
    }
  },
  {
    path: '/reset-password',
    component: ResetPassword,
    layout: AuthLayout,
    options: {
      title: 'resetPassword.title'
    }
  },
  {
    path: '/verify-email',
    component: VerifyEmail,
    layout: BaseLayout,
    options: {
      title: 'verifyEmail.title',
      loginRequired: true
    }
  },
  {
    path: '/oauth/authorize',
    component: OAuth,
    layout: BaseLayout,
    options: {
      title: 'oauth.title',
      loginRequired: true
    }
  },
  {
    path: '/',
    layout: WorkspaceGuard,
    component: () => null,
    options: {
      loginRequired: true,
      isHomePage: true
    }
  },
  {
    path: '/workspace/create',
    layout: BaseLayout,
    component: CreateWorkspace,
    options: {
      loginRequired: true
    }
  },
  {
    path: '/workspace/:workspaceId',
    layout: WorkspaceLayout,
    component: WorkspaceDashboard,
    options: {
      loginRequired: true
    }
  },
  {
    path: '/workspace/:workspaceId/invitation/:code',
    layout: AuthLayout,
    component: WorkspaceInvitation,
    options: {
      loginRequired: false,
      title: 'workspace.invitation.title'
    }
  },
  {
    path: '/workspace/:workspaceId/agent/:chatId?',
    layout: WorkspaceLayout,
    component: AgentRoute,
    options: {
      loginRequired: true,
      title: 'agent.title',
      // The page fills the window and scrolls inside, instead of growing with the chat
      className:
        'h-svh [&_[data-slot=layout-main]]:min-h-0 [&_[data-slot=layout-container]]:flex [&_[data-slot=layout-container]]:min-h-0 [&_[data-slot=layout-container]]:!p-0 [&_[data-slot=layout-container]]:overflow-hidden [&_[data-slot=layout-inner]]:min-h-0 [&_[data-slot=layout-inner]]:min-w-0 [&_[data-slot=layout-inner]]:max-w-none [&_[data-slot=layout-inner]]:flex-1 max-lg:[&_[data-slot=layout-inner]]:pt-4 [&_[data-slot=layout-header]]:mb-2 [&_[data-slot=layout-header]]:px-6'
    }
  },
  {
    path: '/workspace/:workspaceId/members',
    layout: WorkspaceLayout,
    component: WorkspaceMembers,
    options: {
      loginRequired: true,
      title: 'members.title'
    }
  },
  {
    path: '/workspace/:workspaceId/settings',
    layout: WorkspaceLayout,
    component: SettingsRoute,
    options: {
      loginRequired: true,
      title: 'settings.title'
    }
  },
  {
    path: '/workspace/:workspaceId/settings/general',
    layout: WorkspaceLayout,
    component: WorkspaceGeneralSettings,
    options: {
      loginRequired: true,
      title: 'settings.title'
    }
  },
  {
    path: '/workspace/:workspaceId/settings/connected-accounts',
    layout: WorkspaceLayout,
    component: WorkspaceConnectedAccountsSettings,
    options: {
      loginRequired: true,
      title: 'settings.connectedAccounts.title'
    }
  },
  {
    path: '/workspace/:workspaceId/settings/ai-agent',
    layout: WorkspaceLayout,
    component: AIAgentRoute,
    options: {
      loginRequired: true,
      title: 'settings.aiModels.title'
    }
  },
  {
    path: '/workspace/:workspaceId/settings/ai-agent/providers',
    layout: WorkspaceLayout,
    component: AIAgentProvidersRoute,
    options: {
      loginRequired: true,
      title: 'settings.aiModels.providers'
    }
  },
  {
    path: '/workspace/:workspaceId/settings/ai-agent/default-models',
    layout: WorkspaceLayout,
    component: AIAgentDefaultModelsRoute,
    options: {
      loginRequired: true,
      title: 'settings.aiModels.defaultModels'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId',
    layout: WorkspaceLayout,
    component: ProjectForms,
    options: {
      projectShell: true,
      loginRequired: true,
      title: 'project.forms.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/trash',
    layout: WorkspaceLayout,
    component: ProjectTrash,
    options: {
      projectShell: true,
      loginRequired: true,
      title: 'project.trash.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/members',
    layout: WorkspaceLayout,
    component: ProjectMembers,
    options: {
      projectShell: true,
      loginRequired: true,
      title: 'project.members.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/form/:formId/analytics',
    layout: WorkspaceLayout,
    component: FormAnalytics,
    options: {
      formShell: true,
      loginRequired: true,
      title: 'form.analytics.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/form/:formId/submissions',
    layout: WorkspaceLayout,
    component: FormSubmissions,
    options: {
      formShell: true,
      loginRequired: true,
      title: 'form.submissions.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/form/:formId/integrations',
    layout: WorkspaceLayout,
    component: FormIntegrations,
    options: {
      formShell: true,
      loginRequired: true,
      title: 'form.integrations.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/form/:formId/share',
    layout: WorkspaceLayout,
    component: FormShare,
    options: {
      formShell: true,
      loginRequired: true,
      title: 'form.share.title'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/form/:formId/settings',
    layout: WorkspaceLayout,
    component: FormSettings,
    options: {
      formShell: true,
      loginRequired: true,
      title: 'form.settings.title',
      className: '[&_[data-slot=layout-container]]:!pb-0'
    }
  },
  {
    path: '/workspace/:workspaceId/project/:projectId/form/:formId/create',
    component: FormBuilder,
    options: {
      loginRequired: true,
      title: 'form.builder.title'
    }
  },
  {
    path: '/form/:formId',
    component: FormRender,
    options: {
      loginRequired: false,
      title: 'form.render.title'
    }
  }
]

export default routes
