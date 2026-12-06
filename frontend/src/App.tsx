import { useEffect } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import Room from './pages/Room'
import { unlockCallAudio } from './lib/ring'

export default function App() {
  useEffect(() => {
    const unlock = () => unlockCallAudio()
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/c/:code" element={<Room />} />
      </Routes>
    </BrowserRouter>
  )
}
