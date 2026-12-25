// All the words of the home page. Change text here; nothing else needs to change.
// Measured numbers are never typed here: {name} is filled from src/generated/results.json (src/home/numbers.ts).
import type { Bridge } from '../scene/Scene'
import type { Kind } from '../ui/icons'

export const HERO = {
  title: 'Find the gaps before you apply',
  text: 'Compare your profile with the published requirements of {programmes} English-taught master’s programmes in Germany. You see what you meet, what is missing and what to do next.',
}

export const CHAT = {
  title: 'Have a question? Ask the official pages',
  text: 'Ask in your own words about deadlines, tests, documents or visa money. The assistant searches official university and government pages, answers from them, and numbers every source so you can check it.',
  hint: 'For example: Do I need APS for TUM?',
  more: 'Or try one of these',
}
/** the stored questions are shown as they were asked; only capitals and the question mark are put right */
export const tidy = (q: string) =>
  (q[0].toUpperCase() + q.slice(1)).replace(/\baps\b/i, 'APS').replace(/\bielts\b/, 'IELTS').replace(/\bindia\b/, 'India').replace(/\?*$/, '?')

// planks of the made-up example bridge, from your side to the gate
const planks = (met: number, rest: Kind[]): Kind[] => [...Array<Kind>(met).fill('meets'), ...rest]
export const PATH = {
  title: 'How you reach the gate',
  text: 'Every programme is a bridge. Every requirement is one plank.',
  sign: ['Your programme', 'Example'] as const,
  steps: [
    { title: 'Answer a few questions', text: 'Choose your programmes. Then tell us about your degree, your tests and your documents.', planks: planks(0, ['you', 'you', 'you', 'you', 'you', 'you']) },
    { title: 'See your gaps', text: 'Wooden planks are requirements you meet. Red planks are missing. Blue planks still need an answer.', planks: planks(3, ['you', 'not_met', 'not_met']) },
    { title: 'Close them one by one', text: 'Your report puts the missing things in order. Update your answers when you have one, and its plank is laid.', planks: planks(5, ['not_met']) },
    { title: 'Reach the gate', text: 'You meet every requirement we can check. Now apply. The university opens the gate: it alone decides who gets in.', planks: planks(6, []) },
  ],
}

export const PLANKS: { title: string; items: { kind: Kind; name: string; text: string; example: string }[] } = {
  title: 'What the planks mean',
  items: [
    { kind: 'meets', name: 'Meets', text: 'You have what they ask for.', example: 'They ask for IELTS 6.5 and you have 7.0.' },
    { kind: 'not_met', name: 'Not met', text: 'Something is missing or too low.', example: 'You need an APS certificate and do not have one yet.' },
    { kind: 'you', name: 'You can answer', text: 'We need one more detail from you.', example: 'You have not told us your English score.' },
    { kind: 'others', name: 'The university decides', text: 'There is no fixed number to compare with.', example: 'Whether your degree fits the subject.' },
  ],
}

export const PROOF = {
  title: 'Check every result yourself',
  text: 'Each result comes with the exact sentence from the official page and a link to it. You never have to trust our summary.',
  quote: 'What TUM writes',
  means: 'What it means for our example applicant',
  asks: 'They ask for',
  has: ['The applicant has', 'A degree from India, no APS certificate yet'],
  result: ['Result', 'Not met: you still need this document'],
}

export const TOWNS = {
  title: '{universities} universities, {programmes} programmes',
  text: 'Choose a university to start with its programmes.',
}

export const NUMBERS = {
  title: 'How well it works',
  text: 'We test the eligibility check with made-up applicants and the search with real questions.',
  items: [
    { value: 'agree', of: 'of {cases}', text: 'test applicants got the overall result we expected.' },
    { value: 'critAgree', of: 'of {critTotal}', text: 'single requirements in those tests were judged as expected.' },
    { value: 'recall', of: '%', text: 'of the official pages needed for an answer were in the first 5 search results, on average over {queries} test questions.' },
    { value: 'declined', of: 'of {unanswerable}', text: 'questions that our sources cannot answer were declined instead of guessed.' },
  ],
  note: 'The requirements of {human} programmes are checked by hand. The other {second} had a second check, but not by hand.',
} as const

// The bridges of the first picture: made up, in the shape of the example report. m meets, y you can answer, n not met,
// o the university decides. The still pictures in public/scene show the same five.
const KINDS: Record<string, Kind> = { m: 'meets', y: 'you', n: 'not_met', o: 'others' }
export const bridge = (university: string, sign: [string, string], planks: string): Bridge => ({
  slug: university,
  university,
  sign,
  planks: [...planks].map((k, i) => ({ id: String(i), kind: KINDS[k] })),
})
export const EXAMPLE_BRIDGES = [
  bridge('TUM', ['TUM', 'Informatics'], 'mmmyynoo'),
  bridge('Saarland University', ['Saarland', 'Data Science and AI'], 'mmyyyynnooooo'),
  bridge('RWTH Aachen', ['RWTH Aachen', 'Data Science'], 'myyyoo'),
  bridge('TU Darmstadt', ['TU Darmstadt', 'Computer Science'], 'myyyyyoo'),
  bridge('University of Stuttgart', ['Stuttgart', 'Computer Science'], 'myyooo'),
]
