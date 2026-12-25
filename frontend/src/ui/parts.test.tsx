import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import tokens from '../design/tokens.css?raw'
import { Plank } from './icons'
import { AnswerSheet, Choices, Field, LinkRow } from './parts'
import { QuoteHighlight } from './primitives'

afterEach(cleanup)

// text that would run if anything here were parsed as HTML
const HOSTILE = '<img src=x onerror=alert(1)>'

describe('Field', () => {
  const field = (props: Partial<Parameters<typeof Field>[0]> = {}) =>
    render(
      <Field id="grade" label="Your grade" answered={false} {...props}>
        {(input) => <input {...input} />}
      </Field>,
    )

  it('an open question is dashed and says so; an answered one does not', () => {
    const { container, unmount } = field()
    expect(screen.getByLabelText(/Your grade/)).toBeTruthy()
    expect(screen.getByText('Not answered yet')).toBeTruthy()
    expect(container.querySelector('.q.is-open')).toBeTruthy()
    unmount()
    const again = field({ answered: true })
    expect(screen.queryByText('Not answered yet')).toBeNull()
    expect(again.container.querySelector('.q.is-open')).toBeNull()
  })

  it('ties the hint and the error to the input', () => {
    field({ hint: 'As on your transcript.', error: 'Enter a number.' })
    const input = screen.getByRole('textbox')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const said = input.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent)
    expect(said).toEqual(['As on your transcript.', 'Enter a number.'])
    expect(screen.getByRole('alert').textContent).toBe('Enter a number.')
  })

  it('has no broken references without a hint or an error', () => {
    field()
    expect(screen.getByRole('textbox').hasAttribute('aria-describedby')).toBe(false)
    expect(screen.getByRole('textbox').hasAttribute('aria-invalid')).toBe(false)
  })
})

describe('Choices', () => {
  function Demo({ start = '' }) {
    const [value, setValue] = useState(start)
    return <Choices id="gre" label="GRE" options={[['taken', 'I took it'], ['none', 'I have none']]} value={value} onChange={setValue} />
  }
  const checked = () => screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked).map((r) => (r as HTMLInputElement).value)

  it('starts with nothing chosen, and says so', () => {
    render(<Demo />)
    expect(checked()).toEqual([])
    expect(screen.getByRole('group', { name: /GRE.*Not answered yet/ })).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('"I have none" is an answer; "Clear answer" opens the question again and keeps the focus in it', () => {
    render(<Demo />)
    fireEvent.click(screen.getByRole('radio', { name: 'I have none' }))
    expect(checked()).toEqual(['none'])
    expect(screen.queryByText('Not answered yet')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Clear answer' }))
    expect(checked()).toEqual([])
    expect(screen.getByText('Not answered yet')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getAllByRole('radio')[0])
  })
})

describe('AnswerSheet', () => {
  it('shows question, answer, quote and sources, and typed HTML stays text', () => {
    const { container } = render(
      <AnswerSheet question={HOSTILE} sources={<p>{HOSTILE}</p>}>
        <p>{HOSTILE}</p>
        <QuoteHighlight>{HOSTILE}</QuoteHighlight>
      </AnswerSheet>,
    )
    expect(screen.getAllByText(HOSTILE)).toHaveLength(4)
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sources' })).toBeTruthy()
  })

  it('has no sources area without sources', () => {
    render(<AnswerSheet question="Q">A</AnswerSheet>)
    expect(screen.queryByRole('heading', { name: 'Sources' })).toBeNull()
  })
})

describe('LinkRow', () => {
  it('links to a registered host only; any other address is plain text', () => {
    const bad = ['javascript:alert(1)', 'http://www.tum.de/', 'https://evil.example/', 'https://www.tum.de@evil.example/']
    const { container } = render(
      <LinkRow links={[{ url: 'https://www.tum.de/en/', text: 'TUM' }, ...bad.map((url) => ({ url, text: `${url} ${HOSTILE}` }))]} />,
    )
    const links = screen.getAllByRole('link')
    expect(links.map((a) => [a.getAttribute('href'), a.getAttribute('rel')])).toEqual([['https://www.tum.de/en/', 'noopener noreferrer']])
    for (const url of bad) expect(screen.getByText(`${url} ${HOSTILE}`).tagName).toBe('SPAN')
    expect(container.querySelector('img')).toBeNull()
  })
})

it.each(['meets', 'not_met', 'you', 'others'] as const)('the %s plank is decorative and coloured from tokens only', (kind) => {
  const { container } = render(<Plank kind={kind} />)
  expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
  const styles = [...container.querySelectorAll('path')].map((p) => p.getAttribute('style'))
  expect(styles.length).toBeGreaterThan(2)
  for (const s of styles) {
    const names = [...s!.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) expect(tokens).toContain(`  ${name}: `)
  }
})
