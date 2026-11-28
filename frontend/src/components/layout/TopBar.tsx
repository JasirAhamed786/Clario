import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileText, LogOut, Moon, Plus, Sun } from 'lucide-react'
import { Badge, Button, Modal, useToast } from '../ui'
import { useSession } from '../../context/SessionContext'
import { generateReport } from '../../services/api'
import { shortId } from '../../lib/format'
import type { Theme } from '../../lib/theme'

export default function TopBar({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  const session = useSession()
  const navigate = useNavigate()
  const toast = useToast()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [generating, setGenerating] = useState(false)

  const hasMessages = session.messages.length > 0

  const endWithReport = async () => {
    if (!session.sessionId) return
    const id = session.sessionId
    setGenerating(true)
    try {
      await generateReport(id)
      toast.success('Report generated', `Session ${shortId(id)} has been summarised.`)
      session.endSession()
      setConfirmOpen(false)
      navigate(`/reports?session=${id}`)
    } catch (e) {
      toast.error('Could not generate the report', e instanceof Error ? e.message : undefined)
    } finally {
      setGenerating(false)
    }
  }

  const endOnly = () => {
    session.endSession()
    setConfirmOpen(false)
    toast.info('Session ended')
    navigate('/session')
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-surface/90 px-6 backdrop-blur">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {session.restoring ? (
          <span className="text-sm text-ink-subtle">Restoring session…</span>
        ) : session.isSessionActive ? (
          <>
            <span className="relative flex h-2.5 w-2.5" aria-hidden>
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success/50 motion-reduce:hidden" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-success" />
            </span>
            <span className="text-sm text-ink-muted">Active session</span>
            <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs text-ink" title={session.sessionId ?? ''}>
              {shortId(session.sessionId)}
            </code>
            <Badge tone="primary">{session.sessionMode}</Badge>
            {session.scenario && (
              <span className="hidden truncate text-sm text-ink-muted lg:inline" title={session.scenario}>
                {session.scenario}
              </span>
            )}
          </>
        ) : (
          <span className="text-sm text-ink-subtle">No active session</span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {session.isSessionActive ? (
          <Button variant="secondary" size="sm" icon={<LogOut className="h-3.5 w-3.5" aria-hidden />} onClick={() => setConfirmOpen(true)}>
            End session
          </Button>
        ) : (
          <Button size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={() => navigate('/session')}>
            New session
          </Button>
        )}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-muted hover:text-ink"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
        </button>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => !generating && setConfirmOpen(false)}
        title="End this session?"
        description={
          hasMessages
            ? 'Generate a QA report first so this conversation appears in Reports and Analytics.'
            : 'This session has no messages yet, so there is nothing to report on.'
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)} disabled={generating}>
              Cancel
            </Button>
            <Button variant="secondary" onClick={endOnly} disabled={generating}>
              End without report
            </Button>
            {hasMessages && (
              <Button loading={generating} icon={<FileText className="h-4 w-4" aria-hidden />} onClick={endWithReport}>
                Generate report &amp; end
              </Button>
            )}
          </>
        }
      />
    </header>
  )
}
