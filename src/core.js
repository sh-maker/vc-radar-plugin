/* VC Radar core: source checks, status, score, tier, summary and CSV. Pure functions, no DOM.
   Scoring is an exact port of the old app's engine/scoring.py (score_firm), including Python's rounding.
   Works in the browser (window.RadarCore) and in Node (module.exports). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RadarCore = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var ACTIVE_MONTHS = 12, QUIET_MONTHS = 24;
  var EMAIL = /[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}/i;
  var PHONE = /\+?\d[\d\s().-]{8,}\d/;
  var ISO_DATE = /^\d{4}-\d{2}(-\d{2})?$/;
  var LINK_KEYS = { link: 1, why_link: 1, website: 1 };
  var ROUND_ALIASES = [
    ["pre-seed", ["pre-seed", "pre seed", "preseed", "angel", "friends"]],
    ["seed", ["seed"]],
    ["series a", ["series a", "series-a"]],
    ["series b", ["series b", "series-b"]],
    ["growth", ["series c", "series d", "series e", "growth", "late"]]
  ];
  var REGIONS = {
    "europe": ["united kingdom", "uk", "england", "germany", "france", "netherlands", "spain", "italy", "sweden",
      "denmark", "norway", "finland", "ireland", "switzerland", "belgium", "austria", "portugal", "poland",
      "estonia", "czech", "luxembourg", "europe"],
    "southeast asia": ["singapore", "indonesia", "vietnam", "thailand", "malaysia", "philippines", "southeast asia"],
    "middle east": ["united arab emirates", "uae", "dubai", "abu dhabi", "saudi arabia", "qatar", "bahrain", "israel",
      "kuwait", "oman", "middle east"],
    "united states": ["united states", "usa", "us", "u.s.", "america"],
    "united kingdom": ["united kingdom", "uk", "england", "london"]
  };
  var ANYWHERE = ["", "anywhere", "any", "global", "worldwide", "all"];
  var COVERED = ["india", "in", "bharat", "united states", "usa", "us", "u.s.", "u.s.a.", "america",
    "united states of america", "canada", "ca"];
  var TIER_ORDER = { A: 0, B: 1, C: 2, Cut: 3 };

  /* Python's round(): halves go to the nearest even number. */
  function pyRound(x) {
    var f = Math.floor(x), d = x - f;
    if (Math.abs(d - 0.5) < 1e-9) return f % 2 === 0 ? f : f + 1;
    return Math.round(x);
  }

  function parseMonth(s) {
    var m = /^(\d{4})-(\d{1,2})/.exec(String(s == null ? "" : s).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2];
    return mo >= 1 && mo <= 12 && y > 1990 && y < 2100 ? { y: y, m: mo } : null;
  }

  function monthsSince(month, today) {
    var a = parseMonth(month), t = parseMonth(today);
    return a && t ? (t.y - a.y) * 12 + (t.m - a.m) : null;
  }

  function normRound(r) {
    var t = String(r || "").toLowerCase();
    for (var i = 0; i < ROUND_ALIASES.length; i++) {
      var name = ROUND_ALIASES[i][0], keys = ROUND_ALIASES[i][1];
      for (var j = 0; j < keys.length; j++) {
        if (t.indexOf(keys[j]) >= 0) return name === "seed" && t.indexOf("pre") >= 0 ? "pre-seed" : name;
      }
    }
    return "";
  }

  function words(s) {
    var t = String(s || "").toLowerCase().replace(/&/g, " and "), out = {};
    (t.match(/[a-z0-9]+/g) || []).forEach(function (w) {
      if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
      if (["and", "the", "of", "for"].indexOf(w) < 0) out[w] = 1;
    });
    return out;
  }

  function briefWords(brief) {
    var w = {};
    ["sector", "keywords", "oneliner"].forEach(function (k) { Object.assign(w, words(brief[k] || "")); });
    ["platform", "company", "startup", "software", "build", "help", "with", "that", "your"].forEach(function (x) {
      delete w[x];
    });
    return w;
  }

  function overlap(a, b) { for (var k in a) if (b[k]) return true; return false; }

  function regionTargets(from) {
    var parts = String(from || "").split(/,|;|\/|\band\b|\bor\b/).map(function (x) { return x.trim().toLowerCase(); })
      .filter(Boolean);
    if (!parts.length || parts.some(function (x) { return ANYWHERE.indexOf(x) >= 0; })) return [];
    return parts.map(function (x) { return REGIONS[x] || [x]; });
  }

  function inRegion(place, targets) {
    var t = " " + String(place || "").toLowerCase().replace(/[^a-z.]+/g, " ") + " ";
    return targets.some(function (names) { return names.some(function (n) { return t.indexOf(" " + n + " ") >= 0; }); });
  }

  function isLink(u) { return /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(String(u || "")); }

  /* A phone number is a long digit run that is not a date or a year range ("2016-04-01", "2025 - 2026"). */
  function hasPhone(v) {
    var t = v.replace(/\b\d{4}-\d{1,2}(-\d{1,2})?\b/g, " ").replace(/\b\d{4}\s*[-–]\s*\d{2,4}\b/g, " ");
    return PHONE.test(t);
  }

  /* Blank any string that carries an email address or a phone number; blank non-http links. */
  function scrub(v, key) {
    if (typeof v === "string") {
      if (LINK_KEYS[key]) return isLink(v) ? v : "";
      if (EMAIL.test(v) || (!ISO_DATE.test(v.trim()) && hasPhone(v))) return "";
      return v;
    }
    if (Array.isArray(v)) return v.map(function (x) { return scrub(x, key); });
    if (v && typeof v === "object") {
      var o = {};
      for (var k in v) o[k] = scrub(v[k], k);
      return o;
    }
    return v;
  }

  function arr(v) { return Array.isArray(v) ? v : []; }
  function strs(v) {
    if (typeof v === "string") return v.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    return arr(v).filter(function (x) { return x != null && typeof x !== "object"; }).map(String);
  }
  function str(v) { return v == null || typeof v === "object" ? "" : String(v); }
  function slug(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }
  function norm(s) { return String(s || "").toLowerCase().replace(/\(sample\)/g, "").replace(/[^a-z0-9]+/g, " ").trim(); }

  /* Coerce every list and text field to the shape the views expect, so one odd value never blanks the page. */
  function shape(d) {
    d = d && typeof d === "object" && !Array.isArray(d) ? d : {};
    d.brief = d.brief && typeof d.brief === "object" ? d.brief : {};
    ["companies", "investors", "programs", "filings", "other_countries", "outreach_plan", "sources"].forEach(function (k) {
      d[k] = arr(d[k]).filter(function (x) { return x && typeof x === "object"; });
    });
    d.companies.forEach(function (c) { c.investors = arr(c.investors).filter(function (x) { return x && x.name; }); });
    d.programs.forEach(function (g) { g.apply_steps = strs(g.apply_steps); });
    d.filings.forEach(function (f) { f.investors = strs(f.investors); });
    d.other_countries.forEach(function (o) { o.investor_keys = strs(o.investor_keys); o.program_names = strs(o.program_names); });
    d.outreach_plan.forEach(function (w) { w.actions = strs(w.actions); });
    d.investors.forEach(function (i) {
      i.deals = arr(i.deals).filter(function (x) { return x && typeof x === "object"; });
      i.warm = arr(i.warm).filter(function (x) { return x && x.name; });
      i.outreach_steps = strs(i.outreach_steps);
      if (i.from_companies !== undefined) i.from_companies = strs(i.from_companies);
      var e = i.email && typeof i.email === "object" ? i.email : {};
      i.email = { subject: str(e.subject), lines: strs(e.lines) };
      if (i.partner && typeof i.partner !== "object") i.partner = null;
    });
    return d;
  }

  /* "2026-9" -> "2026-09"; null when not a month or after today. */
  function goodMonth(m, today) {
    var p = parseMonth(m);
    if (!p) return null;
    var mm = p.y + "-" + (p.m < 10 ? "0" : "") + p.m;
    return today && parseMonth(today) && monthsSince(mm, today) < 0 ? null : mm;
  }

  function clean(raw, today) {
    var d = scrub(shape(JSON.parse(JSON.stringify(raw || {}))), "");
    var dropped = { deals: 0, companies: 0, programs: 0, filings: 0 };
    function keep(list, kind, extra) {
      var out = (list || []).filter(function (x) {
        var mm = isLink(x.link) && goodMonth(x.month, today);
        if (mm) x.month = mm;
        return mm && (!extra || extra(x));
      });
      if (kind) dropped[kind] += (list || []).length - out.length;
      return out;
    }
    d.companies = keep(d.companies, "companies", function (c) { return c.name; });
    d.programs = keep(d.programs, "programs", function (p) { return p.name; });
    d.filings = keep(d.filings, "filings", function (f) { return f.company; });
    d.investors = (d.investors || []).filter(function (i) { return i && i.name; }).map(function (i) {
      var deals = keep(i.deals, "deals", function (x) { return x.company; });
      deals.sort(function (a, b) { return a.month < b.month ? 1 : a.month > b.month ? -1 : 0; });
      i.deals = deals.slice(0, 3);
      if (i.partner && !(i.partner.name && String(i.partner.name).trim())) i.partner = null;
      return i;
    });
    d.sources = (d.sources || []).filter(function (s) { return s && isLink(s.link); });
    ["other_countries", "outreach_plan"].forEach(function (k) { d[k] = d[k] || []; });
    return { data: d, dropped: dropped };
  }

  function statusOf(inv, today) {
    var deals = (inv.deals || []).filter(function (x) { return parseMonth(x.month); }).slice()
      .sort(function (a, b) { return a.month < b.month ? 1 : a.month > b.month ? -1 : 0; });
    if (!deals.length) return { status: "QUIET", last_deal: null, months_since: null };
    var m = monthsSince(deals[0].month, today);
    var s = m <= ACTIVE_MONTHS ? "ACTIVE" : m <= QUIET_MONTHS ? "SLOW" : "QUIET";
    return { status: s, last_deal: deals[0].month, months_since: m };
  }

  function plural(n, one, many) { return n === 1 ? one : many; }

  function scoreInvestor(inv, brief, today) {
    var reasons = [], pts = 0, m = inv.months_since, deals = inv.deals || [];
    var rec;
    if (m == null) { rec = 0; reasons.push(["Recency", 0, 30, "no dated deal with a link"]); }
    else {
      rec = m <= 3 ? 30 : Math.max(0, pyRound(30 * (1 - (m - 3) / 21.0)));
      reasons.push(["Recency", rec, 30, "last deal " + m + " month" + plural(m, "", "s") + " ago"]);
    }
    pts += rec;

    var n = (inv.from_companies || []).length;
    var rel = n === 0 ? 0 : n === 1 ? 12 : n === 2 ? 20 : 25;
    reasons.push(["Backed companies like yours", rel, 25,
      n ? n + " comparable compan" + plural(n, "y", "ies") : "none found"]);
    pts += rel;

    var bw = briefWords(brief || {}), hits = 0;
    deals.forEach(function (d) { if (overlap(bw, words((d.sector || "") + " " + (d.description || "")))) hits++; });
    var sec = deals.length ? pyRound(15 * hits / 3.0) : 0;
    reasons.push(["Sector of recent deals", sec, 15, hits + " of last " + deals.length + " in your space"]);
    pts += sec;

    var want = normRound((brief || {}).stage);
    var stHits = deals.filter(function (d) { return want && normRound(d.round) === want; }).length;
    var stg = deals.length ? pyRound(15 * stHits / 3.0) : 0;
    reasons.push(["Stage of recent deals", stg, 15, stHits + " of last " + deals.length + " at " + (want || "your stage")]);
    pts += stg;

    var need = String((brief || {}).lead || "").toLowerCase(), ld;
    var led = (inv.led_count || 0) + deals.filter(function (d) { return String(d.role || "").toLowerCase() === "lead"; }).length;
    if (need.indexOf("no lead") >= 0 || need.indexOf("have") >= 0) { ld = 10; reasons.push(["Can lead", 10, 10, "you already have a lead"]); }
    else {
      ld = led ? 10 : 3;
      reasons.push(["Can lead", ld, 10, led ? "led " + led + " recent round" + plural(led, "", "s") : "no lead seen"]);
    }
    pts += ld;

    var warm = inv.warm || [];
    var wm = warm.length ? 5 : 0;
    reasons.push(["Warm path", wm, 5, warm.length ? warm.length + " connection" + plural(warm.length, "", "s") : "none yet"]);
    pts += wm;

    var targets = regionTargets((brief || {}).investors_from), hq = inv.hq_country || "", geo, why;
    if (!targets.length) { geo = 10; why = "you take investors from anywhere"; }
    else if (inRegion(hq, targets)) { geo = 10; why = "based in " + hq; }
    else {
      var hit = deals.filter(function (d) { return inRegion(d.country, targets); })[0];
      if (hit) { geo = 10; why = "invests in " + hit.country; }
      else { geo = 0; why = hq ? "based in " + hq : "no sourced sign of your region"; }
    }
    reasons.push(["Invests in your target region", geo, 10, why]);
    pts += geo;

    var score = Math.max(1, Math.min(10, pyRound(pts / 11.0)));
    var tier = inv.status === "QUIET" ? "Cut" : score >= 8 ? "A" : score >= 6 ? "B" : "C";
    return { score: score, tier: tier, reasons: reasons.map(function (r) {
      return { label: r[0], points: r[1], max: r[2], why: r[3] };
    }) };
  }

  function coverageNote(brief) {
    var c = String((brief || {}).country || "").trim();
    var t = " " + c.toLowerCase().replace(/[^a-z.]+/g, " ") + " ";
    var hit = COVERED.some(function (n) { return n.length > 3 ? t.indexOf(" " + n + " ") >= 0 : t.trim() === n || t.trim() === n.replace(/\./g, ""); });
    if (!c || hit) return "";
    return "Filings and government programs are not covered for " + c + " yet.";
  }

  /* Unique keys (from the name when missing), and the rounds each investor appears in. */
  function linkInvestors(d) {
    var seen = {};
    d.investors.forEach(function (i) {
      var base = slug(i.key) || slug(i.name) || "investor", k = base, n = 2;
      while (seen[k]) k = base + "-" + n++;
      if (k !== i.key) {
        d.other_countries.forEach(function (o) {
          if (i.key && !seen[i.key]) o.investor_keys = o.investor_keys.map(function (x) { return x === i.key ? k : x; });
        });
      }
      seen[k] = 1;
      i.key = k;
      if (!i.from_companies || !i.from_companies.length) {
        var mine = d.companies.filter(function (c) {
          return c.investors.some(function (x) { return norm(x.name) && norm(x.name) === norm(i.name); });
        });
        i.from_companies = mine.map(function (c) { return c.name; });
        if (i.led_count == null) i.led_count = mine.filter(function (c) {
          return c.investors.some(function (x) { return norm(x.name) === norm(i.name) && x.role === "lead"; });
        }).length;
      }
    });
  }

  function prepare(raw, today) {
    var r = clean(raw, today), d = r.data;
    linkInvestors(d);
    d.investors = d.investors.map(function (i) {
      i.group = ["private_vc", "gov_public", "other"].indexOf(i.group) >= 0 ? i.group : "other";
      i.partner = i.partner || null;
      ["warm", "outreach_steps", "from_companies"].forEach(function (k) { i[k] = i[k] || []; });
      i.email = i.email || { subject: "", lines: [] };
      i.led_count = i.led_count || 0;
      var st = statusOf(i, today);
      i.status = st.status; i.last_deal = st.last_deal; i.months_since = st.months_since;
      var sc = scoreInvestor(i, d.brief, today);
      i.score = sc.score; i.tier = sc.tier; i.reasons = sc.reasons;
      return i;
    });
    d.investors.sort(function (a, b) {
      return (TIER_ORDER[a.tier] - TIER_ORDER[b.tier]) || (b.score - a.score) ||
        ((a.months_since == null ? 999 : a.months_since) - (b.months_since == null ? 999 : b.months_since));
    });
    d.summary = {
      investors: d.investors.length,
      active: d.investors.filter(function (i) { return i.status === "ACTIVE"; }).length,
      gov_public: d.investors.filter(function (i) { return i.group === "gov_public"; }).length,
      programs_open: d.programs.filter(function (p) { return p.status === "open" || p.status === "upcoming"; }).length,
      companies: d.companies.length
    };
    d.coverage = coverageNote(d.brief);
    d.dropped = r.dropped;
    d.today = today;
    return d;
  }

  var CSV_HEAD = ["section", "name", "group", "country", "status", "tier", "score", "month", "amount",
    "partner", "partner_link", "why", "steps", "link"];
  var GROUP_NAMES = { private_vc: "Private VC", gov_public: "Government / public fund", other: "Other" };

  function cell(v) {
    var s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCSV(p) {
    var rows = [CSV_HEAD];
    p.investors.forEach(function (i) {
      rows.push(["investor", i.name, GROUP_NAMES[i.group], i.hq_country, i.status, i.tier, i.score, i.last_deal || "",
        i.check_size || "", i.partner ? i.partner.name : "", i.partner ? i.partner.link : "", i.why_fit,
        i.outreach_steps.join(" | "), i.website || (i.deals[0] || {}).link || ""]);
    });
    p.programs.forEach(function (g) {
      rows.push(["program", g.name, g.kind, [g.state, g.country].filter(Boolean).join(", "), g.status, "", "",
        g.month, g.amount, g.government, "", [g.eligibility, g.stealth_ok ? "Stealth OK: " + (g.stealth_note || "yes") : "",
          g.deadline ? "Deadline: " + g.deadline : ""].filter(Boolean).join(" · "), (g.apply_steps || []).join(" | "), g.link]);
    });
    p.companies.forEach(function (c) {
      rows.push(["company", c.name, c.round, c.country, "", "", "", c.month, c.amount, "", "",
        [c.description, "Investors: " + (c.investors || []).map(function (x) {
          return x.name + (x.role === "lead" ? " (lead)" : "");
        }).join(", ")].filter(Boolean).join(" · "), "", c.link]);
    });
    p.filings.forEach(function (f) {
      rows.push(["filing", f.company, f.form, f.country, "", "", "", f.month, f.amount, "", "",
        "Investors named: " + (f.investors || []).join(", "), "", f.link]);
    });
    p.other_countries.forEach(function (o) {
      rows.push(["other_country", o.country, "", o.country, "", "", "", "", "", "", "", o.why,
        (o.investor_keys || []).concat(o.program_names || []).join(" | "), o.why_link || ""]);
    });
    p.outreach_plan.forEach(function (w) {
      rows.push(["outreach", "Week " + w.week + ": " + (w.title || ""), "", "", "", "", "", "", "", "", "", "",
        (w.actions || []).join(" | "), ""]);
    });
    return "﻿" + rows.map(function (r) { return r.map(cell).join(","); }).join("\r\n") + "\r\n";
  }

  return { parseMonth: parseMonth, monthsSince: monthsSince, normRound: normRound, pyRound: pyRound, words: words,
    isLink: isLink, clean: clean, statusOf: statusOf, scoreInvestor: scoreInvestor, coverageNote: coverageNote,
    prepare: prepare, toCSV: toCSV, GROUP_NAMES: GROUP_NAMES };
});
