// All the words of the start-up screen. The steps follow the real stages of the server (/ready).
export const WAKING = {
  title: { waiting: 'One moment.\nWe are waking up.', ready: (to: string) => `Good morning.\n${to} opens now.`, failed: 'Still asleep.\nPlease try again.' },
  text: {
    waiting: 'Nobody used MastersGapDE for a while, so the server went to sleep. That keeps it free. It is getting up for you now.',
    ready: 'The server is awake. The next screen opens by itself.',
    failed: 'The server did not start. A second try often helps. The example report works without it.',
  },
  steps: [
    ['Waking the server', 'Your visit is the alarm clock.'],
    ['Starting the service', 'The app comes online.'],
    ['Loading the search models', 'They find and rank official pages.'],
    ['Ready', 'Checks and questions both work.'],
  ],
  dream: {
    first: 'Our student is asleep and starts to dream of Germany.',
    of: (sight: string, city: string) => `Dreaming of ${city} and ${sight}.`,
    ready: 'Awake, and ready to go.',
    failed: 'The dream has to wait.',
  },
  time: { waiting: (s: number, slow: boolean) => `${s} s so far${slow ? ', this is the slow part' : ''}`, ready: (s: number) => `Started in ${s} s`, failed: (s: number) => `Stopped after ${s} s` },
  held: { typed: 'Your question waits here', empty: 'Write your question while you wait' },
  example: ['See an example report', 'It works without the server.'],
}
