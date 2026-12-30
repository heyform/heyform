import { IconCheck } from '@tabler/icons-react'
import { FC, MouseEvent, useCallback } from 'react'

import { cn } from '@/utils'

interface CheckboxProps extends Omit<ComponentProps, 'onChange'> {
  'aria-label'?: string
  value?: boolean
  disabled?: boolean
  onChange?: (value: boolean, event: MouseEvent<HTMLButtonElement>) => void
}

export const Checkbox: FC<CheckboxProps> = ({
  className,
  'aria-label': label,
  value,
  disabled,
  onChange
}) => {
  const handleClick = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      onChange?.(!value, event)
    },
    [onChange, value]
  )

  return (
    <button
      type="button"
      role="checkbox"
      className={cn(
        'border-input data-[state=checked]:border-brand data-[state=checked]:bg-brand focus-visible:ring-brand/40 peer flex h-4 w-4 items-center justify-center rounded border transition-colors focus:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      value="on"
      data-state={value ? 'checked' : 'unchecked'}
      aria-label={label}
      aria-checked={value}
      disabled={disabled}
      onClick={handleClick}
    >
      {value && (
        <span
          data-state="checked"
          className="text-primary-light pointer-events-none flex items-center justify-center dark:text-white"
        >
          <IconCheck className="h-3.5 w-3.5" stroke={2.5} data-slot="icon" />
        </span>
      )}
    </button>
  )
}
