// The report: what is left to do across all chosen programmes, then one programme at a time with every requirement, its
// sentence and its official page. It shows the engine's results and never makes one (nextSteps.ts only sorts and words
// them). Every string from the server is a text node; links come from the allow-list only (verdict.ts).
import { useId, useState, type ReactNode } from 'react'
import type { components } from '../api/schema'
import type { FieldKey } from '../check/form'
import TrustLine from '../shell/TrustLine'
import { CITIES } from '../stage/cities'
import Sight from '../stage/Sight'
import { Icon } from '../ui/icons'
import { shortProgramme, shortUniversity, type Name } from '../ui/names'
import { LinkRow, OutLink } from '../ui/parts'
import { Button, QuoteHighlight, StatusChip } from '../ui/primitives'
import { nextDate, nextSteps, readProgramme, statusOf, tally, type Entry, type Programme, type Row } from './nextSteps'
import { DAAD, HEADLINE, longDate, pageOf, TIER } from './verdict'
import './report.css'

type CheckResponse = components['schemas']['CheckResponse']
type Level = 2 | 3

type Props = {
  response: CheckResponse
  nameOf: (slug: string) => Name | undefined
  /** the form's questions without an answer: their names only, never a value */
  open: readonly FieldKey[]
  /** the level of the headings: 2 on its own page, 3 under the Check screen's "Your result" */
  level?: Level
  /** opens a question of the form; without it (the example) there are no buttons to answer */
  onGoTo?: (key: FieldKey) => void
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const joined = (l: string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`)
const sentence = (s: string) => s && `${s[0].toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}`
const tidy = (s: string) => s.replace(/>=/g, '≥').replace(/<=/g, '≤')

export default function Report({ response, nameOf, open, level = 2, onGoTo }: Props) {
  const asked = new Set(open)
  const programmes = response.results.map((r) => ({ ...readProgramme(r, asked), report: r.report }))
  const { todo, answer, self } = nextSteps(programmes)
  const [pick, setPick] = useState<string>()
  const at = programmes.find((p) => p.slug === pick) ?? programmes[0]
  if (!at) return null

  const H = `h${level}` as const, Sub = `h${level + 1}` as 'h3' | 'h4'
  const uni = (slug: string) => shortUniversity(nameOf(slug)?.university ?? slug)
  const title = (slug: string) => {
    const n = nameOf(slug)
    return n ? `${shortUniversity(n.university)}, ${shortProgramme(n.programme)}` : slug
  }
  const askedBy = (e: Entry) => {
    const slugs = new Set(e.items.map((i) => i.slug))
    // the university alone would be unclear when only one of its programmes asks
    const asker = (slug: string) =>
      programmes.every((p) => slugs.has(p.slug) || uni(p.slug) !== uni(slug)) ? uni(slug) : `${uni(slug)} (${shortProgramme(nameOf(slug)?.programme ?? slug)})`
    return programmes.length > 1 && slugs.size === programmes.length ? `all ${slugs.size} programmes` : joined([...new Set([...slugs].map(asker))])
  }
  const left = [
    todo.length && `${plural(todo.length, 'thing')} to do`,
    answer.length && `${plural(answer.length, 'question')} to answer`,
    self.length && `${plural(self.length, 'point')} to check yourself`,
  ].filter((x) => x !== 0)
  const late = programmes.filter((p) => p.rows.some((r) => r.list === 'passed' && r.c.severity === 'hard'))
  const unchecked = programmes.filter((p) => p.state !== 'checked')
  const notices = [...new Set([...response.notices, ...programmes.flatMap((p) => p.report?.notices ?? [])])]

  return (
    <div className="report">
      <div className="report-top">
        <div>
          <H className="report-sum">{left.length ? joined(left as string[]) : late.length || unchecked.length ? 'Read this first' : 'Nothing is left to do on your side'}</H>
          {late.length > 0 && <p><b>The deadline for this start has passed:</b> {joined(late.map((p) => title(p.slug)))}.</p>}
          {unchecked.length > 0 && <p><b>We have no current check for</b> {joined(unchecked.map((p) => title(p.slug)))}.</p>}
          <p>The university decides who is admitted. This report compares the profile with the published requirements.</p>
          {notices.map((n) => <p key={n}>{n}</p>)}
          <TrustLine />
        </div>
        {response.grade_estimate && <Grade grade={response.grade_estimate} heading={H} />}
      </div>

      {todo.length > 0 && (
        <Part heading={H} title="Do this first" text="What most programmes ask for comes first.">
          <ol className="report-todo">
            {todo.map((e) => (
              <li key={e.key}>
                <Sub>{e.todo}</Sub>
                <p>
                  Asked by {askedBy(e)}.
                  {e.items.every((i) => i.row.c.category === 'finance') && ' It is for the visa, not for the application.'}
                </p>
                {onGoTo && e.field && <Button variant="ghost" small onClick={() => onGoTo(e.field!)}>I have it now<span className="sr-only"> {e.name}</span></Button>}
              </li>
            ))}
          </ol>
        </Part>
      )}
      {answer.length > 0 && (
        <Part heading={H} title="Not answered yet" text="With these answers we can check the rest.">
          <ul className="report-lines">
            {answer.map((e) => (
              <li key={e.key}>
                <div><b>{e.name}</b><span>Asked by {askedBy(e)}</span></div>
                {onGoTo && <Button variant="ghost" small onClick={() => onGoTo(e.items[0].row.field!)}>Answer<span className="sr-only"> {e.name}</span></Button>}
              </li>
            ))}
          </ul>
        </Part>
      )}
      {self.length > 0 && (
        <Part heading={H} title="Check this yourself" text="Our form does not ask for these, or the answer does not settle them. Compare them with the documents.">
          <ul className="report-lines">
            {self.map((e) => <li key={e.key}><div><b>{e.name}</b><span>Asked by {askedBy(e)}</span></div></li>)}
          </ul>
        </Part>
      )}

      <section className="report-each" aria-label="Every requirement">
        <H className="report-mid">Every requirement, one programme at a time</H>
        {programmes.length > 1 && (
          <div role="group" aria-label="Programmes" className="report-pick">
            {programmes.map((p) => {
              const n = nameOf(p.slug), city = CITIES.find((c) => c.uni === n?.university)
              return (
                <button key={p.slug} type="button" aria-pressed={p === at} onClick={() => setPick(p.slug)}>
                  {city && <Sight blocks={city.blocks} />}
                  <span><b>{uni(p.slug)}</b> <span>{n ? shortProgramme(n.programme) : ''}</span> <small>{statusOf(p)[1]}</small></span>
                </button>
              )
            })}
          </div>
        )}
        {/* keyed: another programme starts with its requirements closed */}
        <One key={at.slug} p={at} name={nameOf(at.slug)} heading={Sub} onGoTo={onGoTo} />
      </section>
    </div>
  )
}

/** a heading and one sentence on the left, the list on the right */
const Part = ({ heading: H, title, text, children }: { heading: 'h2' | 'h3'; title: string; text: string; children: ReactNode }) => (
  <section className="split" aria-label={title}>
    <div className="split-head"><H>{title}</H><p>{text}</p></div>
    {children}
  </section>
)

/** Information only: the engine never decides with it; the server rounds toward the worse grade. */
function Grade({ grade: g, heading: H }: { grade: NonNullable<CheckResponse['grade_estimate']>; heading: 'h2' | 'h3' }) {
  return (
    <section className="report-grade" aria-label="German grade">
      <H>Grade on the German scale</H>
      <p className="report-number">{g.german_rounded}</p>
      <p>1.0 is the best grade, 4.0 the lowest pass.</p>
      <details>
        <summary>How we estimate it<Icon name="down" /></summary>
        <p>
          {/* read aloud, brackets and "÷" are often dropped: the spoken version keeps the grouping */}
          <span aria-hidden="true">1 + 3 × ({g.best} − {g.obtained}) ÷ ({g.best} − {g.passing}) = {g.german_rounded}</span>
          <span className="sr-only">
            1 plus 3 times the difference {g.best} minus {g.obtained}, divided by the difference {g.best} minus {g.passing}, is {g.german_rounded}
          </span>
          . Here {g.best} is the best grade and {g.passing} the lowest pass. The university’s own conversion counts.
        </p>
      </details>
    </section>
  )
}

const BLOCKS = [['admission', 'To be admitted'], ['readiness', 'To apply'], ['finance', 'Money for the visa']] as const
// what the student can act on first
const ORDER = ['todo', 'answer', 'self', 'passed', 'uni', 'have']

type OneProps = { p: Programme & { report?: CheckResponse['results'][number]['report'] }; name?: Name; heading: 'h3' | 'h4'; onGoTo?: (key: FieldKey) => void }

function One({ p, name, heading: H, onGoTo }: OneProps) {
  const id = useId()
  const Block = H === 'h3' ? 'h4' : 'h5'
  const { report, rows } = p
  const day = nextDate(rows)
  const about = <><H id={id}>{name?.university ?? p.slug}</H>{name && <p className="report-programme">{name.programme}</p>}</>
  if (p.state === 'not_covered' || !report)
    return (
      <section className="split" aria-labelledby={id}>
        <div className="split-head">{about}</div>
        <div>
          <p className="report-headline">{HEADLINE.not_covered}</p>
          <p>
            We have not checked this programme’s official pages yet, and we never borrow requirements from a similar programme. Look it up on
            the university’s own pages{DAAD && <> or in the <OutLink url={DAAD.href}>{DAAD.text}</OutLink></>}.
          </p>
        </div>
      </section>
    )
  return (
    <section className="split report-one" aria-labelledby={id}>
      <div className="split-head">
        {about}
        <p className="report-headline">{HEADLINE[report.headline] ?? HEADLINE.needs_information_or_review}</p>
        <ul className="report-count">
          {tally(rows).map(({ kind, n, words }) => <li key={words} className={`st st-${kind}`}><Icon name={kind} /><b>{n}</b> {words}</li>)}
        </ul>
        {day && <p>Apply by <b>{longDate(day)}</b></p>}
        {report.rules_stale && <p className="report-warn">The source record changed after these rules were reviewed.</p>}
        <p className="report-small">
          {report.tier && `${TIER[report.tier]} `}This is not an admission decision.
          {report.as_of && ` Checked as of ${longDate(report.as_of)}`}
          {report.as_of && report.intake && ` for the ${report.intake} semester`}
          {report.as_of && report.starting_year != null && ` ${report.starting_year}`}
          {report.as_of && '.'}
        </p>
      </div>
      <div className="report-blocks">
        {BLOCKS.map(([category, heading]) => {
          const here = rows.filter((r) => r.c.category === category).sort((a, b) => ORDER.indexOf(a.list) - ORDER.indexOf(b.list))
          return here.length > 0 && (
            <section key={category} aria-label={heading}>
              <Block>{heading}</Block>
              {here.map((r) => <Requirement key={r.c.rule_id} row={r} onGoTo={onGoTo} />)}
            </section>
          )
        })}
        {p.notApplicable.length > 0 && (
          <details className="report-row">
            <summary><b>Does not apply here ({p.notApplicable.length})</b><Icon name="down" /></summary>
            <ul className="report-na">{p.notApplicable.map((c) => <li key={c.rule_id}>{tidy(c.label)}</li>)}</ul>
          </details>
        )}
      </div>
    </section>
  )
}

const SEVERITY = { hard: '', soft: ' (preferred, not required)', info: ' (for information)' } as const

function Requirement({ row: { c, at, name, note, field }, onGoTo }: { row: Row; onGoTo?: (key: FieldKey) => void }) {
  // two sources can share a page: one link each
  const pages = [...new Map(c.citations.flatMap((q) => pageOf(q.doc_id) ?? []).map((p) => [p.href, { url: p.href, text: p.text }])).values()]
  return (
    <details className="report-row">
      <summary>
        <b>{tidy(name)}</b>
        <StatusChip status={at.status} label={at.label} still />
        <Icon name="down" />
      </summary>
      <div>
        <dl>
          {(name !== c.label || c.severity !== 'hard') && <div><dt>They ask for</dt><dd>{tidy(c.label)}{SEVERITY[c.severity]}</dd></div>}
          {note && <div><dt>Result</dt><dd>{sentence(note)}</dd></div>}
        </dl>
        {field && onGoTo && <Button variant="ghost" small onClick={() => onGoTo(field)}>Answer this now<span className="sr-only">: {name}</span></Button>}
        {c.citations.length > 0 && <p className="report-small">{c.citations.length > 1 ? 'The official sentences' : 'The official sentence'}</p>}
        {c.citations.map((q, i) => <blockquote key={i}><QuoteHighlight>{q.quote}</QuoteHighlight></blockquote>)}
        <LinkRow links={pages} />
      </div>
    </details>
  )
}
