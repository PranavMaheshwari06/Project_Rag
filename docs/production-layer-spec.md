# Production layer: the chat stream contract

`POST /chat/stream` answers one question and streams the process as server-sent events (SSE). It is what the
chat UI calls. `POST /answer` stays as the plain JSON version of one-shot.

## Request

```json
{
  "query": "What is the semester fee at TUM?",
  "mode": "auto",
  "filters": {"university": ["TUM"]},
  "profile": null,
  "profile_confirmed": false,
  "intake": null,
  "starting_year": null,
  "user_source": null
}
```

| field | meaning |
|---|---|
| `query` | 1-1000 characters. |
| `mode` | `oneshot`: retrieve, then one LLM call (at most one repair call). `agent`: the tool loop, up to 6 LLM calls. `auto`: one-shot first, then the agent if one-shot refused (rule below), so at most 8 calls. Default `auto`. |
| `filters` | Optional metadata filters for one-shot retrieval (`university`, `programme`, `stage`, `layer`; values are "any of"). The agent chooses its own lookups and ignores them. |
| `profile` | Optional student profile (the `/eligibility/check` schema). Used only by the agent's `check_eligibility` tool, whose verdict the model reads. The profile itself never goes to the model and is never logged or cached. |
| `profile_confirmed` | Must be `true` when a profile is sent: a parsed draft is used only after the student confirms it. |
| `intake`, `starting_year` | Optional, for deadline checks in `check_eligibility`. |
| `user_source` | Optional text the student pasted, up to 8,000 characters (below). Not with a `profile` or `mode: "agent"`. |

## Before the stream starts: plain HTTP errors

| status | when |
|---|---|
| 422 | invalid request (including a profile without `profile_confirmed: true`, blank `user_source`, or `user_source` with a profile or `mode: "agent"`) |
| 429 | the per-client limit on requests (6 questions a minute, 60 a day; the same again for `/search`; a used-up count of written answers is **not** an error, see below); body `{"detail", "request_id"}`, header `Retry-After` (readable by a page on an allowed origin, like `x-request-id`) |
| 503 | `/search` and `/answer` only: 4 searches are already running or waiting (`serve.search_queue`); header `Retry-After: 10`. In a stream the same case is an `error` event. A cached or fixed answer, the eligibility check and the agent's own searches never get it |
| 400 / 411 / 413 | pasted text over its limit, a malformed `Content-Length`, a missing one, or a body over the size cap |

## Written answers and `GET /quota`

Each client (a network address) gets 3 answers written by the model a day and one a minute, at most 16 provider
requests a day, and all clients together 100 (`core/config.py`, `ServeCfg`). Past any of these, or when the provider
fails, a question is still answered, with passages quoted from the official pages (`quoted: true`). Only `mode: "agent"`
has no such fallback: it ends in an `error` event.

A written answer is counted when it is given. Refusals, quoted passages, fixed replies and answers from the cache are
free. Counters are in memory: a restart clears them, and the provider's own spending cap is the limit that remains.
Questions sent in parallel can be written before the first is counted; the request limit and the 16 provider requests
bound them.

`GET /quota` returns `{"state": "ok", "left": 2, "limit": 3, "retry_after_s": 0}`. `retry_after_s` is the time until
written answers are back.

| `state` | meaning |
|---|---|
| `ok` | the next question can get a written answer |
| `minute` | one was given this minute |
| `used_up` | this client's answers or provider requests are spent for today (UTC) |
| `everyone` | the cap shared by all clients is reached |
| `off` | no language model is configured |

## Pasted text

`user_source` is for a page the corpus does not have, such as a programme of a university that is not covered. It is
answered by one-shot only, in `oneshot` and `auto` mode.

- It becomes one evidence passage titled "Pasted by you (user-provided, not verified)", after the official
  passages. A citation of it has `chunk_id: "user-source"` and an empty `url`.
- **When `used_pasted_text` is `true` in the `answer` event, show the whole answer as unverified.** Square brackets
  in the paste become parentheses, so it cannot forge a passage marker, but text can still ask the model in words to
  cite an official passage for its own claim. The model is told to say what comes from the paste; do not rely on it.
