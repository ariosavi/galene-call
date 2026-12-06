import { useEffect } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import Room from './pages/Room'
<<<<<<< HEAD
import { PushBridge } from './push/PushBridge'
=======
import { unlockCallAudio } from './lib/ring'
>>>>>>> origin/cursor/fix-call-media-and-ring-12bc

export default function App() {
  useEffect(() => {
    const unlock = () => unlockCallAudio()
    window.addEventListener('pointerdown', unlock)
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  return (
    <BrowserRouter>
      <PushBridge />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/c/:code" element={<Room />} />
        <Route path="/room/:roomId" element={<Room />} />
      </Routes>
    </BrowserRouter>
  )
}
