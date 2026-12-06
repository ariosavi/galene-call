const COLORS = ['#1f6f54', '#1d4e89', '#6b4423', '#3e3b73', '#0f5f63', '#5c3a55']

function colorFor(name: string) {
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0
  return COLORS[hash % COLORS.length]
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) {
    const word = parts[0]
    return (word.length <= 3 ? word.slice(0, 1) : word.slice(0, 2)).toUpperCase()
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

type Props = {
  name: string
  size?: 'sm' | 'md' | 'lg'
}

export default function Avatar({ name, size = 'md' }: Props) {
  return (
    <span
      className={`avatar avatar--${size}`}
      style={{ background: colorFor(name || '?') }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  )
}
