import { type FormField, INPUT_FIELD_KINDS } from '@heyform-inc/shared-types-enums'

export const MAX_PLACEHOLDER_LENGTH = 200

// The author's own placeholder, for the questions answered in a single text input. Undefined
// means the question shows its default one.
export function getFieldPlaceholder(field: FormField): string | undefined {
  const placeholder = field.properties?.placeholder

  if (INPUT_FIELD_KINDS.includes(field.kind) && typeof placeholder === 'string') {
    return placeholder.trim() || undefined
  }
}
