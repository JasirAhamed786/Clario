import React, { Suspense, lazy } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import Sidebar from './components/layout/Sidebar'
import TopBar from './components/layout/TopBar'
import { Skeleton, ToastProvider } from './components/ui'
import { SessionProvider } from './context/SessionContext'
import { DomainProvider } from './context/DomainContext'
import { useTheme } from './lib/theme'

import Home from './pages/Home'
import SessionConfig from './pages/SessionConfig'
import KnowledgeBaseUpload from './pages/KnowledgeBaseUpload'
import LiveConsole from './pages/LiveConsole'
import CoachingFeed from './pages/CoachingFeed'
import EscalationAlerts from './pages/EscalationAlerts'
// recharts-heavy pages are code-split
const Reports = lazy(() => import('./pages/Reports'))
const Analytics = lazy(() => import('./pages/Analytics'))

export default function App() {
  const location = useLocation()
  const [theme, toggleTheme] = useTheme()
  const reduce = useReducedMotion()

  return (
    <ToastProvider>
      <DomainProvider>
        <SessionProvider>
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-overlay"
          >
            Skip to content
          </a>
          <div className="flex min-h-screen min-w-[1024px] bg-canvas">
            <Sidebar />
            <div className="flex min-w-0 flex-1 flex-col">
              <TopBar theme={theme} onToggleTheme={toggleTheme} />
              <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-6 py-6 lg:px-8">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={location.pathname}
                    initial={reduce ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduce ? undefined : { opacity: 0 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                  >
                    <Suspense fallback={<Skeleton className="h-96" />}>
                    <Routes location={location}>
                      <Route path="/" element={<Home />} />
                      <Route path="/session" element={<SessionConfig />} />
                      <Route path="/knowledge" element={<KnowledgeBaseUpload />} />
                      <Route path="/console" element={<LiveConsole />} />
                      <Route path="/coaching" element={<CoachingFeed />} />
                      <Route path="/escalation" element={<EscalationAlerts />} />
                      <Route path="/reports" element={<Reports />} />
                      <Route path="/analytics" element={<Analytics />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                    </Suspense>
                  </motion.div>
                </AnimatePresence>
              </main>
            </div>
          </div>
        </SessionProvider>
      </DomainProvider>
    </ToastProvider>
  )
}
