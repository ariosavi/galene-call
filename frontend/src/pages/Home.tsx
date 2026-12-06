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
      alert('Could not create the call')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="container">
      <h1>Galene Call</h1>
      <p>1-to-1 voice and video calls with real Web Push ringing.</p>
      <button onClick={createRoom} disabled={loading}>
        {loading ? 'Creating...' : 'New call'}
      </button>
    </div>
  )
}
