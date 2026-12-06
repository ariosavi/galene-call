/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CallControls from './CallControls'

function renderControls(overrides: Partial<Parameters<typeof CallControls>[0]> = {}) {
  const props = {
    muted: false,
    cameraOn: true,
    onToggleMute: vi.fn(),
    onToggleCamera: vi.fn(),
    onHangUp: vi.fn(),
    ...overrides,
  }
  render(<CallControls {...props} />)
  return props
}

function keydown(key: string, init: KeyboardEventInit = {}) {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
  })
}

describe('CallControls keyboard shortcuts', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('shows shortcut labels and documents them for assistive tech', () => {
    renderControls()
    expect(screen.getByRole('button', { name: 'Mute microphone' }).getAttribute('aria-keyshortcuts')).toBe('M')
    expect(screen.getByRole('button', { name: 'Turn camera off' }).getAttribute('aria-keyshortcuts')).toBe('V')
    expect(screen.getByRole('button', { name: 'End call' }).getAttribute('title')).toMatch(/Escape twice/i)
    expect(document.getElementById('call-shortcut-help')?.textContent).toMatch(/Escape twice/)
  })

  it('toggles mute and camera from M and V without hanging up', () => {
    const props = renderControls()
    keydown('m')
    keydown('V')
    expect(props.onToggleMute).toHaveBeenCalledTimes(1)
    expect(props.onToggleCamera).toHaveBeenCalledTimes(1)
    expect(props.onHangUp).not.toHaveBeenCalled()
  })

  it('ends the call only after a second Escape', () => {
    const props = renderControls()
    keydown('Escape')
    expect(props.onHangUp).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Press Escape again to end the call' })).toBeTruthy()
    keydown('Escape')
    expect(props.onHangUp).toHaveBeenCalledTimes(1)
  })

  it('still ends immediately from a click', () => {
    const props = renderControls()
    fireEvent.click(screen.getByRole('button', { name: 'End call' }))
    expect(props.onHangUp).toHaveBeenCalledTimes(1)
  })

  it('ignores a held Escape and shortcuts while typing or a dialog is open', () => {
    const props = renderControls()
    keydown('Escape', { repeat: true })
    expect(screen.queryByRole('button', { name: 'Press Escape again to end the call' })).toBeNull()

    const field = document.createElement('input')
    document.body.appendChild(field)
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    expect(props.onToggleMute).not.toHaveBeenCalled()
    field.remove()

    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    keydown('v')
    keydown('Escape')
    expect(props.onToggleCamera).not.toHaveBeenCalled()
    expect(props.onHangUp).not.toHaveBeenCalled()
    dialog.remove()
  })

  it('disarms end confirmation after a short pause', () => {
    vi.useFakeTimers()
    const props = renderControls()
    keydown('Escape')
    expect(screen.getByRole('button', { name: 'Press Escape again to end the call' })).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(2500)
    })
    expect(screen.getByRole('button', { name: 'End call' })).toBeTruthy()
    keydown('Escape')
    expect(props.onHangUp).not.toHaveBeenCalled()
  })
})
