import React, { useEffect, useState } from 'react'
import { NavLink } from 'react-router-dom'
import {
  BarChart3,
  BookOpen,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  Home,
  Lightbulb,
  MessagesSquare,
  PlusCircle,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { cn, Tooltip } from '../ui'
import { useBrand } from '../../context/DomainContext'

const GROUPS: Array<{ label: string; items: Array<{ to: string; label: string; icon: React.ElementType }> }> = [
  {
    label: 'Workspace',
    items: [
      { to: '/console', label: 'Console', icon: MessagesSquare },
      { to: '/coaching', label: 'Coaching', icon: Lightbulb },
      { to: '/escalation', label: 'Escalations', icon: ShieldAlert },
    ],
  },
  {
    label: 'Insights',
    items: [
      { to: '/reports', label: 'Reports', icon: FileText },
      { to: '/analytics', label: 'Analytics', icon: BarChart3 },
    ],
  },
  {
    label: 'Setup',
    items: [
      { to: '/session', label: 'New Session', icon: PlusCircle },
      { to: '/knowledge', label: 'Knowledge Base', icon: BookOpen },
    ],
  },
]

const KEY = 'clario-sidebar-collapsed'

export default function Sidebar() {
  const brand = useBrand()
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(KEY) === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(KEY, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [collapsed])

  const linkCls = ({ isActive }: { isActive: boolean }) =>
    cn(
      'group flex h-9 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors',
      isActive ? 'bg-primary-soft text-primary-text' : 'text-ink-muted hover:bg-surface-muted hover:text-ink',
      collapsed && 'justify-center px-0',
    )

  const renderLink = (to: string, label: string, Icon: React.ElementType, end = false) => {
    const link = (
      <NavLink to={to} end={end} className={linkCls} aria-label={collapsed ? label : undefined}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        {!collapsed && <span className="truncate">{label}</span>}
      </NavLink>
    )
    return collapsed ? (
      <Tooltip content={label} side="right">
        {link}
      </Tooltip>
    ) : (
      link
    )
  }

  return (
    <aside
      className={cn(
        'sticky top-0 flex h-screen shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200',
        collapsed ? 'w-16' : 'w-60',
      )}
      aria-label="Primary"
    >
      <div className={cn('flex h-16 items-center gap-2.5 border-b border-line px-4', collapsed && 'justify-center px-0')}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-fg">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="font-display text-base font-semibold text-ink">Clario</p>
            <p className="truncate text-[11px] text-ink-subtle">E-commerce Support Copilot</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        <div>{renderLink('/', 'Home', Home, true)}</div>
        {GROUPS.map((g) => (
          <div key={g.label}>
            {!collapsed ? (
              <p className="mb-1.5 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">{g.label}</p>
            ) : (
              <div className="mx-auto mb-2 h-px w-6 bg-line" aria-hidden />
            )}
            <ul className="space-y-0.5">
              {g.items.map((it) => (
                <li key={it.to}>{renderLink(it.to, it.label, it.icon)}</li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-line p-3">
        {!collapsed && (
          <div className="mb-2 rounded-lg bg-surface-muted px-3 py-2">
            <p className="text-[11px] text-ink-subtle">Supporting store</p>
            <p className="text-sm font-semibold text-ink">{brand}</p>
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-sm text-ink-muted hover:bg-surface-muted hover:text-ink',
            collapsed && 'justify-center px-0',
          )}
        >
          {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden /> : <ChevronsLeft className="h-4 w-4" aria-hidden />}
          {!collapsed && 'Collapse'}
        </button>
      </div>
    </aside>
  )
}
