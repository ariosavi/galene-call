import { BrowserRouter, Routes, Route } from 'react-router-dom'
import Contacts from './pages/Contacts'
import Room from './pages/Room'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Contacts />} />
        <Route path="/c/:code" element={<Room />} />
        <Route path="/room/:roomId" element={<Room />} />
      </Routes>
    </BrowserRouter>
  )
}
