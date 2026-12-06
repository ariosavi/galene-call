import { IconPhone } from './icons'

type Props = {
  asHeading?: boolean
  subtitle?: string
}

export default function Brand({ asHeading = false, subtitle }: Props) {
  const Title = asHeading ? 'h1' : 'p'
  return (
    <div className="brand">
      <span className="brand__mark" aria-hidden="true">
        <IconPhone size={20} />
      </span>
      <div className="brand__text">
        <Title className="brand__name">Galene Call</Title>
        {subtitle ? <p className="brand__tag">{subtitle}</p> : null}
      </div>
    </div>
  )
}
