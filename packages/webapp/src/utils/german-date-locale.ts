import dayjs from 'dayjs'
import de from 'dayjs/locale/de'

// Addressing the reader informally does not change German dates or relative times.
// Register an alias so every calendar using .locale(language) keeps German formatting.
dayjs.locale({ ...de, name: 'de-x-informal' }, undefined, true)
