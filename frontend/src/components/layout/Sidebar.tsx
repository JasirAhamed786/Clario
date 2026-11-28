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
  ShoppingBag,
  Sparkles,
} from 'lucide-react'
import { cn, Tooltip } from '../ui'
import { useDomain } from '../../context/DomainContext'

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
  const { domain } = useDomain()
  const brand = domain?.company_profile.brand ?? 'ShopNest'
  const plan = domain?.company_profile.membership.name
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
      'group relative flex h-9 items-center gap-3 rounded-full px-3 text-sm font-medium transition-colors',
      isActive
        ? 'bg-sidebar-active text-sidebar-text shadow-[inset_0_0_0_1px_rgb(var(--c-sidebar-border))]'
        : 'text-sidebar-muted hover:bg-sidebar-active/60 hover:text-sidebar-text',
      collapsed && 'justify-center px-0',
    )

  const renderLink = (to: string, label: string, Icon: React.ElementType, end = false) => {
    const link = (
      <NavLink to={to} end={end} className={linkCls} aria-label={collapsed ? label : undefined}>
        {({ isActive }: { isActive: boolean }) => (
          <>
            {isActive && (
              <span className="absolute -left-3 top-1.5 h-6 w-1 rounded-r-full bg-accent" aria-hidden />
            )}
            <Icon className={cn('h-4 w-4 shrink-0', isActive && 'text-accent')} aria-hidden />
            {!collapsed && <span className="truncate">{label}</span>}
          </>
        )}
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
        'sticky top-0 flex h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200',
        collapsed ? 'w-[68px]' : 'w-60',
      )}
      aria-label="Primary"
    >
      <div className={cn('flex h-16 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-accent text-primary-fg shadow-raised">
          <Sparkles className="h-4 w-4" aria-hidden />
        </span>
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <p className="font-display text-base font-semibold text-sidebar-text">Clario</p>
            <p className="truncate text-[11px] text-sidebar-muted">E-commerce Support Copilot</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
        <div>{renderLink('/', 'Home', Home, true)}</div>
        {GROUPS.map((g) => (
          <div key={g.label}>
            {!collapsed ? (
              <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">{g.label}</p>
            ) : (
              <div className="mx-auto mb-2 h-px w-6 bg-sidebar-border" aria-hidden />
            )}
            <ul className="space-y-0.5">
              {g.items.map((it) => (
                <li key={it.to}>{renderLink(it.to, it.label, it.icon)}</li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-2 p-3">
        {/* Store card */}
        {collapsed ? (
          <Tooltip content={`Supporting ${brand}`} side="right">
            <span
              tabIndex={0}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-primary-fg outline-none"
              aria-label={`Supporting store: ${brand}`}
            >
              <ShoppingBag className="h-4 w-4" aria-hidden />
            </span>
          </Tooltip>
        ) : (
          <div className="flex items-center gap-3 rounded-xl border border-sidebar-border bg-sidebar-active/70 p-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent text-primary-fg">
              <ShoppingBag className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] text-sidebar-muted">Store</p>
              <p className="truncate text-sm font-semibold text-sidebar-text">{brand}</p>
            </div>
            {plan && (
              <span className="ml-auto shrink-0 rounded-full border border-sidebar-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-sidebar-text">
                Plus
              </span>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          className={cn(
            'flex h-9 w-full items-center gap-2 rounded-full px-3 text-sm text-sidebar-muted hover:bg-sidebar-active/60 hover:text-sidebar-text',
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
