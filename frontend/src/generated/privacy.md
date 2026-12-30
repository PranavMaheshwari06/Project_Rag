# Privacy notice

This notice says what the software does with what you send it, where the public server runs, and what its host logs.

**Do not type personal details** (your name, passport or application numbers, contact details) into a question, a
pasted text or a feedback note. Nothing here needs them. The service is for adults (18 or older), which is also a
condition of the model provider.

## No accounts, no cookies

There is no sign-up. The app sets no cookies and loads no analytics. Opening the home page asks the server once
whether it is awake, so that it can start before you need it; that request holds nothing you typed. The check form, its last result and the Ask
conversation (your questions and the answers) are kept in your browser's tab storage so a reload does not lose them.
They are deleted when you close the tab. The form is sent only with a check you ask for, and a question only when
you ask it. On the Ask screen you can tick "Use the details I checked": the details of your last check then go with
your questions, as described below. The tick is never remembered: it is off again after a reload, a new conversation
or leaving the screen. A page you paste there is kept in memory only, never in your browser's storage. An answer
that repeats words from your page, or states your results, is kept with the conversation like any other answer.

## Where the server runs

The server runs on Google Cloud Run in Belgium (region europe-west1). Google Cloud writes its own log line for each
request: the time, your network address, your browser's name and version, the address of the page asked for, the
status, and the size and duration of the request. It does not hold what you typed. These lines are deleted after 30
days. They are used only to find faults and abuse.

Written answers on the public server use the paid tier of the Gemini API (see below).

## What leaves the server

Written answers come from Google's Gemini API when the server is set up with a key. Without a key, answers are
quoted on the server from the official pages (and from your pasted text, if you sent one), and nothing is sent to a
model.

| what you send | what goes to the model provider |
|---|---|
| a question | the question and the retrieved passages of official pages |
| a pasted text with a question | the question, the passages and your pasted text |
| a pasted description of yourself, to draft a profile | that text, whole |
| a profile, in the chat | your question and the rules engine's result for each requirement (for example "English: does not meet", with the requirement and the next step). Not the values you entered, although these results say something about you |
| a profile, in the eligibility check | nothing: a rules engine on the server computes it |

What the provider does with it depends on the tier of its API
([Gemini API terms](https://ai.google.dev/gemini-api/terms), as effective on 23 March 2026; they can change):

- **Paid tier:** Google does not use prompts or answers to improve its products. It logs them for a limited time to
  detect breaches of its use policy and to meet legal duties, and may store them in any country where it operates.
- **Free tier:** Google uses prompts and answers to improve its products and human reviewers may read them. Google
  asks that no personal or sensitive information is sent. Its terms treat users in the European Economic Area,
  Switzerland and the United Kingdom differently, and allow only the paid tier in an app offered to them.

## What the server keeps

- **Logs:** one line per request with the time, a request id, the page asked for, the status, how long it took, how
  many model calls and tokens it used, and the length of what you sent. These lines hold no question, pasted text,
  profile, feedback note or network address. An unexpected crash writes an error report that could quote part of an
  input. The host's own log lines do hold your network address: see "Where the server runs".
- **Request limits:** a scrambled (salted hash) form of your network address, in memory only, to stop abuse and
  to count the written answers you have used today. It is never written down, and a restart erases it.
- **Answer cache:** an answer to a question without a profile or pasted text can be reused for the same question for
  up to 24 hours. It is held in memory only. The answer may repeat words from the question.
- **Profiles and pasted texts:** used for that one request and not stored.
- **Feedback:** only when you send it and agree to it being stored: the time, the id of the answer, optionally the id
  of an official page, and your note (up to 500 characters). It is kept for 90 days and removed at the first restart
  or new note after that.

## Having a note deleted

Open an issue in the project's
[GitHub repository](https://github.com/PranavMaheshwari06/Project_Rag/issues) with the answer's request id (the
`x-request-id` of that answer). Issues are public: quote the id only, not your note.
