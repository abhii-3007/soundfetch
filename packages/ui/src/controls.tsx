import {
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react'
import { LoaderCircle, Search } from 'lucide-react'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'quiet'
  loading?: boolean
}
export function Button({
  variant = 'primary',
  loading = false,
  disabled,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`sf-button sf-${variant} ${className}`}
    >
      <span className="sf-button-content" style={{ opacity: loading ? 0 : 1 }}>
        {children}
      </span>
      {loading && <LoaderCircle className="sf-spinner" size={18} aria-hidden />}
    </button>
  )
}
export function IconButton({
  label,
  children,
  ...props
}: Omit<ButtonProps, 'aria-label'> & { label: string; children: ReactNode }) {
  return (
    <Button
      variant="quiet"
      {...props}
      className={`sf-icon-button ${props.className ?? ''}`}
      aria-label={label}
    >
      {children}
    </Button>
  )
}
interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  ref?: import('react').Ref<HTMLInputElement>
  label: string
  error?: string
  hideLabel?: boolean
  loading?: boolean
  leadingIcon?: ReactNode
}
export function Input({
  label,
  error,
  hideLabel = false,
  loading = false,
  leadingIcon,
  id,
  className = '',
  ...props
}: InputProps) {
  const uid = useId()
  const inputId = id ?? uid
  return (
    <div className="sf-field">
      <label htmlFor={inputId} className={hideLabel ? 'sr-only' : 'sf-label'}>
        {label}
      </label>
      <div className="sf-input-wrap">
        {leadingIcon && (
          <span className="sf-input-leading" aria-hidden>
            {leadingIcon}
          </span>
        )}
        <input
          {...props}
          className={`sf-input ${leadingIcon ? 'sf-search-input' : ''} ${className}`}
          aria-busy={loading || props['aria-busy']}
          id={inputId}
          aria-invalid={error ? true : props['aria-invalid']}
          aria-describedby={
            [props['aria-describedby'], error && inputId + '-error']
              .filter(Boolean)
              .join(' ') || undefined
          }
        />
        {loading && (
          <LoaderCircle size={16} className="sf-field-spinner" aria-hidden />
        )}
      </div>
      {error && (
        <span className="sf-field-error" id={inputId + '-error'}>
          {error}
        </span>
      )}
    </div>
  )
}
export function SearchInput(props: InputProps) {
  return <Input {...props} type="search" leadingIcon={<Search size={18} />} />
}
