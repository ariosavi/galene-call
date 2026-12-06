import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import Room from './pages/Room'

const Preview = lazy(() => import('./pages/Preview'))

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/c/:code" element={<Room />} />
        <Route
          path="/preview/:state?"
          element={
            <Suspense fallback={<div className="screen screen--center"><p className="eyebrow">Loading…</p></div>}>
              <Preview />
            </Suspense>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
