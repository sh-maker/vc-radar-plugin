# Outreach: what the founder does next

In Claude Code the investor-checker and other-countries helpers write `outreach_steps` and `email` while they
research each investor, and gov-programs writes `apply_steps`; the skill writes only what is missing and the
`outreach_plan`. The rules below apply to whoever writes them.

## Per investor: `outreach_steps` (3-5 short numbered steps, plain strings)
1. **Way in:** if `warm` has a connection, "Ask <name> (<how>) for a warm intro to <partner>". Otherwise point to
   the partner's public profile link and the firm's own contact or pitch page (from the firm's website).
   Never use or invent an email address or a phone number.
2. **First message:** "Send the 4-line email below" (after the intro, or through the pitch page / profile).
3. **Follow-up:** "Follow up after 5 working days if there is no reply", with one new fact (a metric, a customer).
4. **Second follow-up (optional):** a week later, share a short update; then move on.
5. For **government / public funds** that invest through programs or incubators, replace steps 1-2 with "Apply
   through <program or incubator>" and point to its section.

## Per investor: `email` (subject + exactly 4 lines, each under 22 words)
- Line 1 opens on **their** recent deal or focus (from `deals`), not on the founder; no flattery.
- Line 2: what the founder builds, plainly.
- Line 3: the strongest proof and the round.
- Line 4: one specific ask (a 20-minute call).
- Subject under 8 words. No buzzwords, no exclamation marks.

## Per program: `apply_steps` (3-5 steps)
Eligibility check → documents to prepare (incorporation, registration such as DPIIT recognition, pitch deck,
financials) → where and how to apply (portal, incubator, open call) → the deadline or "rolling" → what happens next
(jury, pitch, due diligence) when the source says.

## `outreach_plan`: 4-6 weeks
- Week 1: warm intros and the most urgent program applications (nearest deadline first).
- Week 2: first emails to tier A investors (the dashboard computes tiers; order by fit: most similar companies,
  most recent deals, leads rounds).
- Week 3: follow-ups; first emails to the next group; next program applications.
- Week 4+: meetings, deck and data room, second follow-ups.
Each week: a title and 2-5 concrete actions naming investors or programs.
