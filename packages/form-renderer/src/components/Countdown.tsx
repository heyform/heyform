import type { FormSettings } from '@heyform-inc/shared-types-enums'
import type { FC } from 'react'
import { useEffect, useRef, useState } from 'react'

interface CountdownProps {
  settings: FormSettings
  openedAt?: number
  onEnd?: () => void
}

function parseTime(t: number) {
  const hours = Math.floor(t / 3600)
  const minutes = Math.floor((t - hours * 3600) / 60)
  const seconds = t - hours * 3600 - minutes * 60

  return [hours > 0 ? hours : null, minutes, seconds]
    .filter(row => row !== null)
    .map(row => String(row).padStart(2, '0'))
    .join(':')
}

export const Countdown: FC<CountdownProps> = ({ settings, openedAt, onEnd }) => {
  const [mountedAt] = useState(Date.now)
  const deadline = (openedAt ?? mountedAt) + settings.timeLimit! * 1000
  const [remainingMs, setRemainingMs] = useState(deadline - mountedAt)
  const onEndRef = useRef(onEnd)
  onEndRef.current = onEnd

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>

    function tick() {
      const ms = deadline - Date.now()
      setRemainingMs(ms)
      if (ms <= 0) return onEndRef.current?.()

      // Align ticks with the original deadline, even after a delayed mount or a throttled tab.
      timer = setTimeout(tick, ms % 1000 || 1000)
    }

    tick()
    return () => clearTimeout(timer)
  }, [deadline])

  const remaining = Math.max(0, Math.ceil(remainingMs / 1000))
  return <div className="heyform-countdown">{parseTime(remaining)}</div>
}
