// What a workspace chooses a model for. The ids are stored.
export const AI_FEATURES = ['agent', 'forms', 'translations'] as const

export type AIFeature = (typeof AI_FEATURES)[number]

// These send tools along, which not every model supports
export const FEATURES_WITH_TOOLS: ReadonlySet<AIFeature> = new Set(['agent'])
