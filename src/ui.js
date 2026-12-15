/* VC Radar views: HTML strings from RadarCore.prepare() output. Every data string goes through esc();
   only http(s) links become <a>. Terms that need explaining carry a * that links to the glossary.
   Works in the browser (window.RadarUI) and in Node (module.exports). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RadarUI = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var GROUPS = { private_vc: "Private VC", gov_public: "Government / public fund", other: "Other" };
  var GROUP_TERM = { private_vc: "private_vc", gov_public: "gov_public", other: "other" };
  var STATUS = { ACTIVE: "Active", SLOW: "Slow", QUIET: "Quiet" };
  var FILTERS = [["all", "All"], ["private_vc", "Private VC"], ["gov_public", "Gov / public fund"],
    ["other", "Other"], ["active", "Active only"], ["tier_a", "Tier A"]];
  var FILING_COUNTRY = { IN: "India", US: "United States", CA: "Canada" };
  var GLOSS = {};

  /* Meanings come from RadarCore.GLOSSARY (one list for dashboard, PDF and workbook). */
  function kind(i) { return i.type_label || GROUPS[i.group]; }
  var crit = null;
  function setCriteria(c) { crit = c || null; }
  function typeFilters(items) {
    var seen = {}, out = [];
    (items || []).forEach(function (i) { if (i.type && !seen[i.type]) { seen[i.type] = 1; out.push(["type:" + i.type, i.type_label + (/s$/.test(i.type_label) ? "" : "s")]); } });
    return out;
  }
  function setGlossary(list) { GLOSS = {}; (list || []).forEach(function (g) { GLOSS[g[0]] = { term: g[1], text: g[2] }; }); }
  if (typeof root !== "undefined" && root && root.RadarCore && root.RadarCore.GLOSSARY) setGlossary(root.RadarCore.GLOSSARY);

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function host(u) { var m = /^https?:\/\/([^\/?#]+)/i.exec(u || ""); return m ? m[1].replace(/^www\./, "") : ""; }
  function link(url, text) {
    var u = String(url || "");
    return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u)
      ? '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer" data-host="' + esc(host(u)) + '">' + esc(text || u) + "</a>" : esc(text || "");
  }
  /* The * marker: a link to the glossary entry, with the meaning as a tooltip. */
  function ast(key) {
    var g = GLOSS[key];
    return g ? '<a class="ast" href="#g-' + esc(key) + '" title="' + esc(g.term + ": " + g.text) + '" aria-label="What ' + esc(g.term) + ' means">*</a>' : "";
  }
  function monthName(m) {
    var x = /^(\d{4})-(\d{2})/.exec(m || "");
    if (!x) return "";
    return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+x[2] - 1] + " " + x[1];
  }
  function ago(i) {
    if (i.months_since == null) return "no recent deal";
    return i.months_since === 0 ? "this month" : i.months_since + " mo ago";
  }
  function list(items, ordered) {
    items = (items || []).filter(function (x) { return String(x || "").trim(); });
    if (!items.length) return "";
    var t = ordered ? "ol" : "ul";
    return "<" + t + ">" + items.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</" + t + ">";
  }
  function agg(x) {
    var out = x && x.source_quality === "aggregator" ? ' <span class="src-agg" title="Source is a data aggregator; confirm on a news or official page">aggregator source' + ast("aggregator") + "</span>" : "";
    if (x && x.review === "unconfirmed") out += ' <span class="src-agg" title="' + esc(x.review_note || "") + '">not re-confirmed' + ast("review") + "</span>";
    else if (x && x.review === "partly") out += ' <span class="src-agg" title="' + esc(x.review_note || "") + '">detail differs: ' + esc(x.review_note || "") + ast("review") + "</span>";
    return out;
  }
  function pill(text, cls) { return '<span class="pill ' + esc(cls || "") + '">' + esc(text) + "</span>"; }

  function header(p) {
    var b = p.brief || {};
    var chips = [b.stage, b.sector, [b.state, b.country].filter(Boolean).join(", "), b.round_size && "Raising " + b.round_size,
      b.lead, b.investors_from && "Investors from " + b.investors_from].filter(Boolean);
    return '<div class="head-text"><p class="eyebrow">Investor research · ' + esc(p.generated || "") + "</p><h1>" + esc(b.company || "Your startup") +
      "</h1><p class=\"lede\">" + esc(b.oneliner || "") + '</p><p class="chips">' + chips.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") +
      "</p>" + (b.traction ? '<p class="muted">Traction: ' + esc(b.traction) + "</p>" : "") + "</div>";
  }

  function tiles(p) {
    var s = p.summary;
    var T = [[s.investors, "investors", ""], [s.active, "active now", ast("status")],
      [s.gov_public, "gov / public funds", ast("gov_public")], [s.programs_open, "gov programs open", ""],
      [s.companies, "similar companies", ""]];
    if (p.criteria && p.criteria.any) {
      T[2] = [p.investors.filter(function (i) { return i.meets; }).length, "meet your criteria", ast("criteria")];
      if (p.criteria.sections.programs === false) T[3] = [p.investors.filter(function (i) { return (i.local_deals || []).length; }).length,
        p.criteria.mustIn ? "with sourced " + p.criteria.mustIn + " investments" : "with local investments", ast("references")];
    }
    return '<div class="tiles">' + T.map(function (t) {
      return '<div class="tile"><b>' + t[0] + "</b><span>" + t[1] + t[2] + "</span></div>";
    }).join("") + "</div>";
  }

  function filters(active, items) {
    var counts = {};
    var F = crit && crit.types && crit.types.length && items ? [["all", "All"]].concat(typeFilters(items), [["active", "Active only"], ["tier_a", "Tier A"]]) : FILTERS;
    if (items) F.forEach(function (f) { counts[f[0]] = filterInvestors(items, f[0]).length; });
    return '<div class="filters" role="toolbar" aria-label="Filter investors">' + F.map(function (f) {
      var term = f[0] === "tier_a" ? ast("tier") : f[0] === "active" ? ast("status") : GROUP_TERM[f[0]] ? ast(GROUP_TERM[f[0]]) : "";
      return '<button type="button" data-filter="' + f[0] + '" aria-pressed="' + (f[0] === active) + '"' +
        (f[0] === active ? ' class="on"' : "") + ">" + f[1] + (items ? ' <small>' + counts[f[0]] + "</small>" : "") + "</button>" + term;
    }).join("") + "</div>";
  }

  function filterInvestors(items, key) {
    return (items || []).filter(function (i) {
      if (key === "private_vc" || key === "gov_public" || key === "other") return i.group === key;
      if (String(key).indexOf("type:") === 0) return i.type === key.slice(5);
      if (key === "active") return i.status === "ACTIVE";
      if (key === "tier_a") return i.tier === "A";
      return true;
    });
  }

  /* Free-text search over name, partner, HQ, companies backed and deals. */
  function searchInvestors(items, q) {
    q = String(q || "").trim().toLowerCase();
    if (!q) return items || [];
    return (items || []).filter(function (i) {
      var hay = [i.name, i.partner && i.partner.name, i.hq_country, (i.from_companies || []).join(" "),
        (i.deals || []).map(function (d) { return d.company + " " + (d.sector || ""); }).join(" ")].join(" ").toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function investorList(items, selectedKey, emptyText) {
    if (!items || !items.length) return '<div class="empty">' + esc(emptyText || emptyState()) + "</div>";
    return '<ul class="inv-list">' + items.map(function (i) {
      return '<li><button type="button" data-key="' + esc(i.key) + '" class="row' + (i.key === selectedKey ? " on" : "") +
        '"><span class="tier t-' + esc(i.tier) + '" title="Tier ' + esc(i.tier) + '">' + esc(i.tier) + '</span><span class="nm"><b>' + esc(i.name) +
        "</b><small>" + esc(kind(i)) + (i.partner ? " · " + esc(i.partner.name) : "") + (i.hq_country ? " · " + esc(i.hq_country) : "") +
        '</small></span><span class="sc" title="Fit score">' + esc(i.score) + '<small>/10</small></span><span class="st s-' +
        esc(i.status) + '">' + esc(STATUS[i.status]) + "<small>" + esc(ago(i)) + "</small></span></button></li>";
    }).join("") + "</ul>";
  }

  function deals(i) {
    if (!i.deals.length) return '<p class="muted">No dated deal with a source link.</p>';
    return '<ul class="deals">' + i.deals.map(function (d) {
      return '<li><span class="when">' + esc(monthName(d.month)) + "</span> " + link(d.link, d.company) + agg(d) + (d.round ? ", " + esc(d.round) : "") +
        (d.role === "lead" ? " " + pill("led", "led") : "") + "</li>";
    }).join("") + "</ul>";
  }

  function scoreBar(r) {
    var pct = r.max ? Math.round(100 * r.points / r.max) : 0;
    return '<span class="bar"><span style="width:' + pct + '%"></span></span>';
  }
  function reasons(i) {
    return '<table class="reasons"><thead><tr><th>What counts</th><th>Points</th><th></th><th>Why</th></tr></thead><tbody>' + (i.reasons || []).map(function (r) {
      return "<tr><td>" + esc(r.label) + (r.label === "Can lead" ? ast("lead") : r.label === "Warm path" ? ast("warm") : r.label.indexOf("Stage") === 0 ? ast("stage") : "") +
        '</td><td class="num">' + r.points + "/" + r.max + "</td><td>" + scoreBar(r) + '</td><td class="muted">' + esc(r.why) + "</td></tr>";
    }).join("") + "</tbody></table>";
  }

  function email(i, withCopy) {
    var lines = (i.email && i.email.lines) || [];
    if (!lines.length) return "";
    var text = (i.email.subject ? "Subject: " + i.email.subject + "\n\n" : "") +
      (i.partner ? "Hi " + String(i.partner.name).split(" ")[0] + ",\n\n" : "") + lines.join("\n");
    return '<div class="email"><div class="email-h"><b>Ready email</b>' +
      (withCopy ? '<button type="button" data-copy="' + esc(text) + '">Copy email</button>' : "") + "</div><pre>" + esc(text) + "</pre></div>";
  }

  function criteriaBlock(i) {
    if (!(i.checks || []).length) return "";
    return '<div class="crit ' + (i.meets ? "ok" : "no") + '"><b>' + (i.meets ? "Meets your criteria" : "Does not meet your criteria") + ast("criteria") +
      "</b><ul>" + i.checks.map(function (c) {
        return '<li class="' + (c.ok ? "ok" : "no") + '"><span aria-hidden="true">' + (c.ok ? "✓" : "✗") + "</span> " + esc(c.label) + ': <span class="muted">' + esc(c.why) + "</span></li>";
      }).join("") + "</ul></div>";
  }
  function references(i) {
    var local = (i.local_deals || []).slice();
    if (crit && crit.mustIn) (i.deals || []).forEach(function (d) {   // deals already in the required country count too
      var t = " " + String(d.country || "").toLowerCase() + " ", w = crit.mustIn.toLowerCase();
      if ((t.indexOf(w) >= 0 || (w === "canada" && /nova scotia|ontario|quebec|british columbia|alberta|new brunswick|halifax|toronto|montreal|vancouver/.test(t))) &&
        !local.some(function (x) { return x.company === d.company; })) local.push(d);
    });
    var where = crit && crit.mustIn ? "Investments in " + crit.mustIn : "Local investments";
    if (!local.length && !i.check_size_link && !(crit && crit.any)) return "";
    return "<h4>References" + ast("references") + "</h4><ul class=\"refs\"><li><b>Cheque size:</b> " +
      (i.check_size ? esc(i.check_size) + (i.check_size_link ? " " + link(i.check_size_link, "(source)") : "") : '<span class="muted">not found</span>') +
      "</li><li><b>" + esc(where) + ":</b> " + (local.length ? local.map(function (d) {
        return link(d.link, d.company) + agg(d) + ' <span class="muted">' + esc([d.round, monthName(d.month), d.country].filter(Boolean).join(", ")) + "</span>";
      }).join("; ") : '<span class="muted">none sourced</span>') + "</li><li><b>Recent investments:</b> see Last deals</li></ul>";
  }
  function investorBody(i, withCopy) {
    var pa = i.partner;
    return '<p class="meta">' + pill(kind(i), "g") + (i.type_label ? "" : ast(GROUP_TERM[i.group])) + " " + pill(STATUS[i.status] + " · " + ago(i), "s-" + i.status) + ast("status") +
      ' <span class="fit">Fit <b>' + esc(i.score) + " / 10</b>" + ast("fit") + "</span> · Tier <b>" + esc(i.tier) + "</b>" + ast("tier") +
      (i.hq_country ? " · " + esc(i.hq_country) : "") + "</p>" +
      (i.why_fit ? '<p class="why">' + esc(i.why_fit) + "</p>" : "") + criteriaBlock(i) +
      '<div class="facts">' + (i.stages ? "<span><b>Stages" + ast("stage") + "</b> " + esc([].concat(i.stages).join(", ")) + "</span>" : "") +
      (i.check_size ? "<span><b>Check size" + ast("check") + "</b> " + esc(i.check_size) + "</span>" : "") +
      ((i.from_companies || []).length ? "<span><b>Backed companies like yours</b> " + esc(i.from_companies.join(", ")) + "</span>" : "") + "</div>" +
      "<h4>Partner" + ast("partner") + " to contact</h4>" + (pa ? "<p>" + link(pa.link, pa.name) + (pa.title ? ", " + esc(pa.title) : "") +
        (pa.why ? '<br><span class="muted">' + esc(pa.why) + "</span>" : "") + "</p>" : '<p class="muted">Partner not found yet. Use the firm\'s team page.</p>') +
      (i.website ? "<p>Firm: " + link(i.website, host(i.website) || i.website) + "</p>" : "") +
      ((i.warm || []).length ? "<h4>Who can introduce you" + ast("warm") + "</h4><ul>" + i.warm.map(function (w) {
        return "<li>" + esc(w.name) + (w.how ? ' <span class="muted">' + esc(w.how) + "</span>" : "") + "</li>";
      }).join("") + "</ul>" : "") +
      "<h4>Last deals</h4>" + deals(i) + references(i) +
      "<h4>Outreach steps</h4>" + (list(i.outreach_steps, true) || '<p class="muted">No steps.</p>') +
      email(i, withCopy) +
      "<h4>Why this score" + ast("fit") + "</h4>" + reasons(i);
  }

  function panel(i) {
    if (!i) return '<p class="muted">Select an investor.</p>';
    return '<article class="panel"><h3>' + esc(i.name) + "</h3>" + investorBody(i, true) + "</article>";
  }

  /* "Start here": the three investors to contact first, as cards. */
  function top3(p) {
    var top = p.investors.filter(function (i) { return i.tier !== "Cut"; }).slice(0, 3);
    if (!top.length) return "";
    return '<div class="top3">' + top.map(function (i, n) {
      return '<button type="button" class="card3" data-key="' + esc(i.key) + '"><span class="rank">' + (n + 1) + '</span><span class="c3-b"><b>' + esc(i.name) +
        "</b><small>" + esc(kind(i)) + " · Fit " + esc(i.score) + "/10 · Tier " + esc(i.tier) + " · " + esc(STATUS[i.status]) + "</small><span>" +
        esc(i.why_fit || "") + "</span>" + (i.partner ? '<span class="who">Contact: ' + esc(i.partner.name) + "</span>" : "") + "</span></button>";
    }).join("") + "</div>";
  }

  function programs(p) {
    if (!p.programs.length) return '<p class="muted">' + esc(p.coverage || "No government programs found.") + "</p>";
    return p.programs.map(function (g) {
      return '<div class="card"><h4>' + link(g.link, g.name) + " " + pill(g.status, "p-" + g.status) +
        (g.stealth_ok ? ' <span class="badge">Stealth OK</span>' + ast("stealth") : "") + agg(g) +
        '</h4><p class="muted">' + esc([g.government, [g.state, g.country].filter(Boolean).join(", "),
          g.deadline && "deadline " + g.deadline].filter(Boolean).join(" · ")) + "</p><p>" +
        esc([g.kind, g.amount, g.stages].filter(Boolean).join(" · ")) + "</p>" +
        (g.eligibility ? "<p><b>Who can apply:</b> " + esc(g.eligibility) + "</p>" : "") +
        (g.stealth_note ? '<p class="muted">' + esc(g.stealth_note) + "</p>" : "") +
        ((g.apply_steps || []).length ? "<p><b>How to apply</b></p>" + list(g.apply_steps, true) : "") + "</div>";
    }).join("");
  }

  function companies(p) {
    if (!p.companies.length) return '<p class="muted">No similar companies with a dated, sourced round were found.</p>';
    return '<ul class="clist">' + p.companies.map(function (c) {
      return "<li>" + link(c.link, c.name) + agg(c) + " · " + esc([c.round, monthName(c.month), c.amount, c.country].filter(Boolean).join(", ")) +
        (c.description ? '<br><span class="muted">' + esc(c.description) + "</span>" : "") + "<br>Investors: " +
        esc((c.investors || []).map(function (x) { return x.name + (x.role === "lead" ? " (lead)" : ""); }).join(", ") || "not public") + ast("lead") + "</li>";
    }).join("") + "</ul>";
  }

  function filings(p) {
    var note = p.coverage ? '<p class="muted">' + esc(p.coverage) + "</p>" : "";
    if (!p.filings.length) return note || '<p class="muted">No public filings found.</p>';
    return note + '<p class="muted">Official funding filings' + ast("filing") + " in your space.</p><ul class=\"clist\">" + p.filings.map(function (f) {
      return "<li>" + esc(FILING_COUNTRY[f.country] || f.country) + " · " + link(f.link, f.company) + " · " +
        esc([f.form, monthName(f.month), f.amount].filter(Boolean).join(", ")) +
        ((f.investors || []).length ? "<br>Investors named: " + esc(f.investors.join(", ")) : "") + "</li>";
    }).join("") + "</ul>";
  }

  function others(p) {
    if (!p.other_countries.length) return '<p class="muted">No other countries stood out.</p>';
    var byKey = {};
    p.investors.forEach(function (i) { byKey[i.key] = i.name; });
    return p.other_countries.map(function (o) {
      var inv = (o.investor_keys || []).map(function (k) { return byKey[k]; }).filter(Boolean);
      return '<div class="card"><h4>' + esc(o.country) + "</h4><p>" + esc(o.why) + (o.why_link ? " " + link(o.why_link, "(source)") : "") + "</p>" +
        (inv.length ? "<p><b>Investors:</b> " + esc(inv.join(", ")) + "</p>" : "") +
        ((o.program_names || []).length ? "<p><b>Programs:</b> " + esc(o.program_names.join(", ")) + "</p>" : "") + "</div>";
    }).join("");
  }

  function plan(p) {
    if (!p.outreach_plan.length) return '<p class="muted">No plan.</p>';
    return '<div class="weeks">' + p.outreach_plan.map(function (w) {
      return '<div class="week"><h4>Week ' + esc(w.week) + ": " + esc(w.title) + "</h4>" + list(w.actions, false) + "</div>";
    }).join("") + "</div>";
  }

  function glossary() {
    var keys = Object.keys(GLOSS);
    if (!keys.length) return "";
    return '<dl class="gloss">' + keys.map(function (k) {
      return '<div id="g-' + esc(k) + '"><dt>' + esc(GLOSS[k].term) + "*</dt><dd>" + esc(GLOSS[k].text) + "</dd></div>";
    }).join("") + "</dl>";
  }

  function sourcesList(p) {
    return (p.sources || []).length ? '<ol class="srcs">' + p.sources.map(function (s) {
      return "<li>" + link(s.link, s.title || s.link) + (s.checked === "search" ? ' <span class="muted">(search result)</span>' : "") + "</li>";
    }).join("") + "</ol>" : '<p class="muted">None.</p>';
  }

  var SECTIONS = [["programs", "Government programs"], ["companies", "Similar companies and their investors"], ["filings", "Public filings"],
    ["countries", "Also worth a look: other countries"], ["plan", "Week-by-week outreach plan"], ["glossary", "Glossary: terms marked *"],
    ["sources", "Sources"]];

  function shown() {
    var off = crit && crit.sections ? crit.sections : {};
    return SECTIONS.filter(function (x) {
      return !((x[0] === "programs" && off.programs === false) || (x[0] === "filings" && off.filings === false) || (x[0] === "countries" && off.other_countries === false));
    });
  }
  function nav() {
    return '<nav class="secnav" aria-label="Sections"><a href="#investors">Investors</a>' + shown().map(function (s) {
      return '<a href="#' + s[0] + '">' + esc(s[1].split(":")[0].replace(" and their investors", "")) + "</a>";
    }).join("") + "</nav>";
  }

  function sections(p) {
    var body = { programs: programs(p), companies: companies(p), filings: filings(p), countries: others(p), plan: plan(p),
      glossary: glossary(), sources: sourcesList(p) };
    return (p.coverage && !(crit && crit.any) ? '<p class="note">' + esc(p.coverage) + "</p>" : "") + shown().map(function (x, n) {
      return '<details class="sec" id="' + x[0] + '"' + (n < 2 || x[0] === "plan" ? " open" : "") + "><summary>" + esc(x[1]) + "</summary>" + body[x[0]] + "</details>";
    }).join("");
  }

  function footer(p) {
    var f = p.integrity && p.integrity.sha256;
    return '<footer class="foot"><p>Every deal, company, program and filing links to its source and has a month; items without both are left out. ' +
      "No email addresses or phone numbers are collected. Research, not investment advice.</p>" +
      (f ? '<p class="muted">Data fingerprint' + ast("fingerprint") + ': <code title="' + esc(f) + '">' + esc(f.slice(0, 16)) + "…</code> · check with <code>render.py --verify</code></p>" : "") + "</footer>";
  }

  function printInvestors(items) {
    if (!items.length) return '<p class="muted">None found.</p>';
    return items.map(function (i) { return '<div class="pinv"><h3>' + esc(i.name) + "</h3>" + investorBody(i, false) + "</div>"; }).join("");
  }

  function glanceTable(items) {
    return '<table class="glance"><thead><tr><th>#</th><th>Investor</th><th>Type</th><th>Tier*</th><th>Fit*</th><th>Status*</th><th>Partner* to contact</th></tr></thead><tbody>' +
      items.map(function (i, n) {
        return "<tr><td>" + (n + 1) + "</td><td><b>" + esc(i.name) + "</b></td><td>" + esc(GROUPS[i.group]) + "</td><td>" + esc(i.tier) + "</td><td>" + esc(i.score) +
          "</td><td>" + esc(STATUS[i.status]) + "</td><td>" + esc(i.partner ? i.partner.name : "-") + "</td></tr>";
      }).join("") + "</tbody></table>";
  }

  function printReport(p) {
    var top = p.investors.filter(function (i) { return i.tier !== "Cut"; }).slice(0, 10);
    var start = top.length ? "<h3>Contact first</h3><ol>" + top.map(function (i) {
      return "<li><b>" + esc(i.name) + "</b> (" + esc(i.tier) + ", " + esc(STATUS[i.status]) + ") — " + esc(i.outreach_steps[0] || "") + "</li>";
    }).join("") + "</ol><h3>All investors at a glance</h3>" + glanceTable(p.investors) : "<p>" + esc(p.investors.length
      ? "No active investors: every investor found has no deal in the last 24 months. See sections 2 and 3."
      : emptyState()) + "</p>";
    var invSecs = crit && crit.types && crit.types.length ? typeFilters(p.investors).map(function (f) {
      return [esc(f[1]), printInvestors(filterInvestors(p.investors, f[0]))];
    }) : [["Private VC firms", printInvestors(filterInvestors(p.investors, "private_vc"))],
      ["Government &amp; public funds", printInvestors(filterInvestors(p.investors, "gov_public").concat(filterInvestors(p.investors, "other")))]];
    var off = crit && crit.sections ? crit.sections : {};
    var secs = [["Start here", start]].concat(invSecs,
      off.programs === false ? [] : [["Government programs", programs(p)]],
      [["Similar companies &amp; their investors", companies(p)]],
      off.filings === false ? [] : [["Public filings", filings(p)]],
      off.other_countries === false ? [] : [["Also worth a look", others(p)]],
      [["Outreach plan", plan(p)], ["Sources", '<div class="psrc">' + sourcesList(p) + "</div>"], ["Glossary: terms marked *", glossary()]]
    ).map(function (x, n) { return [(n + 1) + ". " + x[0], x[1]]; });
    return '<div class="report">' + header(p) + tiles(p) + secs.map(function (s) {
      return '<section class="psec"><h2>' + s[0] + "</h2>" + s[1] + "</section>";
    }).join("") + footer(p) + "</div>";
  }

  function emptyState() {
    return "No investors were found for this brief. Try broader sector words, a nearby stage, or \"investors from: anywhere\", then run VC Radar again.";
  }

  return { esc: esc, header: header, tiles: tiles, filters: filters, filterInvestors: filterInvestors, searchInvestors: searchInvestors,
    investorList: investorList, panel: panel, top3: top3, nav: nav, sections: sections, footer: footer, glossary: glossary,
    printReport: printReport, emptyState: emptyState, setGlossary: setGlossary, setCriteria: setCriteria };
});
