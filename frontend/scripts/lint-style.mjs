// Style lint: colours, sizes and durations live only in src/design/tokens.css, and the 3D model's colours in
// src/stage/config.ts. No page loads fonts from Google (a runtime request would hand visitor IPs to a third party).
// `npm run lint` checks src/ and index.html.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const TOKENS = 'src/design/tokens.css'
const SCENE = /src\/stage\/config\.ts$/ // the colours of the 3D models, which cannot read CSS tokens
const RULES = [
  { re: /fonts\.(googleapis|gstatic)\.com/, files: /./, msg: 'font loaded from Google; self-host it in public/fonts' },
  // the look before this one: its names are gone from tokens.css too, and must not come back
  { re: /--(bg|s[1-3]|fg|fg-soft|fg-body|faint|line[23]?|hl|hl-ink|hl-soft|need|need-line)(?![\w-])|\bAtkinson\b|\bRoad Sign\b/, files: /./, msg: 'a name from the old look' },
  { re: /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/i, files: /\.(css|tsx?|html)$/, msg: 'colour literal; use a token' },
  { re: /(?<!\w)(?!0px)\d*\.?\d+px\b/i, files: /\.css$/, msg: 'px literal; use a token' },
  { re: /(?<!\w)\d*\.?\d+m?s\b/i, files: /\.css$/, msg: 'duration literal; use a token' },
]

export function problems(file, line) {
  const tokens = file.endsWith(TOKENS)
  const scene = SCENE.test(file)
  const media = /^\s*@media\b/.test(line) // breakpoints cannot be custom properties
  return RULES.filter((r, i) => r.files.test(file) && (i < 2 || (!tokens && !media && !scene)) && r.re.test(line)).map(
    (r) => r.msg,
  )
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else if (/\.(css|tsx?)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) yield p
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let count = 0
  for (const file of ['index.html', ...walk('src')])
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        for (const msg of problems(file, line)) {
          console.error(`${file}:${i + 1}: ${msg}`)
          count++
        }
      })
  if (count) process.exit(1)
  console.log('style lint: clean')
}
