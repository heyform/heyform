// What a workspace chooses a model for. The ids are stored.
export const AI_FEATURES = ['agent', 'images', 'translations'] as const

export type AIFeature = (typeof AI_FEATURES)[number]

export const LEGACY_AI_FEATURES: AIFeature[] = ['translations']

// These send tools along, which not every model supports
export const FEATURES_WITH_TOOLS: ReadonlySet<AIFeature> = new Set(['agent'])
