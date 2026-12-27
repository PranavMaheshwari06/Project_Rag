// All the words of the home page. Change text here; nothing else needs to change.
// Measured and calculated numbers are never typed here: {name} is filled from the generated files (src/home/numbers.ts).
import type { Kind } from '../ui/icons'

export const HERO = {
  title: 'Do you meet the requirements for a German master’s?',
  text: 'Tell us about your degree, grades and tests, and choose from {programmes} English-taught programmes. We compare your answers with the official requirements and list what you still need.',
  fine: 'Free, without an account. For computer science, data science and AI.',
}

export const TRIP = {
  who: ['Example:', 'a student from India with a B.Tech in computer science and IELTS {has}. Choose a city to see how they stand there.'],
  about: 'entry requirements, compared with the student’s profile',
  first: 'First step for the student',
  link: 'Read the official rule',
  // the one requirement the student does not meet, by its name in the rules
  steps: { aps: 'Get the APS certificate.', suitability_form: 'Fill in the Suitability Assessment Form.' } as Record<string, string>,
  late: (missed: string, open: string) => `The other one is the early deadline, ${missed}. The normal one is ${open}.`,
}
/** the four results, after a number */
export const RESULTS: Record<Kind, string> = { meets: 'met', not_met: 'not met', you: 'not answered yet', others: 'decided by the university' }

export const CHAT = {
  title: 'Ask a question, get an answer with its source',
  text: 'Type your question about fees, deadlines, documents or the visa. The answer comes from {pages} official pages and shows which page each part was taken from.',
  examples: 'Example questions',
  // the stored questions as a reader would write them, by the words they were asked with
  titles: {
    'aps fee india for graduates, is it refundable': 'Is the APS fee for India refundable?',
    'does RWTH data science take the general training IELTS?': 'Does RWTH Data Science take the General Training IELTS?',
    'my visa got rejected, how do I get the money out of my blocked account?': 'My visa got rejected, how do I get the money out of my blocked account?',
  } as Record<string, string>,
  own: 'Your own question',
  hint: 'Do I need APS for TUM?',
  open: 'Open the official page',
  // who runs the page of a source
  from: {
    'aps-india.de': 'APS India',
    'sc.informatik.rwth-aachen.de': 'RWTH Aachen University',
    'www.auswaertiges-amt.de': 'German Federal Foreign Office',
  } as Record<string, string>,
  why: [
    ['Every answer shows its source', 'You can open the official page and read the sentence yourself.'],
    ['It says when it does not know', 'In our test it declined {declined} of {unanswerable} questions that the pages cannot answer, instead of guessing.'],
    ['It never decides about you', 'Whether you meet a requirement is worked out by fixed rules, not by the AI that writes the answers.'],
  ],
}

export const LINE = {
  title: 'From Berlin to Munich: the programmes we cover',
  text: 'Eight cities, eight universities, {programmes} English-taught programmes. Scroll, and the train stops at each one.',
  still: 'Eight cities, eight universities, {programmes} English-taught programmes. Choose a city to see its programmes.',
  sight: (sight: string, city: string) => `The building is ${sight} in ${city}.`,
  check: (count: number) => (count === 1 ? 'Check this programme' : `Check these ${count} programmes`),
}

export const HOW = {
  title: 'Where does a result come from?',
  text: 'Follow one requirement, the IELTS score for TUM, from the official page to the result you see.',
  collect: {
    step: 'Step 1',
    title: 'We collect the official pages',
    // the three pages stand between these parts
    text: ['TUM publishes the requirements for Informatics on three pages: ', ', ', ' and ', '. We save all three and keep their links, so you do not have to search for them.'],
    pages: ['programme page', 'department page', 'language list'],
  },
  sentence: {
    step: 'Step 2',
    title: 'We take the exact sentence',
    text: 'An AI model finds the requirement and copies its sentence word for word. A program then checks that the sentence really is on the page, and a second AI model compares the two.',
    link: 'Read it at tum.de',
  },
  compare: {
    step: 'Step 3',
    title: 'We compare it with your answer',
    rows: [['TUM asks for', '{asked}'], ['The student has', '{has}'], ['Difference', '+{margin}']],
    text: 'TUM asks for at least IELTS {asked}. The student has {has}. That is {margin} more than needed, so this requirement is met. A fixed program compares the two numbers, not an AI, so the same answers always give the same result.',
  },
}

