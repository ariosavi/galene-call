import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

export default function Home() {
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  async function createRoom() {
    setLoading(true)
    try {
      const res = await fetch('/api/rooms', { method: 'POST' })
      const data = await res.json()
      navigate(data.link)
    } catch (e) {
      alert('Failed to create room')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="call-screen">
      <div className="stage">
        <p className="eyebrow">Galene Call</p>
        <h1>A private line for two people</h1>
        <p className="sub">Voice and video, with a real ring when the app is closed.</p>
        <button className="home-cta" onClick={createRoom} disabled={loading}>
          {loading ? 'Creating…' : 'Create call room'}
        </button>
      </div>
    </div>
  )
}
