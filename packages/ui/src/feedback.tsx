import type { HTMLAttributes, ReactNode } from 'react'
import { AlertCircle, Check, Disc3, X } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { IconButton } from './controls'

export function Card({
  className = '',
  artwork,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  artwork?: { src: string; alt: string; width: number; height: number }
}) {
  return (
    <div {...props} className={'sf-card ' + className}>
      {artwork && (
        <img
          {...artwork}
          loading="lazy"
          decoding="async"
          className="sf-card-art"
        />
      )}
      {children}
    </div>
  )
}
export function Skeleton({
  width = '100%',
  height = '1rem',
  radius = 'var(--sf-radius-sm)',
}: {
  width?: string
  height?: string
  radius?: string
}) {
  return (
    <span
      aria-hidden
      className="sf-skeleton"
      style={{ width, height, borderRadius: radius }}
    />
  )
}
export function StatusIndicator({
  children,
  tone = 'neutral',
}: {
  children: ReactNode
  tone?: 'neutral' | 'success' | 'error' | 'pending'
}) {
  return (
    <span className={'sf-status sf-tone-' + tone}>
      <i aria-hidden />
      {children}
    </span>
  )
}
export function ProgressBar({
  label,
  value,
}: {
  label: string
  value?: number
}) {
  const percent =
    value !== undefined && Number.isFinite(value)
      ? Math.round(Math.min(100, Math.max(0, value)))
      : undefined
  return (
    <div className="sf-progress">
      <div>
        <span>{label}</span>
        <span>{percent === undefined ? 'In progress' : percent + '%'}</span>
      </div>
      <progress aria-label={label} max={100} value={percent} />
    </div>
  )
}
type StateProps = {
  title: string
  description: string
  action?: ReactNode
  icon?: ReactNode
}
export function EmptyState({
  title,
  description,
  action,
  icon = <Disc3 />,
}: StateProps) {
  return (
    <div className="sf-state">
      <span className="sf-state-icon" aria-hidden>
        {icon}
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  )
}
export function ErrorState({ title, description, action }: StateProps) {
  return (
    <div className="sf-error-state">
      <EmptyState
        title={title}
        description={description}
        action={action}
        icon={<AlertCircle />}
      />
    </div>
  )
}
export function Toast({
  message,
  onDismiss,
  tone = 'success',
}: {
  message: string
  onDismiss: () => void
  tone?: 'success' | 'error'
}) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className="sf-toast"
      initial={reduced ? false : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.18 }}
    >
      {tone === 'success' ? (
        <Check aria-hidden size={18} />
      ) : (
        <AlertCircle aria-hidden size={18} />
      )}
      <span role={tone === 'error' ? 'alert' : 'status'}>{message}</span>
      <IconButton label="Dismiss notification" onClick={onDismiss}>
        <X size={16} />
      </IconButton>
    </motion.div>
  )
}
