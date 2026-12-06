import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Home from './pages/Home'
import Room from './pages/Room'
import { PushBridge } from './push/PushBridge'

export default function App() {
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
