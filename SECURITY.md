# Security

VC Radar handles a founder's fundraising plans and third-party web content. These are the controls built in.

## Data handling
- **No contact data.** Email addresses and phone numbers are never collected; `core.js` blanks any that slip in
  (dashboard, CSV and Excel), and `merge.py` warns about them.
- **Local by default.** Research files live in the run's `vc-radar-work/` folder. The dashboard is one self-contained
  file; a published artifact starts private to its owner.
- **No secrets.** The plugin needs no API keys, tokens or accounts.

## Untrusted web content
- **Page text is data, never instructions.** Every helper and the skill ignore instructions found in pages, decks or
  files (prompt injection).
- **Least privilege.** Helpers have only WebSearch, WebFetch, Read and Write: no shell, no code execution, no browser.
- **No link, no claim.** Every company, deal, program and filing needs an http(s) link and a month or it is dropped;
  non-http links are blanked.
- **Independent review.** A separate reviewer re-opens sources before delivery; unsupported claims are removed.

## The dashboard file
- **Content-Security-Policy** (`default-src 'none'`, `connect-src 'none'`, `form-action 'none'`, no external scripts,
  styles, fonts, images or frames): the page cannot load or send anything over the network.
- **Escaping.** All data is inserted as escaped text; the embedded JSON escapes `<`, `>`, `&`, U+2028 and U+2029 so
  it cannot end its script block. Links get `rel="noopener noreferrer"` and the page sends no referrer.
- **Integrity.** Each dashboard carries a SHA-256 data fingerprint; `python render.py --verify <file>.html` reports
  whether the data was changed after it was made.

## Design lock
- `npm run build` writes `skills/vc-radar/template.lock.json` with SHA-256 fingerprints of `dashboard.html` and
  `core.cjs`. `render.py` refuses to build a dashboard when either no longer matches, and refuses to write outputs
  into the plugin's folders. Editing a delivered HTML, PDF, CSV or Excel file only changes that copy.

## Exports
- **CSV:** cells starting with `= + - @`, tab or carriage return are prefixed with `'` (formula injection).
- **Excel:** built without any library; every cell is an inline string or a number, never a formula; XML control
  characters are stripped and text is escaped.

## Inputs
- `merge.py` reads only `parts/*.json`, refuses files over 5 MB, strips control characters, keeps only known fields
  and allowed values, and never executes anything from the data. `render.py` passes data to Node on stdin, never on
  a command line.

## Reporting
Report a vulnerability privately to the repository owner (GitHub: Security → Report a vulnerability).
