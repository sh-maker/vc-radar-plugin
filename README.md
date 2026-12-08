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

## For developers

- Edit `src/core.js` (checks, status, score, CSV) and `src/ui.js` (views), then `npm run build` to rebuild
  `skills/vc-radar/dashboard.html`. Never edit the built file by hand.
- Tests (no dependencies): `npm test` (Node 21+) and `python -m unittest tests/test_render.py`.
- Try a sample: `python skills/vc-radar/render.py tests/fixtures/sample.json out/sample.html --csv`, then open the HTML.
- Manual end-to-end checks: `docs/test-briefs.md`.
- Release: bump `version` in `.claude-plugin/plugin.json`, push to GitHub (you run git), and in claude.ai ask the org
  admin to update the plugin.
