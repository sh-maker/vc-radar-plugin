/* VC Radar views: HTML strings from RadarCore.prepare() output. Every data string goes through esc();
   only http(s) links become <a>. Works in the browser (window.RadarUI) and in Node (module.exports). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RadarUI = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var GROUPS = { private_vc: "Private VC", gov_public: "Government / public fund", other: "Other" };
  var STATUS = { ACTIVE: "Active", SLOW: "Slow", QUIET: "Quiet" };
  var FILTERS = [["all", "All"], ["private_vc", "Private VC"], ["gov_public", "Gov / public fund"],
    ["other", "Other"], ["active", "Active only"], ["tier_a", "Tier A"]];
  var FILING_COUNTRY = { IN: "India", US: "United States", CA: "Canada" };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function link(url, text) {
    var u = String(url || "");
    return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(u)
      ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(text || u) + "</a>" : esc(text || "");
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

  function header(p) {
    var b = p.brief || {};
    var bits = [b.stage, b.sector, [b.state, b.country].filter(Boolean).join(", "), b.round_size && "raising " + b.round_size];
    return '<div class="head-text"><h1>' + esc(b.company || "Your startup") + '</h1><p>' + esc(b.oneliner || "") +
      '</p><p class="muted">' + esc(bits.filter(Boolean).join(" · ")) + " · researched " + esc(p.generated || "") + "</p></div>";
  }

  function tiles(p) {
    var s = p.summary;
    return '<div class="tiles">' + [[s.investors, "investors"], [s.active, "active now"], [s.gov_public, "gov / public funds"],
      [s.programs_open, "gov programs open"], [s.companies, "similar companies"]].map(function (t) {
      return '<div class="tile"><b>' + t[0] + "</b><span>" + t[1] + "</span></div>";
    }).join("") + "</div>";
  }

  function filters(active) {
    return '<div class="filters" role="toolbar" aria-label="Filter investors">' + FILTERS.map(function (f) {
      return '<button type="button" data-filter="' + f[0] + '" aria-pressed="' + (f[0] === active) + '"' +
        (f[0] === active ? ' class="on"' : "") + ">" + f[1] + "</button>";
    }).join("") + "</div>";
  }

  function filterInvestors(items, key) {
    return (items || []).filter(function (i) {
      if (key === "private_vc" || key === "gov_public" || key === "other") return i.group === key;
      if (key === "active") return i.status === "ACTIVE";
      if (key === "tier_a") return i.tier === "A";
      return true;
    });
  }

  function investorList(items, selectedKey, emptyText) {
    if (!items || !items.length) return '<div class="empty">' + esc(emptyText || emptyState()) + "</div>";
    return '<ul class="inv-list">' + items.map(function (i) {
      return '<li><button type="button" data-key="' + esc(i.key) + '" class="row' + (i.key === selectedKey ? " on" : "") +
        '"><span class="tier t-' + esc(i.tier) + '">' + esc(i.tier) + '</span><span class="nm"><b>' + esc(i.name) +
        "</b><small>" + esc(GROUPS[i.group]) + (i.partner ? " · " + esc(i.partner.name) : "") + '</small></span><span class="st s-' +
        esc(i.status) + '">' + esc(STATUS[i.status]) + "<small>" + esc(ago(i)) + "</small></span></button></li>";
    }).join("") + "</ul>";
  }

  function deals(i) {
    if (!i.deals.length) return '<p class="muted">No dated deal with a source link.</p>';
    return "<ul>" + i.deals.map(function (d) {
      return "<li>" + esc(monthName(d.month)) + ": " + link(d.link, d.company) + (d.round ? ", " + esc(d.round) : "") +
        (d.role === "lead" ? " (led)" : "") + "</li>";
    }).join("") + "</ul>";
  }

  function reasons(i) {
    return '<table class="reasons">' + (i.reasons || []).map(function (r) {
      return "<tr><td>" + esc(r.label) + "</td><td>" + r.points + "/" + r.max + '</td><td class="muted">' + esc(r.why) + "</td></tr>";
    }).join("") + "</table>";
  }

  function email(i, withCopy) {
    var lines = (i.email && i.email.lines) || [];
    if (!lines.length) return "";
    var text = (i.email.subject ? "Subject: " + i.email.subject + "\n\n" : "") +
      (i.partner ? "Hi " + String(i.partner.name).split(" ")[0] + ",\n\n" : "") + lines.join("\n");
    return '<div class="email"><pre>' + esc(text) + "</pre>" +
      (withCopy ? '<button type="button" data-copy="' + esc(text) + '">Copy email</button>' : "") + "</div>";
  }

  function investorBody(i, withCopy) {
    var pa = i.partner;
    return '<p class="meta">' + esc(GROUPS[i.group]) + " · " + esc(STATUS[i.status]) + " (" + esc(ago(i)) + ") · Fit <b>" + i.score +
      " / 10</b> · Tier " + esc(i.tier) + (i.hq_country ? " · " + esc(i.hq_country) : "") + "</p>" +
      (i.why_fit ? "<p>" + esc(i.why_fit) + "</p>" : "") +
      "<h4>Who to contact</h4>" + (pa ? "<p>" + link(pa.link, pa.name) + (pa.title ? ", " + esc(pa.title) : "") +
        (pa.why ? '<br><span class="muted">' + esc(pa.why) + "</span>" : "") + "</p>" : '<p class="muted">Partner not found yet. Use the firm\'s team page.</p>') +
      (i.website ? "<p>Firm: " + link(i.website, i.website) + "</p>" : "") +
      ((i.warm || []).length ? "<h4>Who can introduce you</h4><ul>" + i.warm.map(function (w) {
        return "<li>" + esc(w.name) + (w.how ? ' <span class="muted">' + esc(w.how) + "</span>" : "") + "</li>";
      }).join("") + "</ul>" : "") +
      "<h4>Last deals</h4>" + deals(i) +
      "<h4>Outreach steps</h4>" + (list(i.outreach_steps, true) || '<p class="muted">No steps.</p>') +
      email(i, withCopy) +
      "<h4>Why this score</h4>" + reasons(i);
  }

  function panel(i) {
    if (!i) return '<p class="muted">Select an investor.</p>';
    return '<article class="panel"><h3>' + esc(i.name) + "</h3>" + investorBody(i, true) + "</article>";
  }

  function programs(p) {
    if (!p.programs.length) return '<p class="muted">' + esc(p.coverage || "No government programs found.") + "</p>";
    return p.programs.map(function (g) {
      return '<div class="card"><h4>' + link(g.link, g.name) + (g.stealth_ok ? ' <span class="badge">Stealth OK</span>' : "") +
        '</h4><p class="muted">' + esc([g.government, [g.state, g.country].filter(Boolean).join(", "), g.status,
          g.deadline && "deadline " + g.deadline].filter(Boolean).join(" · ")) + "</p><p>" +
        esc([g.kind, g.amount, g.stages].filter(Boolean).join(" · ")) + "</p>" +
        (g.eligibility ? "<p><b>Who can apply:</b> " + esc(g.eligibility) + "</p>" : "") +
        (g.stealth_note ? '<p class="muted">' + esc(g.stealth_note) + "</p>" : "") +
        ((g.apply_steps || []).length ? "<p><b>How to apply</b></p>" + list(g.apply_steps, true) : "") + "</div>";
    }).join("");
  }

  function companies(p) {
    if (!p.companies.length) return '<p class="muted">No similar companies with a dated, sourced round were found.</p>';
    return "<ul>" + p.companies.map(function (c) {
      return "<li>" + link(c.link, c.name) + " · " + esc([c.round, monthName(c.month), c.amount, c.country].filter(Boolean).join(", ")) +
        (c.description ? '<br><span class="muted">' + esc(c.description) + "</span>" : "") + "<br>Investors: " +
        esc((c.investors || []).map(function (x) { return x.name + (x.role === "lead" ? " (lead)" : ""); }).join(", ") || "not public") + "</li>";
    }).join("") + "</ul>";
  }

  function filings(p) {
    var note = p.coverage ? '<p class="muted">' + esc(p.coverage) + "</p>" : "";
    if (!p.filings.length) return note || '<p class="muted">No public filings found.</p>';
    return note + "<ul>" + p.filings.map(function (f) {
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
    return p.outreach_plan.map(function (w) {
      return "<h4>Week " + esc(w.week) + ": " + esc(w.title) + "</h4>" + list(w.actions, false);
    }).join("");
  }

  function sections(p) {
    var parts = [["Government programs", programs(p)], ["Similar companies and their investors", companies(p)],
      ["Public filings", filings(p)], ["Also worth a look: other countries", others(p)], ["Week-by-week outreach plan", plan(p)]];
    return (p.coverage ? '<p class="note">' + esc(p.coverage) + "</p>" : "") + parts.map(function (x) {
      return '<details class="sec"><summary>' + esc(x[0]) + "</summary>" + x[1] + "</details>";
    }).join("");
  }

  function printInvestors(items) {
    if (!items.length) return '<p class="muted">None found.</p>';
    return items.map(function (i) { return '<div class="pinv"><h3>' + esc(i.name) + "</h3>" + investorBody(i, false) + "</div>"; }).join("");
  }

  function printReport(p) {
    var top = p.investors.filter(function (i) { return i.tier !== "Cut"; }).slice(0, 10);
    var start = top.length ? "<ol>" + top.map(function (i) {
      return "<li><b>" + esc(i.name) + "</b> (" + esc(i.tier) + ", " + esc(STATUS[i.status]) + ") — " + esc(i.outreach_steps[0] || "") + "</li>";
    }).join("") + "</ol>" : "<p>" + esc(p.investors.length
      ? "No active investors: every investor found has no deal in the last 24 months. See sections 2 and 3."
      : emptyState()) + "</p>";
    var secs = [
      ["1. Start here", start],
      ["2. Private VC firms", printInvestors(filterInvestors(p.investors, "private_vc"))],
      ["3. Government &amp; public funds", printInvestors(filterInvestors(p.investors, "gov_public").concat(filterInvestors(p.investors, "other")))],
      ["4. Government programs", programs(p)],
      ["5. Similar companies &amp; their investors", companies(p)],
      ["6. Public filings", filings(p)],
      ["7. Also worth a look", others(p)],
      ["8. Outreach plan", plan(p)],
      ["9. Sources", (p.sources || []).length ? "<ul>" + p.sources.map(function (s) {
        return "<li>" + link(s.link, s.title || s.link) + (s.checked === "search" ? ' <span class="muted">(search result)</span>' : "") + "</li>";
      }).join("") + "</ul>" : '<p class="muted">None.</p>']
    ];
    return '<div class="report">' + header(p) + tiles(p) + secs.map(function (s) {
      return '<section class="psec"><h2>' + s[0] + "</h2>" + s[1] + "</section>";
    }).join("") + "</div>";
  }

  function emptyState() {
    return "No investors were found for this brief. Try broader sector words, a nearby stage, or \"investors from: anywhere\", then run VC Radar again.";
  }

  return { esc: esc, header: header, tiles: tiles, filters: filters, filterInvestors: filterInvestors,
    investorList: investorList, panel: panel, sections: sections, printReport: printReport, emptyState: emptyState };
});
