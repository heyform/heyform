// The model for every feature that has none of its own
export const DEFAULT_MODEL = 'default'

// What a workspace can choose a separate model for. The ids are stored.
export const AI_FEATURES = ['agent', 'forms', 'translations'] as const

export type AIFeature = (typeof AI_FEATURES)[number]
export type AIModelSlot = AIFeature | typeof DEFAULT_MODEL

export const AI_MODEL_SLOTS: readonly AIModelSlot[] = [DEFAULT_MODEL, ...AI_FEATURES]

// These send tools along, which not every model supports. The default counts, as any feature may
// end up using it.
export const SLOTS_WITH_TOOLS: ReadonlySet<AIModelSlot> = new Set([DEFAULT_MODEL, 'agent'])