- The score gate does not refuse a request with a paste, because it says nothing about the pasted text. It still
  applies to the official passages: if they fail it, the paste is the only evidence. The model can still refuse.
- It is never added to the corpus, cached, logged (only its length is) or sent to the agent. It is sent to the LLM
  provider, like the question.

## The stream

`Content-Type: text/event-stream`. Each event is `event: <name>` plus one `data:` line of JSON. The response
header `x-request-id` identifies the request in the logs.

| event | mode | data |
|---|---|---|
| `sources` | oneshot, auto | `{"chunks": [{chunk_id, doc_id, title, section_path, url, rerank_score}]}` (the retrieved passages, best first; only the first four can be cited) |
| `escalated` | auto | `{"refusal_reason": "model"}`: one-shot refused for this reason and the agent is starting. The one-shot refusal is not sent as an `answer`. |
| `step` | agent, auto | one tool call: `{n, tool, args, ok, summary, markers, ms}`; `markers` are the evidence numbers the step added or reused. They number the agent's own evidence, not the `sources` list. |
| `answer` | all | the final answer, always the last event of a successful stream (below) |
| `error` | all | `{"detail": "<message>"}`; ends the stream. Sent when the request deadline passes, or, in `agent` mode only, when a limit on written answers or provider requests is reached, the LLM provider fails or no LLM is configured. In the other modes a cap or provider failure gives quoted passages, or the one-shot refusal if the agent was already running. An unexpected failure says only "something went wrong; try again". |

Order: one-shot sends `sources` as soon as retrieval ends, then `answer` when the model is done; the agent sends
zero or more `step` then `answer`; `auto` sends `sources`, then either `answer`, or `escalated`, zero or more
`step` and `answer`. If the model fails under an agent run that had a
`profile`, one-shot takes over: its `sources` and `answer` follow any `step`. Every stream that is read to its end has exactly one `answer` or one `error` as its last
event. If the client disconnects, no further LLM call is made (one already running finishes).

### When `auto` escalates

A request with a `profile` skips one-shot and goes straight to the agent, with no `sources` or `escalated` event:
only the agent can use the profile. A question with a fixed reply gets that reply instead, except a chance or
eligibility question, which the agent can answer with the engine. Like `agent` mode it then ignores `filters`. Send a profile only when the question
is about the student's own case, since it costs the agent's calls. Otherwise:

