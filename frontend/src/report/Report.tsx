// The report (canvas board "Report", wireframes section 2): one programme at a time, its headline and count, then the
// criteria in three blocks (to be admitted, to apply, money for the visa), each in the order the student can act on
// them (D3 section 4). Every string from the server is a text node; links come from the allow-list only (verdict.ts).
import { useId, useState } from 'react'
import type { components } from '../api/schema'
import type { FieldKey } from '../check/form'
import TrustLine from '../shell/TrustLine'
import { Button, Card, Eyebrow, Pill, QuoteHighlight, StatusChip, type Status } from '../ui/primitives'
import { BLOCK_HEADLINE, DAAD, fieldOf, GROUPS, HEADLINE, longDate, pageOf, place, SEVERITY, TIER, type Group, type Placed } from './verdict'
import './report.css'

type CheckResponse = components['schemas']['CheckResponse']
type Result = CheckResponse['results'][number]
type Criterion = NonNullable<Result['report']>['criteria'][number]
type Name = { university: string; programme: string }
type Level = 2 | 3

type Props = {
  response: CheckResponse
  nameOf: (slug: string) => Name | undefined
  /** the level of each programme's heading: 2 on its own page, 3 under the Check screen's "Your result" */
  level?: Level
  /** opens the form box that answers a missing fact; without it (the example) there is no "Go to field" */
  onGoTo?: (key: FieldKey) => void
  /** shown without motion: not the answer to something the student just did (a report restored on reload) */
  still?: boolean
}

export default function Report({ response, nameOf, level = 2, onGoTo, still = false }: Props) {
  const [pick, setPick] = useState<string>()
  const current = response.results.find((r) => r.slug === pick) ?? response.results[0]
  const label = (r: Result) => {
    const n = nameOf(r.slug)
    return n ? `${n.university} · ${n.programme}` : r.slug
  }
  if (!current) return null
  const g = response.grade_estimate
  return (
    <div className="report">
      {/* information only: the engine never decides with it; the server rounds toward the worse grade */}
      {g && (
        <p className="report-muted report-estimate">
          Your grade on the German scale: about {g.german_rounded}{' '}
          {/* read aloud, brackets and "/" are often dropped: the spoken version keeps the grouping */}
          <span aria-hidden="true">(estimate: 1 + 3 × ({g.best} − {g.obtained}) / ({g.best} − {g.passing})).</span>
          <span className="sr-only">
            (estimate: 1 plus 3 times the difference {g.best} minus {g.obtained}, divided by the difference {g.best} minus {g.passing}).
          </span>{' '}
          The university’s own conversion counts.
        </p>
      )}
      {response.results.length > 1 && (
        <div role="group" aria-label="Programmes" className="report-switch">
          {response.results.map((r) => (
            <Button key={r.slug} variant="ghost" small aria-pressed={r === current} onClick={() => setPick(r.slug)}>
              {label(r)}
            </Button>
          ))}
        </div>
      )}
      {/* keyed: another programme starts with its own filter and closed sentences */}
      <Programme key={current.slug} result={current} name={nameOf(current.slug)} level={level} onGoTo={onGoTo} still={still} />
    </div>
  )
}

const BLOCKS = [
  ['admission', 'To be admitted', 'What the university looks for in your background'],
  ['readiness', 'To apply', 'Documents and dates for the application itself'],
  ['finance', 'Money for the visa', 'Proof of funds for the student visa'],
] as const
const ORDER = Object.fromEntries(GROUPS.map((g, i) => [g.id, i])) as Record<Group, number>
const DOT: Record<Group, Status> = {
  not_met: 'does_not_meet', you: 'need_details', others: 'university_decides', review: 'need_details', not_published: 'university_decides', meets: 'meets',
}
type Row = { c: Criterion; at: Placed; i: number }

type ProgrammeProps = { result: Result; name?: Name; level: Level; onGoTo?: (key: FieldKey) => void; still: boolean }

