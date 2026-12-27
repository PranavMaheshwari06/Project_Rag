import { act, cleanup, render, renderHook, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, QuoteHighlight, StatusChip, type Status } from './primitives'
import { Toast, TOAST_MS, useToast } from './Toast'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Button', () => {
  it('is a real button, type="button" unless told otherwise, primary by default', () => {
    render(<Button>Save</Button>)
    const b = screen.getByRole('button', { name: 'Save' })
    expect(b.getAttribute('type')).toBe('button')
    expect(b.className).toBe('btn btn-hl')
  })

  it('renders a router link when given `to`, with the same look', () => {
    render(
      <MemoryRouter>
        <Button to="/check" variant="ghost" small>
          Check
        </Button>
      </MemoryRouter>,
    )
    const a = screen.getByRole('link', { name: 'Check' })
    expect(a.getAttribute('href')).toBe('/check')
    expect(a.className).toBe('btn btn-ghost btn-sm')
  })

  it('has an underlined look, for links and for buttons', () => {
    render(<Button variant="link">Clear answer</Button>)
    expect(screen.getByRole('button', { name: 'Clear answer' }).className).toBe('btn-link')
  })

  it('passes clicks, type and disabled through', () => {
    const onClick = vi.fn()
    render(
      <>
        <Button onClick={onClick}>Go</Button>
        <Button type="submit" disabled>
          Send
        </Button>
      </>,
    )
    act(() => screen.getByRole('button', { name: 'Go' }).click())
    expect(onClick).toHaveBeenCalledOnce()
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement
    expect(send.type).toBe('submit')
    expect(send.disabled).toBe(true)
  })
})

describe('StatusChip', () => {
  it.each<[Status, string, string]>([
    ['meets', 'Meets', 'st st-meets m-pop'],
    ['does_not_meet', 'Does not meet', 'st st-not_met m-pop'],
    ['need_details', 'We need your details', 'st st-you m-pop'],
    ['university_decides', 'University decides', 'st st-others m-pop'],
  ])('%s shows a word, a hidden icon and its colour together', (status, word, cls) => {
    const { container } = render(<StatusChip status={status} />)
    const chip = container.firstElementChild!
    expect(chip.className).toBe(cls)
    expect(chip.textContent).toBe(word)
    expect(chip.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('pops once per verdict: a re-render keeps the node, a new verdict replaces it', () => {
    const { container, rerender } = render(<StatusChip status="need_details" />)
    const first = container.firstElementChild
    rerender(<StatusChip status="need_details" />)
    expect(container.firstElementChild).toBe(first)
    rerender(<StatusChip status="meets" />)
    expect(container.firstElementChild).not.toBe(first)
  })
})

describe('QuoteHighlight', () => {
  it('marks the official sentence with the highlighter', () => {
    render(<QuoteHighlight>Quantitative reasoning: 164</QuoteHighlight>)
    const mark = screen.getByText('Quantitative reasoning: 164')
    expect(mark.tagName).toBe('MARK')
    expect(mark.className).toBe('hl')
  })
})

describe('Toast', () => {
  it('keeps the live region in the page, shows the message, and clears it after TOAST_MS', () => {
    vi.useFakeTimers()
    function Demo() {
      const { toast, show } = useToast()
      return (
        <>
          <button type="button" onClick={() => show('Saved to your tracker on this device')}>
            Save
          </button>
          <Toast toast={toast} />
        </>
      )
    }
    render(<Demo />)
    const region = screen.getByRole('status')
    expect(region.textContent).toBe('')
    act(() => screen.getByRole('button').click())
    expect(screen.getByRole('status')).toBe(region)
    expect(region.textContent).toContain('Saved to your tracker on this device')
    act(() => vi.advanceTimersByTime(TOAST_MS))
    expect(region.textContent).toBe('')
  })

  it('restarts for the same message shown twice, and the timer starts over', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useToast())
    act(() => result.current.show('Already in your tracker'))
    const first = result.current.toast!.id
    act(() => vi.advanceTimersByTime(TOAST_MS - 100))
    act(() => result.current.show('Already in your tracker'))
    expect(result.current.toast!.id).not.toBe(first)
    act(() => vi.advanceTimersByTime(TOAST_MS - 100))
    expect(result.current.toast).not.toBeNull()
    act(() => vi.advanceTimersByTime(100))
    expect(result.current.toast).toBeNull()
  })
})