| one-shot outcome | escalates | why |
|---|---|---|
| answered (a partial answer included) | no | the cheap path worked |
| any refusal of a request with `filters` | no | the agent ignores filters, so it could answer from outside them |
| any refusal of a request with `user_source` | no | the agent does not see pasted text |
| `model` or `uncited` refusal | yes | mostly retrieval misses, which the agent's own lookups can recover |
| `gate` refusal | no | outside the data: a fixed reply, no model call. Either the best passage scored under the threshold, or `fixed_reply` knew it before any search (an uncovered university, another country, a master's in another subject). Cost: a covered question whose passages rank low is refused too (3 of the 108 development questions) |
| `guardrail` refusal (the reply quoted the system prompt) | no | an injection that got through must not get a tool loop |
| no LLM configured | no | the agent needs it |

### `answer`

```json
{
  "answered_by": "agent",
  "text": "The semester fee is 85 EUR [1].",
  "refused": false,
  "refusal_reason": null,
  "citations": [{"marker": 1, "chunk_id": "...", "url": "https://...", "title": "...", "section_path": "..."}],
  "cached": false,
  "quoted": false,
  "used_pasted_text": false,
  "coverage": null,
  "usage": {"llm_calls": 2, "prompt_tokens": 1830, "completion_tokens": 64, "model": "gemini-3.8-flash"}
}
```

- Match a `[n]` to its source through `citations[].marker`, never by its position in `sources`: with a paste, or in
  agent mode, the numbers differ.
- Every `[n]` in `text` has a matching citation. An answer that cannot be cited is not given: `refused` is
  `true`, `text` is the refusal sentence and `citations` is empty.
- `refusal_reason`: `gate` (no passage scored high enough), `model` (the model said the evidence does not answer
  it), `uncited` (no valid citation after one repair), `guardrail` (the answer repeated the system prompt),
  `extractive` (no LLM configured, and no sentence matched or the question is clearly outside coverage),
  `redirect` (a chance or eligibility question: fixed text pointing to the eligibility check, no search or model call;
  or a model reply that gave an overall eligibility verdict the engine had not given in that run: it is replaced);
  agent only: `budget` (no answer within 6 calls),
  `bad_output` (two unreadable replies in a row).
- `quoted: true` means the text is passages quoted from the pages (and from the paste, if there is one), not an answer
  written by the model: no key, a limit reached, or a provider failure.
- `cached: true` means this answer came from the in-memory cache, with no retrieval or LLM call of its own
  (`usage.llm_calls` is 0, except in `auto` when the one-shot stage before it was not cached). Cached: answers and
  `gate`/`model`/`extractive` refusals, for 24 h, per stage (one-shot or agent). Never cached: a request with a
  profile or pasted text, a refusal that a retry could change (`uncited`, `guardrail`, `budget`, `bad_output`), quoted passages given because the model
  failed, a model reply replaced by the `redirect` text, or an agent run in which a tool crashed. A cached agent answer comes with no `step` events.
- `coverage` is set only on a refusal whose question names a German university outside the registry
  (`uncovered_university`) or another country (`other_country`); it is detected by rules in
  `generation/coverage.py`, with no LLM call. Naming the university or country you come from does not count (the
  common phrasings are cut out first). `refused` stays `true`, `text` is the note's fixed message and
  `citations` is empty. Show `links` as plain links. `other_country` has no links: only Germany is covered.
  `POST /answer` carries the same field. With no LLM configured nothing else can decline such a question, so a
  narrower rule (`clear_scope`) also refuses it (`refusal_reason: "extractive"`): a German university from a fixed
  city list, or another country worded as the study destination. It is built to miss rather than over-refuse: it
  skips common ways of naming where you come from, exchange and travel questions, and requests with pasted text.
  A case it misses is answered from the covered pages. With an LLM the model alone decides what is refused, and in
  `auto` a `coverage` note stops the agent only when `clear_scope` agrees: the wider rule alone never does.

  ```json
  "coverage": {
    "scope": "uncovered_university",
    "message": "I'm not sure about this one: that university isn't covered here yet. Kindly refer to the official programme database: https://www2.daad.de/deutschland/studienangebote/international-programmes/en/. The general German rules (APS, uni-assist, visa) still apply.",
    "links": [
      {"title": "DAAD international programmes database", "url": "https://www2.daad.de/deutschland/studienangebote/international-programmes/en/"},
      {"title": "DAAD: requirements for studying in Germany", "url": "https://www.daad.de/en/studying-in-germany/requirements/overview/"},
      {"title": "uni-assist: apply in 6 steps", "url": "https://www.uni-assist.de/en/apply-in-6-steps/"}
    ]
  }
  ```

## Feedback

`POST /feedback` stores one note about an answer, as described in the [privacy notice](privacy-notice.md):

```json
{"request_id": "<x-request-id of the answer>", "doc_id": "<optional source id>", "note": "<1-500 characters>", "consent": true}
```

201 returns `{"stored": true, "kept_days": 90}`. `consent` must be the boolean `true`. There is no field for a
profile or a contact detail, and an extra field is refused (422); the note itself is free text. 429: over 5 notes a
day from one client, over the general limit, or the store (1,000 notes) is full. 503: it cannot be written. The UI
asks for consent next to the note box and links the notice. Browsers may read the `x-request-id` response header.

## Logs

Besides the per-request access line (written when the stream starts, so its LLM numbers are zero), each stream
writes one `stream` line when it ends: request id, mode, whether it escalated, who answered, refused and refusal
reason, cached, one-shot stage times, number of agent steps, LLM calls, tokens, model, duration, and the error if it failed (`ClientDisconnected` if the client left; an
unexpected error also names the code location). No question text, pasted text, profile value or client address is logged.