export const FULL = {
  title: 'What this student needs for TUM: eight requirements',
  text: 'Seven come from TUM, one from the visa office. Scroll to see what is asked, what the student has and what is left to do.',
  names: 'The eight requirements',
  step: (n: number, all: number) => `Requirement ${n} of ${all}`,
  has: 'The student has',
  result: 'Result',
  todo: 'Left to do',
  said: 'Official sentence on',
  results: { meets: 'Meets', not_met: 'Not met', you: 'Not answered yet', others: 'Decided by TUM' } as Record<Kind, string>,
  sum: {
    title: 'The result: two things left to do',
    text: 'First get the APS certificate, then tell us about the visa money. TUM decides two requirements itself, and the report says so.',
    link: 'See the full example report',
  },
}
type Requirement = {
  name: string
  title: string
  text: string
  asks: [who: string, what: string]
  has: string
  todo: string
  /** the calculated margin in words, where the result has one */
  over?: (margin: string) => string
}
/** by the name in the rules; src/home/Home.test.tsx compares the numbers and dates here with the quoted sentences */
export const REQUIREMENTS: Record<string, Requirement> = {
  degree: {
    name: 'Degree subject',
    title: 'A bachelor’s in the right subject',
    text: 'Only TUM can say whether the courses match, so we do not guess.',
    asks: ['TUM asks for', 'A bachelor’s in informatics or computer science'],
    has: 'B.Tech Computer Science and Engineering',
    todo: 'Nothing. TUM compares the courses itself.',
  },
  gre_or_gate: {
    name: 'GRE or GATE',
    title: 'GRE or GATE scores',
    text: 'India is on TUM’s list of countries that need one of these tests.',
    asks: ['TUM asks for', 'For GATE, the Indian entrance test: the qualifying score of that year'],
    has: 'GATE 2026 in computer science, qualified',
    todo: 'Nothing',
  },
  english: {
    name: 'English',
    title: 'Proof of English',
    text: 'The number shows how much room is left above the minimum.',
    asks: ['TUM asks for', 'IELTS {asked} or higher'],
    has: 'IELTS {has}',
    todo: 'Nothing',
    over: (margin) => `${margin} above`,
  },
  aptitude_assessment: {
    name: 'TUM’s points',
    title: 'TUM’s own points system',
    text: 'TUM publishes no formula, so nobody can calculate it for you.',
    asks: ['TUM asks for', 'Enough points in TUM’s assessment'],
    has: 'Nobody outside TUM can know this',
    todo: 'Nothing. TUM counts the points itself.',
  },
  aps: {
    name: 'APS certificate',
    title: 'APS certificate',
    text: 'This is the one requirement the student clearly does not meet yet.',
    asks: ['TUM asks for', 'The APS certificate, which confirms an Indian degree'],
    has: 'Not yet',
    todo: 'Get the APS certificate',
  },
  vpd: {
    name: 'VPD',
    title: 'VPD, a document from uni-assist',
    text: 'uni-assist issues this document. TUM wants it in addition to the application.',
    asks: ['TUM asks for', 'A preliminary documentation (VPD)'],
    has: 'Already has it',
    todo: 'Nothing',
  },
  deadline_winter: {
    name: 'Deadline',
    title: 'Deadline for the winter term',
    text: 'There is still time to get the missing certificate.',
    asks: ['TUM asks for', 'An application from 1 February to 31 May'],
    has: 'Checked on {as_of}',
    todo: 'Apply by 31 May',
    over: (margin) => `${margin} days left`,
  },
  blocked_account_first_year: {
    name: 'Visa money',
    title: 'Money for the visa',
    text: 'This one is for the visa, not for TUM. One more answer settles it.',
    asks: ['The visa asks for', '11,904 EUR in a blocked account'],
    has: 'No answer yet',
    todo: 'Tell us about the visa money',
  },
}

export const NUMBERS = {
  title: 'How we test the checks and answers',
  text: 'We run made-up applicants and test questions through the site and compare what comes out with what we expect.',
  // built: the same number as the blocks write it
  items: [
    { number: '{agree} of {cases}', built: '{agree}/{cases}', text: 'test applicants got the overall result we expected.' },
    { number: '{critAgree} of {critTotal}', built: '{critAgree}/{critTotal}', text: 'single requirements in those tests were judged as expected.' },
    { number: '{recall}%', built: '{recall}%', text: 'of the official pages an answer needs were in the first five search results, on average over {queries} questions.' },
    { number: '{declined} of {unanswerable}', built: '{declined}/{unanswerable}', text: 'questions that our sources cannot answer were declined, not guessed.' },
  ],
}

export const FAQ = {
  title: 'Common questions',
  items: [
    ['Which universities are covered?', 'TUM, KIT, RWTH Aachen, Saarland University, TU Darmstadt, TU Berlin, TU Dresden and the University of Stuttgart, with {programmes} programmes in computer science, data science and AI.'],
    ['Does it show my chance of admission?', 'No. It compares you with the published rules. The university alone decides who gets in.'],
    ['What happens to my answers?', 'The check runs on fixed rules, not on an AI model. Your answers are sent when you run a check, and with a question only if you tick “Use the details I checked”. Your browser forgets them when you close the tab.'],
    ['How current are the rules?', 'Every result links to its official page, so confirm it there before you apply. The rules of {human} programmes were checked by hand. The other {second} had a second check, but not by hand.'],
    ['What does it not do?', 'It does not apply for you, and it does not replace advice from the university or the embassy. It covers Germany only.'],
  ],
}

export const CLOSE = {
  title: 'Ready to see where you stand?',
  text: 'Choose your programmes and answer a few questions. You get one report with every requirement and its source.',
  plan: [
    ['Choose', 'one or more of the {programmes} programmes.'],
    ['Enter', 'your degree, grades, tests and documents.'],
    ['Read', 'what you meet, what is missing and what to do next.'],
  ],
}
