import { FC, MouseEvent, useCallback } from 'react'

import { cn } from '@/utils'

import { Loader } from './Loader'

interface SwitchProps extends Omit<ComponentProps, 'onChange'> {
  id?: string
  disabled?: boolean
  loading?: boolean
  value?: boolean
  onChange?: (value: boolean, event: MouseEvent) => void
}

export const Switch: FC<SwitchProps> = ({
  id,
  className,
  disabled,
  loading,
  value,
  onChange,
  'aria-label': ariaLabel
}) => {
  const handleChange = useCallback(
    (event: MouseEvent) => {
      onChange?.(!value, event)
    },
    [onChange, value]
  )

  return (
    <div className={cn('relative flex items-center', className)}>
      <button
        className={cn(
          'bg-brand/20 data-[checked=true]:bg-brand dark:data-[checked=true]:bg-brand group isolate inline-flex h-6 w-10 cursor-pointer rounded-full p-[3px] ring-1 ring-inset ring-black/5 focus:outline-none disabled:pointer-events-none disabled:cursor-default sm:h-5 sm:w-8 dark:bg-white/20',
          {
            'opacity-0': loading
          }
        )}
        type="button"
        role="switch"
        id={id}
        aria-label={ariaLabel}
        disabled={loading || disabled}
        aria-checked={value}
        data-checked={value}
        onClick={handleChange}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none relative inline-block size-[1.125rem] translate-x-0 rounded-full border border-transparent bg-white shadow ring-1 ring-black/5 transition duration-200 ease-in-out group-disabled:opacity-50 group-data-[checked=true]:translate-x-4 sm:size-3.5 group-data-[checked=true]:sm:translate-x-3 rtl:group-data-[checked=true]:-translate-x-4 rtl:group-data-[checked=true]:sm:-translate-x-3"
        />
      </button>
      {loading && <Loader className="absolute left-2.5 top-0 h-5 w-5 sm:left-1.5" />}
    </div>
  )
}
