import { IconPhone } from './icons'

type Props = {
  title: string
  message: string
  actionLabel?: string
  tone?: 'ended' | 'error'
  onDone: () => void
}

export default function EndedScreen({
  title,
  message,
  actionLabel = 'OK',
  tone = 'ended',
  onDone,
}: Props) {
  return (
    <div className="screen">
      <main className="screen__main">
        <div className="identity">
          <span className={`ended-mark ended-mark--${tone}`} aria-hidden="true">
            <span className="icon-end">
              <IconPhone size={28} />
            </span>
          </span>
          <h1 className="identity__name">{title}</h1>
          <p className="lede" role="status">
            {message}
          </p>
        </div>
      </main>
      <div className="screen__actions">
        <button type="button" className="btn btn--primary" onClick={onDone}>
          {actionLabel}
        </button>
      </div>
    </div>
  )
}
