import { IconServer } from '@tabler/icons-react'
import { ComponentType, FC, SVGProps } from 'react'

import { cn } from '@/utils'

// From https://github.com/lobehub/lobe-icons, see the LICENSE next to them
import Amazon from '@/assets/ai-brands/amazon.svg?react'
import Anthropic from '@/assets/ai-brands/anthropic.svg?react'
import Claude from '@/assets/ai-brands/claude.svg?react'
import Cohere from '@/assets/ai-brands/cohere.svg?react'
import DeepSeek from '@/assets/ai-brands/deepseek.svg?react'
import Gemini from '@/assets/ai-brands/gemini.svg?react'
import Grok from '@/assets/ai-brands/grok.svg?react'
import Kimi from '@/assets/ai-brands/kimi.svg?react'
import Meta from '@/assets/ai-brands/meta.svg?react'
import Microsoft from '@/assets/ai-brands/microsoft.svg?react'
import MiniMax from '@/assets/ai-brands/minimax.svg?react'
import Mistral from '@/assets/ai-brands/mistral.svg?react'
import Nvidia from '@/assets/ai-brands/nvidia.svg?react'
import OpenAI from '@/assets/ai-brands/openai.svg?react'
import OpenRouter from '@/assets/ai-brands/openrouter.svg?react'
import Qwen from '@/assets/ai-brands/qwen.svg?react'
import Zai from '@/assets/ai-brands/zai.svg?react'

type Icon = ComponentType<SVGProps<SVGSVGElement>>

const PROVIDERS: Record<string, Icon> = {
  openai: OpenAI,
  anthropic: Anthropic,
  google: Gemini,
  mistral: Mistral,
  openrouter: OpenRouter
}

// Matches the maker in ids like `anthropic/claude-opus-5.6`, else the model itself
const MAKERS: [RegExp, Icon][] = [
  [/anthropic|claude/i, Claude],
  [/openai|gpt|codex|^o\d/i, OpenAI],
  [/google|gemini|gemma/i, Gemini],
  [/mistral|ministral|mixtral|codestral|devstral|magistral|pixtral/i, Mistral],
  [/nvidia|nemotron/i, Nvidia],
  [/deepseek/i, DeepSeek],
  [/qwen|qwq/i, Qwen],
  [/^~?meta|llama/i, Meta],
  [/x-ai|grok/i, Grok],
  [/cohere|command-|^aya/i, Cohere],
  [/moonshot|kimi/i, Kimi],
  [/z-ai|zhipu|glm/i, Zai],
  [/minimax/i, MiniMax],
  [/amazon|nova-/i, Amazon],
  [/microsoft|^phi/i, Microsoft]
]

const findMaker = (text: string) => MAKERS.find(([pattern]) => pattern.test(text))?.[1]

interface AIProviderIconProps {
  className?: string
  provider: string
}

export const AIProviderIcon: FC<AIProviderIconProps> = ({ className, provider }) => {
  const Icon: Icon = PROVIDERS[provider] ?? IconServer
  return <Icon className={cn('h-5 w-5 shrink-0', className)} aria-hidden="true" />
}

interface AIModelIconProps {
  className?: string
  modelId: string
  // Shown as a letter when there is no logo
  name: string
}

export const AIModelIcon: FC<AIModelIconProps> = ({ className, modelId, name }) => {
  const parts = modelId.split('/')
  const Icon = (parts.length > 1 && findMaker(parts[0])) || findMaker(parts[parts.length - 1])

  return Icon ? (
    <Icon className={cn('h-5 w-5 shrink-0', className)} aria-hidden="true" />
  ) : (
    <span
      className={cn(
        'bg-accent-light text-secondary flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-semibold',
        className
      )}
      aria-hidden="true"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  )
}
