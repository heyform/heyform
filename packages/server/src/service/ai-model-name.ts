const WORDS: Record<string, string> = {
  ai: 'AI',
  chatgpt: 'ChatGPT',
  deepseek: 'DeepSeek',
  glm: 'GLM',
  gpt: 'GPT',
  minimax: 'MiniMax',
  oss: 'OSS',
  tts: 'TTS',
  vl: 'VL'
}

function word(token: string): string {
  if (WORDS[token]) return WORDS[token]
  // Someone chose this spelling
  if (/[A-Z]/.test(token)) return token
  // Sizes and short versions: 70b, 8x7b, a4b, 32k, r1, v3.1
  if (/^a?[\dx.]+[bkm]$|^[a-z]\d+(\.\d+)*$/.test(token)) {
    return token.replace(/[a-z]/g, letter => (letter === 'x' ? letter : letter.toUpperCase()))
  }
  return /^\d/.test(token) ? token : token[0].toUpperCase() + token.slice(1)
}

// Some providers only give ids. This turns `gpt-6.2-sol` into `GPT-6.2 Sol` and
// `meta-llama/llama-3-3-70b-instruct` into `Llama 3.3 70B Instruct`.
export function modelNameFromId(id: string): string {
  // Fine-tuned at OpenAI: ft:model:organization:name:id
  if (id.startsWith('ft:')) {
    const [, model, organization, label] = id.split(':')
    return `${modelNameFromId(model)} (${label || organization || 'fine-tuned'})`
  }

  let name = id.slice(id.lastIndexOf('/') + 1)
  let note = ''

  // Ollama puts the size after a colon
  name = name.replace(/:latest$/, '').replace(/:(\w*\d\w*)/, '-$1')
  name = name.replace(/:(.+)$/, (_, tag) => {
    note = ` (${tag})`
    return ''
  })
  name = name.replace(/-(\d{4})-?(\d{2})-?(\d{2})$/, (_, ...date) => {
    note = ` (${date.slice(0, 3).join('-')})${note}`
    return ''
  })
  name = name.replace(/-latest$/, () => {
    note = ` (latest)${note}`
    return ''
  })
  // Versions written with a dash: claude-opus-5-6
  name = name.replace(/(^|[-_])(\d{1,2})-(\d{1,2})(?=$|[-_])/g, '$1$2.$3')

  // `it` stands for instruction-tuned, which goes without saying
  name = name.replace(/-it$/, '').replace(/^(llama)(?=\d)/, '$1-')

  const words = name.split(/[-_\s]+/).filter(Boolean)
  // OpenAI writes o3-mini in small letters
  if (/^o\d$/.test(words[0])) return words.join('-') + note
  return (
    words
      .map(word)
      .join(' ')
      .replace(/^((?:Chat)?GPT) (?!Image)/, '$1-') + note || id
  )
}
