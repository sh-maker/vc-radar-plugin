# VC Radar (Claude plugin)

Describe your startup. VC Radar finds the **private VC firms** and **government or public-sector funds** that backed
companies like yours recently, **who is investing now**, **government programs** (flagging ones that fund stealth
startups), **public filings**, and **step-by-step outreach**, and puts it all in **one dashboard** you can
**download as CSV** or **save as PDF**. Works in **Claude Code** and **claude.ai**.

## Install

**Claude Code** (after the repo is on GitHub; replace `OWNER`):
```
/plugin marketplace add OWNER/vc-radar-plugin
/plugin install vc-radar@vc-radar-marketplace
```

**claude.ai:** an organization owner or admin adds the plugin to the organization's plugin catalog (from this
GitHub repository), then members turn it on.

No API keys: research uses Claude's own web search on each user's Claude plan.

## Use

Type `/vc-radar`, or just ask: "Find investors for my startup." VC Radar will:
1. Take what you give it (a description, your deck, your website, optionally your LinkedIn `Connections.csv` for
   warm intros) and ask for anything missing: **what you build, sector, stage, country, state/province, how much
   you're raising, and where you want investors from.** It plays the brief back before starting.
2. Offer a **standard** run (up to 12 similar companies and 25 investors, about 10-20 minutes) or a **deep** run (20 and
   40, about 25-45 minutes).
3. Research and deliver the dashboard: a private page in claude.ai, or an HTML file (plus CSV) in your folder in
   Claude Code.

## The dashboard

- **Summary numbers:** investors, active now, government / public funds, government programs open, similar companies.
- **Investor list** with filters (All · Private VC · Gov / public fund · Other · Active only · Tier A). Click an
  investor for: status (Active ≤12 months, Slow 12-24, Quiet), fit score 1-10 and why, the partner to contact,
  last deals with links, **numbered outreach steps** and a ready **4-line email** (Copy button).
- **Sections:** Government programs (eligibility, deadline, **how to apply**, Stealth OK), Similar companies and their
  investors, Public filings, **Also worth a look** (2-3 other countries funding your sector most), week-by-week
  outreach plan.
- **⬇ Excel:** a workbook with one sheet per section, starting with "1 How to read".
- **⬇ CSV:** everything in one file with a `section` column; opens in Excel.
- **🖨 Print / Save as PDF:** a 9-section report with every investor expanded and all links printed.

## What it will not do

- **No link, no claim:** every deal, company, program and filing has a source link and a month, or it is left out.
  Still, check the links before you act: a model can misread a page.
- **Countries:** filings and government programs are covered for **India, the United States and Canada**. For other
  countries the dashboard says so; investors and similar companies still work everywhere.
- **No contact details:** it never collects email addresses or phone numbers. Outreach goes through warm intros,
  public profiles and the firm's own pitch page.
- It lists who invests and how to reach them; it is not investment advice.

## What's new in 0.4.0

- **Search rules (hard filters):** the founder can limit investors by type (for example only angels, angel groups,
  family offices and investment groups), require a sourced investment in a country (for example Canada) and at
  their stage, give a round range, exclude company types from similar companies (for example hardware, food
  processing, ERP vendors), and switch off government programs, filings or other countries.
- **Fit score honours the rules:** anyone who fails a rule is left out, and the dashboard caps a misfit at 3 (tier
  Cut), so a high score always means a real fit. Check size is scored against the round range.
- **References for every investor:** recent investments, cheque size with its source, and investments in the
  founder's country or region, in the dashboard, PDF and Excel.
- Searches without rules work exactly as in 0.3.0.

## What's new in 0.3.0

- **One fixed format for every search:** each run delivers the dashboard, the Excel workbook, the PDF
  (`render.py --pdf`, when Playwright is installed; otherwise the Print button) and the CSV, all from the plugin's
  own template.

- **Independent reviewer:** before delivery a separate helper re-opens every source; unsupported claims are removed
  and the rest are marked "not re-confirmed" or "detail differs" where needed.
- **Excel workbook** (⬇ Excel button and `render.py --xlsx`): 1 How to read · 2 Private VC · 3 Government & Public
  Funds · 4 Other Investors · 5 Government Programs · 6 Similar Companies · 7 Public Filings · 8 Other Countries ·
  9 Outreach Plan · 10 Sources. Filters and frozen headers on every list sheet.
- **PDF fixed:** no more half-empty pages; link hosts instead of full addresses in the text; an at-a-glance table.
- **Clearer dashboard:** cover band, "start here" cards, search, counts on filters, score bars, section navigation;
  every jargon term carries a * that links to a plain-language glossary (also in the PDF and the workbook).
- **Enterprise security:** Content-Security-Policy blocks all network access from the dashboard, a SHA-256 data
  fingerprint with `render.py --verify`, formula-safe exports, input limits in `merge.py`. See `SECURITY.md`.

## What's new in 0.2.0

- **Faster, fewer tokens:** all independent helpers start at once; investor checks run in parallel batches of 5
  with a fetch budget; helpers write files and reply in one line; `merge.py` merges and checks everything, and a
  fill-in pass runs only for top investors with missing fields.
- **Better ranking:** generic words ("AI", "tech", "app") no longer count as a sector match, thin deal lists are not
  penalised, and a new fund counts as recent activity.
- **More of what the founder asked for:** helpers write outreach steps, emails and how-to-apply steps; the
  founder's other target countries are covered, and their investors join the main list.
- **Works inside claude.ai:** CSV and Print save through the page's downloads permission (or CSV is copied to the
  clipboard); aggregator-only sources are marked.

## For developers

- Edit `src/core.js` (checks, status, score, CSV) and `src/ui.js` (views), then `npm run build` to rebuild
  `skills/vc-radar/dashboard.html`. Never edit the built file by hand.
- `npm run build` also copies `src/core.js` to `skills/vc-radar/core.cjs`, so the CSV step works when the skill
  folder is used on its own.
- `skills/vc-radar/merge.py` merges the helpers' `parts/*.json`, fixes field names and allowed values, and prints a
  short report (candidates to check, gaps, top investors, nearest deadlines).
- Tests (no dependencies): `npm test` (Node 21+) and `python -m unittest discover -s tests`.
- Try a sample: `python skills/vc-radar/render.py tests/fixtures/sample.json out/sample.html --csv`, then open the HTML.
- Manual end-to-end checks: `docs/test-briefs.md`.
- Release: bump `version` in `.claude-plugin/plugin.json`, push to GitHub (you run git), and in claude.ai ask the org
  admin to update the plugin.
