import { useState } from 'react'
import { ArrowLeft, Check, MoreHorizontal, Plus, Search, X } from 'lucide-react'
import {
  Button,
  Card,
  Dialog,
  Drawer,
  Dropdown,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  ProgressBar,
  SearchInput,
  Skeleton,
  SoundMark,
  StatusIndicator,
  Toast,
  Tooltip,
} from '@soundfetch/ui'

export default function Showcase() {
  const [toast, setToast] = useState('')
  const [query, setQuery] = useState('')
  const [progress, setProgress] = useState(45)
  const [sort, setSort] = useState('Recently added')
  return (
    <main className="page-width showcase">
      <a href="/" className="back">
        <ArrowLeft size={16} />
        SoundFetch
      </a>
      <div className="showcase-title">
        <SoundMark />
        <h1>Design system</h1>
      </div>
      <div className="specimens">
        <Card>
          <h2>Actions</h2>
          <div className="sample-row">
            <Button onClick={() => setToast('Saved to collection')}>
              <Plus size={16} />
              Save
            </Button>
            <Button
              variant="secondary"
              onClick={() => setToast('Selection cleared')}
            >
              Clear
            </Button>
            <Button disabled>Disabled</Button>
            <Button loading>Saving</Button>
            <Tooltip label="More information">
              <IconButton
                label="More information"
                onClick={() => setToast('Icon button activated')}
              >
                <MoreHorizontal />
              </IconButton>
            </Tooltip>
          </div>
        </Card>
        <Card>
          <h2>Inputs</h2>
          <SearchInput
            label="Find a recording"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Song or artist"
          />
          <Input label="Collection name" placeholder="Name your collection" />
          <Input label="Recording ID" error="Enter a recording ID." />
          <Input label="Provider" disabled value="Unavailable" />
        </Card>
        <Card>
          <h2>Overlays</h2>
          <div className="sample-row">
            <Dialog
              title="Recording details"
              description="Review the selected recording."
              trigger={<Button variant="secondary">Open dialog</Button>}
            >
              <Input label="Recording name" placeholder="Enter a name" />
            </Dialog>
            <Drawer
              title="Library filters"
              description="Choose how to order your library."
              trigger={<Button variant="secondary">Open drawer</Button>}
            >
              <Dropdown
                label={sort}
                items={['Recently added', 'Artist name'].map((label) => ({
                  id: label,
                  label,
                  onSelect: () => setSort(label),
                }))}
              />
            </Drawer>
            <Dropdown
              label={sort}
              items={['Recently added', 'Artist name'].map((label) => ({
                id: label,
                label,
                onSelect: () => setSort(label),
              }))}
            />
          </div>
        </Card>
        <Card>
          <h2>Feedback</h2>
          <div className="sample-row">
            <StatusIndicator tone="success">Available</StatusIndicator>
            <StatusIndicator tone="pending">Processing</StatusIndicator>
            <StatusIndicator tone="error">Failed</StatusIndicator>
          </div>
          <ProgressBar label="Sample progress" value={progress} />
          <input
            aria-label="Adjust sample progress"
            type="range"
            min="0"
            max="100"
            value={progress}
            onChange={(e) => setProgress(Number(e.target.value))}
          />
          <div className="sample-row">
            <Button
              variant="secondary"
              onClick={() => setToast('Changes saved')}
            >
              <Check size={16} />
              Show toast
            </Button>
            <IconButton label="Clear notification" onClick={() => setToast('')}>
              <X size={16} />
            </IconButton>
          </div>
          <div
            aria-label="Loading sample"
            aria-busy="true"
            className="sample-row"
          >
            <Skeleton width="48px" height="48px" />
            <Skeleton width="45%" />
          </div>
        </Card>
        <Card>
          <h2>Empty state</h2>
          <EmptyState
            icon={<Search />}
            title="No matching recordings"
            description="Try another title or artist."
          />
        </Card>
        <Card>
          <h2>Error state</h2>
          <ErrorState
            title="Catalog unavailable"
            description="The request could not be completed."
            action={
              <Button
                variant="secondary"
                onClick={() => setToast('Retry selected')}
              >
                Retry
              </Button>
            }
          />
        </Card>
      </div>
      {toast && <Toast message={toast} onDismiss={() => setToast('')} />}
    </main>
  )
}
