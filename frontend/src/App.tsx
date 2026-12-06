import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Contacts from './pages/Contacts'
import Room from './pages/Room'
import DisplayNameProvider from './profile/DisplayNameProvider'
import InstallPrompt from './pwa/InstallPrompt'
import AppHeartbeat from './presence/AppHeartbeat'
import { PushBridge } from './push/PushBridge'

const Preview = lazy(() => import('./pages/Preview'))

export default function App() {
  return (
    <BrowserRouter>
      <DisplayNameProvider>
        <AppHeartbeat />
        <PushBridge />
        <InstallPrompt />
        <Routes>
        <Route path="/" element={<Contacts />} />
        <Route path="/c/:code" element={<Room />} />
        <Route path="/room/:roomId" element={<Room />} />
        <Route
          path="/preview/:state?"
          element={
            <Suspense fallback={<div className="screen screen--center"><p className="eyebrow">Loading…</p></div>}>
              <Preview />
            </Suspense>
          }
        />
        </Routes>
      </DisplayNameProvider>
    </BrowserRouter>
  )
}
