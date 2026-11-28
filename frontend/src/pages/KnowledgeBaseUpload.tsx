import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, CheckCircle2, FileText, Loader2, RefreshCw, UploadCloud, XCircle } from 'lucide-react'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Meter,
  PageHeader,
  Skeleton,
  cn,
  useToast,
} from '../components/ui'
import { getKnowledgeDocuments, uploadKnowledgeBase, type KnowledgeDocument } from '../services/api'
import { useBrand } from '../context/DomainContext'
import { formatDate } from '../lib/format'

const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = ['.pdf', '.txt', '.md']

type ItemStatus = 'queued' | 'uploading' | 'done' | 'error'
interface QueueItem {
  id: string
  file: File
  status: ItemStatus
  message?: string
}

export default function KnowledgeBaseUpload() {
  const brand = useBrand()
  const toast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)

  const [docs, setDocs] = useState<KnowledgeDocument[] | null>(null)
  const [totalChunks, setTotalChunks] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [dragOver, setDragOver] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadDocs = useCallback(() => {
    setLoadError(null)
    setDocs(null)
    getKnowledgeDocuments()
      .then((r) => {
        setDocs(r.documents)
        setTotalChunks(r.total_chunks_in_collection)
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : 'Could not load documents'))
  }, [])
  useEffect(loadDocs, [loadDocs])

  const addFiles = (files: FileList | File[]) => {
    const items: QueueItem[] = Array.from(files).map((file) => {
      const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      let message: string | undefined
      if (!ACCEPT.includes(ext)) message = 'Unsupported type (use PDF, TXT or MD)'
      else if (file.size > MAX_BYTES) message = 'Larger than the 10 MB limit'
      return { id: `${file.name}-${file.size}-${Math.random()}`, file, status: message ? 'error' : 'queued', message }
    })
    setQueue((q) => [...q, ...items])
  }

  const uploadAll = async () => {
    const pending = queue.filter((q) => q.status === 'queued')
    if (!pending.length) return
    setBusy(true)
    let ok = 0
    for (const item of pending) {
      setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'uploading' } : x)))
      try {
        const res = await uploadKnowledgeBase(item.file)
        ok++
        setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'done', message: `${res.chunk_count} chunks indexed` } : x)))
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Upload failed'
        setQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'error', message: msg } : x)))
        toast.error(`Failed: ${item.file.name}`, msg)
      }
    }
    setBusy(false)
    if (ok) toast.success(`${ok} document${ok > 1 ? 's' : ''} added`, `Now available to the ${brand} copilot.`)
    loadDocs()
  }

  const finished = queue.filter((q) => q.status === 'done' || q.status === 'error').length
  const queued = queue.filter((q) => q.status === 'queued').length
  const progress = queue.length ? (finished / queue.length) * 100 : 0

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<BookOpen className="h-5 w-5" />}
        tone="blue"
        eyebrow="Setup"
        title="Knowledge base"
        description={`The ${brand} policy pack is seeded automatically. Add more ${brand} SOPs here; Clario retrieves them when coaching agents.`}
        actions={
          <Button variant="secondary" icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={loadDocs}>
            Refresh
          </Button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-2">
          <CardHeader icon={<UploadCloud className="h-4 w-4" aria-hidden />} tone="violet" title="Add documents" description="PDF, TXT or Markdown · up to 10 MB each" />
          <div className="space-y-4 p-5">
            <div
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault()
                setDragOver(false)
                if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files)
              }}
              className={cn(
                'flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors',
                dragOver ? 'border-primary bg-primary-soft' : 'border-line-strong bg-surface-muted/50',
              )}
            >
              <UploadCloud className="h-8 w-8 text-ink-subtle" aria-hidden />
              <p className="mt-3 text-sm font-medium text-ink">Drag & drop files here</p>
              <p className="mt-1 text-xs text-ink-subtle">or</p>
              <Button variant="secondary" size="sm" className="mt-2" onClick={() => inputRef.current?.click()}>
                Browse files
              </Button>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={ACCEPT.join(',')}
                className="sr-only"
                aria-label="Choose knowledge base files"
                onChange={(e) => {
                  if (e.target.files) addFiles(e.target.files)
                  e.target.value = ''
                }}
              />
            </div>

            {queue.length > 0 && (
              <>
                <Meter value={progress} label={`${finished} of ${queue.length} processed`} tone="primary" showValue={false} />
                <ul className="max-h-64 space-y-2 overflow-y-auto">
                  {queue.map((q) => (
                    <li key={q.id} className="flex items-center gap-3 rounded-lg border border-line px-3 py-2">
                      {q.status === 'uploading' ? (
                        <Loader2 className="h-4 w-4 animate-spin text-primary-text" aria-label="Uploading" />
                      ) : q.status === 'done' ? (
                        <CheckCircle2 className="h-4 w-4 text-success" aria-label="Uploaded" />
                      ) : q.status === 'error' ? (
                        <XCircle className="h-4 w-4 text-danger" aria-label="Failed" />
                      ) : (
                        <FileText className="h-4 w-4 text-ink-subtle" aria-label="Queued" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-ink">{q.file.name}</p>
                        <p className={cn('text-xs', q.status === 'error' ? 'text-danger-text' : 'text-ink-subtle')}>
                          {q.message ?? `${(q.file.size / 1024).toFixed(0)} KB · ${q.status}`}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2">
                  <Button onClick={uploadAll} loading={busy} disabled={!queued} className="flex-1">
                    Upload {queued || ''} file{queued === 1 ? '' : 's'}
                  </Button>
                  <Button variant="ghost" onClick={() => setQueue([])} disabled={busy}>
                    Clear
                  </Button>
                </div>
              </>
            )}
          </div>
        </Card>

        <Card className="xl:col-span-3">
          <CardHeader
            icon={<BookOpen className="h-4 w-4" aria-hidden />}
            tone="blue"
            title="Documents"
            description={docs ? `${docs.length} documents · ${totalChunks} chunks indexed` : 'Loading…'}
          />
          <div className="p-5">
            {loadError ? (
              <ErrorState title="Could not load documents" message={loadError} onRetry={loadDocs} />
            ) : !docs ? (
              <div className="space-y-2">
                {Array.from({ length: 6 }).map((_, i) => (
                  <Skeleton key={i} className="h-11" />
                ))}
              </div>
            ) : docs.length === 0 ? (
              <EmptyState
                illustration="docs"
                tone="blue"
                title="No documents yet"
                description={`Restart the backend to auto-seed the ${brand} pack, or run "python -m scripts.seed_ecommerce_kb" from backend/.`}
              />
            ) : (
              <div className="overflow-hidden rounded-lg border border-line">
                <table className="w-full text-sm">
                  <thead className="bg-surface-muted text-left text-xs uppercase tracking-wide text-ink-subtle">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-semibold">File</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Source</th>
                      <th scope="col" className="px-4 py-2.5 text-right font-semibold">Chunks</th>
                      <th scope="col" className="px-4 py-2.5 font-semibold">Added</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {docs.map((d) => (
                      <tr key={d.filename} className="hover:bg-surface-muted/60">
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-2 text-ink">
                            <FileText className="h-4 w-4 shrink-0 text-ink-subtle" aria-hidden />
                            <span className="truncate">{d.filename}</span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          {d.source === 'shopnest_pack' ? <Badge tone="primary">{brand} pack</Badge> : <Badge>Upload</Badge>}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-ink">{d.chunk_count}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-ink-muted">{formatDate(d.upload_date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  )
}
