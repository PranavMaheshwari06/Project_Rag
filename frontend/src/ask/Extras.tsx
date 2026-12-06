// What can go with a question besides its words: the details the student checked, or a page they pasted. Only one at
// a time (the server refuses both), and each is the student's explicit choice, made beside the button that sends it.
import { Link } from 'react-router'
import type { Checked } from '../check/form'
import { Button } from '../ui/primitives'

export const MAX_PAGE = 8000 // the API's limit (generation.user_source_max_chars)

type Props = {
  checked: Checked | null
  useDetails: boolean
  onDetails: (on: boolean) => void
  /** null: no paste box; a string is what is in it */
  page: string | null
  onPage: (page: string | null) => void
}

export default function Extras({ checked, useDetails, onDetails, page, onPage }: Props) {
  return (
    <div className="ask-extras">
      {checked ? (
        <div className="ask-extra">
          <label className="ask-tick">
            <input type="checkbox" checked={useDetails} aria-describedby="ask-consent" onChange={(e) => onDetails(e.target.checked)} />
            Use the details I checked
          </label>
          <p id="ask-consent" className="ask-note">
            Checked for the {checked.intake} {checked.year} intake. With your question, the AI provider gets the rules
            engine’s result for each requirement (for example “English: does not meet”). It does not get the values you
            entered.
          </p>
        </div>
      ) : (
        <p className="ask-note">
          To ask with your details, <Link to="/check">Check your eligibility first</Link>.
        </p>
      )}
      {page === null ? (
        <div>
          <Button variant="ghost" small onClick={() => onPage('')}>
            + Paste a page
          </Button>
        </div>
      ) : (
        <div className="ask-extra">
          <label htmlFor="ask-page">Pasted page</label>
          <textarea id="ask-page" className="input" autoFocus rows={6} maxLength={MAX_PAGE} value={page} aria-describedby="ask-page-note"
            placeholder="Paste the text of a programme page here" onChange={(e) => onPage(e.target.value)} />
          <span id="ask-page-note" className="ask-note">
            May be sent to an AI provider. Not stored.
          </span>
          <div>
            <Button variant="ghost" small onClick={() => onPage(null)}>
              Remove the pasted page
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
