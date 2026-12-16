interface InputProps {
  placeholder: string
  invalid: boolean
  value?: string
  onChange?: (value: string) => void
}

export const Input = ({ placeholder, invalid, value = '', onChange }: InputProps) => {
  return (
    <input
      className="heyform-input"
      type="password"
      autoComplete="current-password"
      aria-label={placeholder}
      aria-required="true"
      aria-invalid={invalid}
      value={value}
      placeholder={placeholder}
      onChange={event => onChange?.(event.target.value)}
    />
  )
}
