import type { ReactNode } from 'react'

type IconProps = { size?: number }

function Svg({
  size = 22,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

export function IconPhone({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M8.2 3.8h2.1l1.3 3.2-1.7 1a12.2 12.2 0 0 0 5.1 5.1l1-1.7 3.2 1.3v2.1a1.8 1.8 0 0 1-2 1.8A16.2 16.2 0 0 1 4.4 5.8a1.8 1.8 0 0 1 1.8-2h2z" />
    </Svg>
  )
}

export function IconMic({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M6.5 11a5.5 5.5 0 0 0 11 0" />
      <path d="M12 16.5V20" />
      <path d="M8.5 20.5h7" />
    </Svg>
  )
}

export function IconMicOff({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M15 10.5V6a3 3 0 0 0-5.4-1.8" />
      <path d="M9 9.5V14a3 3 0 0 0 5.1 2.1" />
      <path d="M6.5 11a5.5 5.5 0 0 0 8.7 4.5" />
      <path d="M12 16.5V20" />
      <path d="M8.5 20.5h7" />
      <path d="M4 4l16 16" />
    </Svg>
  )
}

export function IconCamera({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3.5 8.5h-.2A1.3 1.3 0 0 0 2 9.8v7.4A1.3 1.3 0 0 0 3.3 18.5h11.4a1.3 1.3 0 0 0 1.3-1.3V9.8a1.3 1.3 0 0 0-1.3-1.3H13L11.6 6.5h-3.2L7 8.5H3.5z" />
      <circle cx="9.2" cy="13" r="2.4" />
    </Svg>
  )
}

export function IconCameraOff({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M3.5 8.5H7L8.4 6.5h2" />
      <path d="M14.8 8.5h.2a1.3 1.3 0 0 1 1.3 1.3v2.2" />
      <path d="M16.3 15.2v1.9a1.3 1.3 0 0 1-1.3 1.3H4.6" />
      <path d="M4 4l16 16" />
      <path d="M9.2 10.8a2.4 2.4 0 0 0-2.2 3.6" />
    </Svg>
  )
}

export function IconSwitchCamera({ size = 22 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M4 9a7.5 7.5 0 0 1 12.6-2.2" />
      <path d="M16.2 4.2v3.2h-3.2" />
      <path d="M20 15a7.5 7.5 0 0 1-12.6 2.2" />
      <path d="M7.8 19.8v-3.2h3.2" />
    </Svg>
  )
}

export function IconPlus({ size = 18 }: IconProps) {
  return (
    <Svg size={size}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </Svg>
  )
}

export function IconPerson({ size = 28 }: IconProps) {
  return (
    <Svg size={size}>
      <circle cx="12" cy="8" r="3.1" />
      <path d="M5.2 19.2c1.1-3.1 3.3-4.6 6.8-4.6s5.7 1.5 6.8 4.6" />
    </Svg>
  )
}