function Programme({ result, name, level, onGoTo, still }: ProgrammeProps) {
  const Title = `h${level}` as const
  const Sub = `h${level + 1}` as 'h3' | 'h4'
  const id = useId()
  const [filter, setFilter] = useState<Group | 'all'>('all')
  const report = result.report
  const title = name?.programme ?? result.slug

  if (result.status === 'not_covered' || !report)
    return (
      <Card as="section" aria-labelledby={id} className="report-card">
        {name && <Eyebrow>{name.university}</Eyebrow>}
        <Title id={id} className="serif report-name">{title}</Title>
        <p className="report-headline">{HEADLINE.not_covered}</p>
        <p className="report-muted">
          We have not checked this programme’s official pages yet, and we never borrow requirements from a similar
          programme. Look it up on the university’s own pages
          {DAAD && (
            <>
              {' '}or in the{' '}
              <a href={DAAD.href} target="_blank" rel="noopener noreferrer">{DAAD.text} ↗</a>
            </>
          )}
          .
        </p>
        <TrustLine />
      </Card>
    )

  const rows: Row[] = []
  const notApplicable: Criterion[] = []
  report.criteria.forEach((c, i) => {
    const at = place(c)
    if (at) rows.push({ c, at, i })
    else notApplicable.push(c)
  })
  const count = (g: Group) => rows.filter((r) => r.at.group === g).length
  const groups = GROUPS.filter((g) => count(g.id) > 0)
  const met = count('meets')
  const others = count('others')
  const shown = rows.filter((r) => filter === 'all' || r.at.group === filter).sort((a, b) => ORDER[a.at.group] - ORDER[b.at.group] || a.i - b.i)

  return (
    <Card as="section" aria-labelledby={id} className="report-card">
      <div className="report-head">
        <div className="report-head-text">
          {name && <Eyebrow>{name.university}</Eyebrow>}
          <Title id={id} className="serif report-name">{title}</Title>
          <p className="report-headline">{HEADLINE[report.headline] ?? HEADLINE.needs_information_or_review}</p>
          <p className="report-muted">
            {met} of {rows.length} requirements met.{' '}
            {others > 0 && `${others} ${others === 1 ? 'is' : 'are'} decided by the university or the embassy, so no tool can promise admission here. `}
            This is not an admission decision.
          </p>
          {report.tier && <Pill>{TIER[report.tier]}</Pill>}
        </div>
        {rows.length > 0 && <Tally rows={rows} groups={groups} met={met} />}
      </div>

      {report.rules_stale && <p className="report-warn">The source record changed after these rules were reviewed.</p>}
      {report.notices.length > 0 && (
        <ul className="report-notices">
          {report.notices.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
      <TrustLine />

      <div role="group" aria-label="Show" className="report-filters">
        {[{ id: 'all' as const, title: 'All', n: rows.length }, ...groups.map((g) => ({ ...g, n: count(g.id) }))].map((f) => (
          <Button key={f.id} variant="ghost" small aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
            {f.title} <span className="mono report-n">{f.n}</span>
          </Button>
        ))}
      </div>

      {BLOCKS.map(([category, heading, note]) => {
        const inBlock = shown.filter((r) => r.c.category === category)
        if (!inBlock.length) return null
        const headingId = `${id}-${category}`
        return (
          <section key={category} aria-labelledby={headingId} className="report-block">
            <div className="report-block-head">
              <Sub id={headingId} className="serif report-block-title">{heading}</Sub>
              <span className="report-muted">
                {BLOCK_HEADLINE[report[category].headline] ?? report[category].headline} · {note}
              </span>
            </div>
            {inBlock.map((r) => (
              <CriterionRow key={r.i} row={r} onGoTo={onGoTo} still={still} />
            ))}
          </section>
        )
      })}

      {notApplicable.length > 0 && (
        <details className="report-na">
          <summary>Does not apply ({notApplicable.length})</summary>
          <ul>
            {notApplicable.map((c, i) => (
              <li key={i}>{c.label}</li>
            ))}
          </ul>
        </details>
      )}

      {report.as_of && (
        <p className="report-muted mono report-when">
          Checked as of {longDate(report.as_of)}
          {report.intake && ` for the ${report.intake} semester`}
          {report.starting_year != null && ` ${report.starting_year}`}
        </p>
      )}
    </Card>
  )
}

const R = 32
const C = 2 * Math.PI * R

/** The count as a ring and a legend by group; the ring's spoken label carries the same numbers. */
function Tally({ rows, groups, met }: { rows: Row[]; groups: typeof GROUPS; met: number }) {
  const n = (g: Group) => rows.filter((r) => r.at.group === g).length
  let start = 0
  const arcs = groups.map((g) => {
    const len = rows.length ? (n(g.id) / rows.length) * C : 0
    const arc = { g: g.id, len, start }
    start += len
    return arc
  })
  return (
    <div className="report-tally">
      <div role="img" aria-label={groups.map((g) => `${g.title}: ${n(g.id)}`).join(', ')} className="report-ring">
        <svg viewBox="0 0 80 80" aria-hidden="true">
          <circle className="report-ring-track" cx="40" cy="40" r={R} />
          {arcs.map((a) => (
            <circle key={a.g} className={`report-arc report-arc-${DOT[a.g]}`} cx="40" cy="40" r={R}
              strokeDasharray={`${Math.max(0, a.len - 1.5)} ${C}`} strokeDashoffset={-a.start} transform="rotate(-90 40 40)" />
          ))}
        </svg>
        <span className="report-ring-text" aria-hidden="true">
          <strong className="serif">{met}</strong>
          <span>of {rows.length} met</span>
        </span>
      </div>
      <ul className="report-legend">
        {groups.map((g) => (
          <li key={g.id}>
            <span aria-hidden="true" className={`report-dot report-dot-${DOT[g.id]}`} />
            <strong>{n(g.id)}</strong> {g.title}
          </li>
        ))}
      </ul>
    </div>
  )
}

function CriterionRow({ row: { c, at }, onGoTo, still }: { row: Row; onGoTo?: (key: FieldKey) => void; still: boolean }) {
  const [open, setOpen] = useState(false)
  const drawer = useId()
  const go = at.group === 'you' && onGoTo ? fieldOf(c.rule_id) : undefined
  // two doc ids can share a page: one link each
  const pages = [...new Map(c.citations.flatMap((q) => pageOf(q.doc_id) ?? []).map((p) => [p.href, p])).values()]
  const margin = c.margin && /^-?\d+(\.\d+)?$/.test(c.margin) ? c.margin : null
  const many = c.citations.length > 1
  return (
    <article className="card report-row">
      <div className="report-row-grid">
        <div className="report-cell">
          <Eyebrow>They ask</Eyebrow>
          <strong className="report-ask">{c.label}</strong>
          <span className="report-muted">
            {SEVERITY[c.severity]}
            {c.required && !c.action?.includes(c.required) && ` · ${c.required}`}
          </span>
        </div>
        {c.entered && (
          <div className="report-cell">
            <Eyebrow>You entered</Eyebrow>
            <span className="mono report-entered">{c.entered}</span>
          </div>
        )}
        <div className="report-cell">
          <Eyebrow>Result</Eyebrow>
          <span data-testid="chip" className="report-chip">
            <StatusChip status={at.status} label={at.label} still={still} />
          </span>
          {margin && (
            <span className="mono report-muted">
              Margin {margin.startsWith('-') ? margin : `+${margin}`} ({margin.startsWith('-') ? 'against you' : 'in your favour'})
            </span>
          )}
          {c.action && <span className="report-muted">{c.action}</span>}
        </div>
      </div>
      <div className="report-row-foot">
        {c.citations.length > 0 && (
          <button type="button" className="report-toggle" aria-expanded={open} aria-controls={open ? drawer : undefined} onClick={() => setOpen((o) => !o)}>
            <span aria-hidden="true" className="report-toggle-mark" />
            {/* one name; aria-expanded says whether it is open */}
            {many ? 'Show the sentences' : 'Show the sentence'}
          </button>
        )}
        {pages.map((p) => (
          <a key={p.href} className="report-source" href={p.href} target="_blank" rel="noopener noreferrer">
            {p.text} ↗
          </a>
        ))}
        {go && (
          <Button variant="ghost" small onClick={() => onGoTo!(go)}>
            Go to field
          </Button>
        )}
      </div>
      {open && (
        <div id={drawer} className="report-drawer m-rise">
          {c.citations.map((q, i) => (
            <blockquote key={i}>
              <span className="sr-only">Quoted from the official page:</span> <QuoteHighlight>{q.quote}</QuoteHighlight>
            </blockquote>
          ))}
        </div>
      )}
    </article>
  )
}
