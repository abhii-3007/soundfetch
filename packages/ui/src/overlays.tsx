import type { ReactElement, ReactNode } from 'react'
import * as Modal from '@radix-ui/react-dialog'
import * as Menu from '@radix-ui/react-dropdown-menu'
import * as Tip from '@radix-ui/react-tooltip'
import { ChevronDown, X } from 'lucide-react'
import { Button, IconButton } from './controls'
interface OverlayProps {
  trigger: ReactElement
  title: string
  description: string
  children: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}
function Overlay({
  trigger,
  title,
  description,
  children,
  drawer = false,
  open,
  onOpenChange,
}: OverlayProps & { drawer?: boolean }) {
  return (
    <Modal.Root
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      <Modal.Trigger asChild>{trigger}</Modal.Trigger>
      <Modal.Portal>
        <Modal.Overlay className="sf-backdrop" />
        <Modal.Content className={`sf-modal ${drawer ? 'sf-drawer' : ''}`}>
          <Modal.Title>{title}</Modal.Title>
          <Modal.Description>{description}</Modal.Description>
          <Modal.Close asChild>
            <IconButton className="sf-close" label="Close">
              <X size={18} />
            </IconButton>
          </Modal.Close>
          <div className="sf-modal-body">{children}</div>
        </Modal.Content>
      </Modal.Portal>
    </Modal.Root>
  )
}
export function Dialog(props: OverlayProps) {
  return <Overlay {...props} />
}
export function Drawer(props: OverlayProps) {
  return <Overlay {...props} drawer />
}
interface Option {
  id: string
  label: string
  disabled?: boolean
  onSelect: () => void
}
export function Dropdown({
  label,
  items,
  disabled = false,
}: {
  label: string
  items: readonly Option[]
  disabled?: boolean
}) {
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button variant="secondary" disabled={disabled}>
          {label}
          <ChevronDown size={16} />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="sf-menu" sideOffset={6} collisionPadding={12}>
          {items.map((item) => (
            <Menu.Item
              key={item.id}
              className="sf-menu-item"
              disabled={item.disabled ?? false}
              onSelect={item.onSelect}
            >
              {item.label}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
export function Tooltip({
  label,
  children,
}: {
  label: string
  children: ReactElement
}) {
  return (
    <Tip.Provider delayDuration={300}>
      <Tip.Root>
        <Tip.Trigger asChild>{children}</Tip.Trigger>
        <Tip.Portal>
          <Tip.Content
            className="sf-tooltip"
            sideOffset={7}
            collisionPadding={12}
          >
            {label}
          </Tip.Content>
        </Tip.Portal>
      </Tip.Root>
    </Tip.Provider>
  )
}
