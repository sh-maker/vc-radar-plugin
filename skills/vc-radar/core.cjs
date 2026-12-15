/* VC Radar core: source checks, status, score, tier, summary and CSV. Pure functions, no DOM.
   Scoring follows the old app's engine/scoring.py (score_firm), including Python's rounding, with three fixes:
   generic words ("ai", "tech", "app"...) no longer count as a sector match, sector/stage shares are taken over the
   deals actually found (up to 3), and a sourced new fund (`new_fund`) counts as recent activity.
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
  /* Words too generic to show two companies are in the same space. */
  var GENERIC = ["ai", "ml", "tech", "technology", "app", "application", "digital", "online", "data", "saas",
    "solution", "service", "system", "tool", "management", "based", "powered", "driven", "smart", "agent", "agentic",
    "automation", "automate", "intelligence", "artificial", "one", "into", "from", "new", "use", "using", "combining",
    "end", "first", "native", "operating", "layer", "infrastructure", "workflow", "b2b", "b2c", "enterprise"];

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
    ["platform", "company", "startup", "software", "build", "help", "with", "that", "your"].concat(GENERIC).forEach(function (x) {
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
      i.local_deals = arr(i.local_deals).filter(function (x) { return x && typeof x === "object"; });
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

  /* ---- Search criteria (brief.criteria, all optional): who may be listed, and what is excluded. ---- */
  var TYPES = {
    vc: ["Private VC", "private_vc"], angel: ["Angel investor", "other"], angel_group: ["Angel group", "other"],
    family_office: ["Family office", "other"], investment_group: ["Investment group", "other"],
    corporate_vc: ["Corporate VC", "other"], accelerator: ["Accelerator", "other"], government: ["Government / public fund", "gov_public"]
  };
  var TYPE_ALIASES = { "private vc": "vc", "venture capital": "vc", "seed fund": "vc", "seed vc": "vc", "angels": "angel",
    "angel investor": "angel", "angel network": "angel_group", "angel groups": "angel_group", "family offices": "family_office",
    "family fund": "family_office", "family owned fund": "family_office", "family-owned fund": "family_office",
    "investment groups": "investment_group", "syndicate": "investment_group", "corporate": "corporate_vc", "cvc": "corporate_vc",
    "accelerators": "accelerator", "incubator": "accelerator", "gov": "government", "gov_public": "government",
    "public fund": "government", "agency": "government", "agencies": "government" };
  function typeKey(t) {
    var k = String(t || "").toLowerCase().trim().replace(/[\s-]+/g, "_");
    if (TYPES[k]) return k;
    var a = TYPE_ALIASES[String(t || "").toLowerCase().trim()];
    return a || "";
  }
  function typeOf(inv) {
    var k = typeKey(inv.type);
    if (k) return k;
    return inv.group === "private_vc" ? "vc" : inv.group === "gov_public" ? "government" : "";
  }
  /* Approximate rates to USD, used only to compare check sizes with the round size. */
  var FX = { usd: 1, cad: 0.73, gbp: 1.27, eur: 1.08, inr: 0.012, aed: 0.27, sar: 0.27, sgd: 0.74, aud: 0.66 };
  function money(v, cur) {
    var t = String(v == null ? "" : v).toLowerCase().replace(/,/g, "");
    var c = (/\b(usd|cad|gbp|eur|inr|aed|sar|sgd|aud)\b/.exec(t) || [])[1] || (/c\$|ca\$/.test(t) ? "cad" : /\$/.test(t) ? "usd" :
      /£/.test(t) ? "gbp" : /€/.test(t) ? "eur" : /₹|\brs\b|lakh|crore/.test(t) ? "inr" : String(cur || "").toLowerCase());
    var out = [], re = /(\d+(?:\.\d+)?)\s*(k|m|mn|million|thousand|lakh|cr|crore|b|bn)?\b/g, m;
    while ((m = re.exec(t))) {
      var n = parseFloat(m[1]), u = m[2] || "";
      n *= u === "k" || u === "thousand" ? 1e3 : u === "m" || u === "mn" || u === "million" ? 1e6 : u === "lakh" ? 1e5 :
        u === "cr" || u === "crore" ? 1e7 : u === "b" || u === "bn" ? 1e9 : 1;
      if (n >= 1000) out.push(n * (FX[c] || 1));
    }
    if (!out.length) return null;
    // "250K-1M" -> 250K..1M; a bare "1-2M" -> the unit of the second number applies to both
    var r = /(\d+(?:\.\d+)?)\s*[-–to]+\s*(\d+(?:\.\d+)?)\s*(k|m|mn|million|lakh|cr|crore)\b/.exec(t);
    if (r && out.length === 1) { var mul = /k/.test(r[3]) ? 1e3 : /lakh/.test(r[3]) ? 1e5 : /cr/.test(r[3]) ? 1e7 : 1e6; out = [parseFloat(r[1]) * mul * (FX[c] || 1), parseFloat(r[2]) * mul * (FX[c] || 1)]; }
    return { min: Math.min.apply(null, out), max: Math.max.apply(null, out) };
  }
  function keyWords(phrase) {
    return String(phrase || "").toLowerCase().split(/[^a-z0-9]+/).filter(function (w) {
      return w && ["vendor", "vendors", "solution", "solutions", "company", "companies", "provider", "providers", "and", "or", "of", "the", "a"].indexOf(w) < 0;
    }).map(function (w) { return w.replace(/s$/, ""); });
  }
  function criteriaOf(brief) {
    var c = (brief && typeof brief.criteria === "object" && brief.criteria) || {};
    var list = function (v) { return (Array.isArray(v) ? v : String(v || "").split(/,|;/)).map(function (x) { return String(x).trim(); }).filter(Boolean); };
    var sec = c.sections || {};
    var hasCrit = !!(brief && typeof brief.criteria === "object" && brief.criteria);
    var round = !hasCrit ? null : money(c.round_min != null || c.round_max != null ? (c.round_min || "") + "-" + (c.round_max || "") + " " + (c.currency || "") : (brief || {}).round_size, c.currency);
    return {
      types: list(c.investor_types).map(typeKey).filter(Boolean),
      notTypes: list(c.exclude_investor_types).map(typeKey).filter(Boolean),
      mustIn: String(c.must_invest_in || "").trim(),
      requireStage: !!c.require_stage,
      round: round,
      excludeCompanies: list(c.exclude_company_types).map(keyWords).filter(function (k) { return k.length; }),
      excludeLabels: list(c.exclude_company_types),
      sections: { programs: sec.programs !== false, filings: sec.filings !== false, other_countries: sec.other_countries !== false },
      any: !!(list(c.investor_types).length || list(c.exclude_investor_types).length || c.must_invest_in || c.require_stage ||
        c.round_min != null || c.round_max != null || list(c.exclude_company_types).length)
    };
  }
  /* A company is excluded when every key word of an excluded type appears in its category. */
  function excludedCompany(co, crit) {
    var cat = " " + String(co.category || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").map(function (w) { return w.replace(/s$/, ""); }).join(" ") + " ";
    if (!co.category) return "";
    for (var i = 0; i < crit.excludeCompanies.length; i++) {
      if (crit.excludeCompanies[i].every(function (w) { return cat.indexOf(" " + w + " ") >= 0; })) return crit.excludeLabels[i];
    }
    return "";
  }
  function countryHit(place, target) {
    var t = " " + String(place || "").toLowerCase().replace(/[^a-z.]+/g, " ") + " ", want = target.toLowerCase();
    var names = REGIONS[want] || (want === "canada" ? ["canada", "canadian", "nova scotia", "halifax", "ontario", "toronto", "quebec",
      "montreal", "british columbia", "vancouver", "alberta", "calgary", "new brunswick", "newfoundland", "prince edward island",
      "manitoba", "saskatchewan", "atlantic canada"] : [want]);
    return names.some(function (n) { return t.indexOf(" " + n + " ") >= 0; });
  }
  /* Hard checks against the founder's criteria. Any failure caps the score, so a misfit can never rank high. */
  function checkCriteria(inv, brief, crit) {
    var out = [], ty = typeOf(inv), want = normRound((brief || {}).stage);
    if (crit.types.length || crit.notTypes.length) {
      var okT = !!ty && (!crit.types.length || crit.types.indexOf(ty) >= 0) && crit.notTypes.indexOf(ty) < 0;
      out.push({ label: "Investor type", ok: okT, why: (ty ? TYPES[ty][0] : "type unknown") + (okT ? " is on your list" : " is not on your list") });
    }
    if (crit.mustIn) {
      var all = (inv.deals || []).concat(inv.local_deals || []);
      var hit = all.filter(function (d) { return countryHit(d.country, crit.mustIn) || countryHit(d.description, crit.mustIn); })[0];
      out.push({ label: "Invests in " + crit.mustIn, ok: !!hit, why: hit ? hit.company + " (" + hit.month + ")" : "no sourced investment in " + crit.mustIn });
    }
    if (crit.requireStage && want) {
      var st = (inv.deals || []).concat(inv.local_deals || []).filter(function (d) { return normRound(d.round) === want; })[0];
      var said = String([].concat(inv.stages || []).join(" ")).toLowerCase().indexOf(want) >= 0;
      out.push({ label: "Invests at " + want, ok: !!(st || said), why: st ? st.company + " (" + st.round + ")" : said ? "stated stage: " + [].concat(inv.stages).join(", ") : "no " + want + " deal found" });
    }
    var ck = money(inv.check_size);
    if (crit.round && ck) {
      var tooBig = ck.min > crit.round.max;
      out.push({ label: "Check size fits your round", ok: !tooBig, why: tooBig ? "smallest check is larger than your round" : "checks fit a round of your size" });
    }
    return out;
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
    var crit = criteriaOf(d.brief);
    d.companies = keep(d.companies, "companies", function (c) { return c.name && !excludedCompany(c, crit); });
    d.programs = crit.sections.programs ? keep(d.programs, "programs", function (p) { return p.name; }) : [];
    d.filings = crit.sections.filings ? keep(d.filings, "filings", function (f) { return f.company; }) : [];
    if (!crit.sections.other_countries) d.other_countries = [];
    d.investors = (d.investors || []).filter(function (i) { return i && i.name; }).map(function (i) {
      var deals = keep(i.deals, "deals", function (x) { return x.company; });
      deals.sort(function (a, b) { return a.month < b.month ? 1 : a.month > b.month ? -1 : 0; });
      i.deals = deals.slice(0, 3);
      i.local_deals = keep(i.local_deals, "deals", function (x) { return x.company; }).slice(0, 3);
      if (i.partner && !(i.partner.name && String(i.partner.name).trim())) i.partner = null;
      return i;
    });
    d.sources = (d.sources || []).filter(function (s) { return s && isLink(s.link); });
    ["other_countries", "outreach_plan"].forEach(function (k) { d[k] = d[k] || []; });
    return { data: d, dropped: dropped };
  }

  function statusOf(inv, today) {
    var nf = inv.new_fund && isLink(inv.new_fund.link) && goodMonth(inv.new_fund.month, today) ? [{ month: goodMonth(inv.new_fund.month, today) }] : [];
    var deals = (inv.deals || []).concat(nf).filter(function (x) { return parseMonth(x.month); }).slice()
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
    var base = Math.min(3, deals.length);
    var sec = deals.length ? pyRound(15 * Math.min(hits, base) / base) : 0;
    reasons.push(["Sector of recent deals", sec, 15, hits + " of last " + deals.length + " in your space"]);
    pts += sec;

    var want = normRound((brief || {}).stage);
    var stHits = deals.filter(function (d) { return want && normRound(d.round) === want; }).length;
    var stg = deals.length ? pyRound(15 * Math.min(stHits, base) / base) : 0;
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

    var crit = criteriaOf(brief);
    var targets = regionTargets((brief || {}).investors_from), hq = inv.hq_country || "", geo, why;
    if (crit.mustIn) {
      var inC = (inv.deals || []).concat(inv.local_deals || []).filter(function (d) { return countryHit(d.country, crit.mustIn); });
      geo = inC.length ? 10 : 0;
      why = inC.length ? inC.length + " sourced investment" + plural(inC.length, "", "s") + " in " + crit.mustIn : "none in " + crit.mustIn;
      reasons.push(["Invests in " + crit.mustIn, geo, 10, why]);
      geo = null;
    }
    if (geo === null) { pts += reasons[reasons.length - 1][1]; }
    else if (!targets.length) { geo = 10; why = "you take investors from anywhere"; }
    else if (inRegion(hq, targets)) { geo = 10; why = "based in " + hq; }
    else {
      var hit = deals.filter(function (d) { return inRegion(d.country, targets); })[0];
      if (hit) { geo = 10; why = "invests in " + hit.country; }
      else { geo = 0; why = hq ? "based in " + hq : "no sourced sign of your region"; }
    }
    if (geo !== null) { reasons.push(["Invests in your target region", geo, 10, why]); pts += geo; }

    var ck = money(inv.check_size);
    if (crit.round) {
      var cs, cw;
      if (!ck) { cs = 3; cw = "check size not found"; }
      else if (ck.min > crit.round.max) { cs = 0; cw = "checks larger than your whole round"; }
      else if (ck.max >= crit.round.min * 0.02) { cs = 10; cw = "checks fit your round"; }
      else { cs = 5; cw = "small checks for your round"; }
      reasons.push(["Check size fits your round", cs, 10, cw]);
      pts += cs;
    }

    var maxTotal = reasons.reduce(function (a, r) { return a + r[2]; }, 0) || 110;
    var score = Math.max(1, Math.min(10, pyRound(pts * 10 / maxTotal)));
    var tier = inv.status === "QUIET" ? "Cut" : score >= 8 ? "A" : score >= 6 ? "B" : "C";
    var checks = crit.any ? checkCriteria(inv, brief, crit) : [];
    var fails = checks.filter(function (c) { return !c.ok; });
    if (fails.length) { score = Math.min(score, 3); tier = "Cut"; }
    return { score: score, tier: tier, meets: !fails.length, checks: checks, reasons: reasons.map(function (r) {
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
      i.score = sc.score; i.tier = sc.tier; i.reasons = sc.reasons; i.meets = sc.meets; i.checks = sc.checks;
      i.type = typeOf(i); i.type_label = i.type ? TYPES[i.type][0] : "";
      if (i.type) i.group = TYPES[i.type][1];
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
    d.criteria = criteriaOf(d.brief);
    d.dropped = r.dropped;
    d.today = today;
    return d;
  }

  /* Plain-language meanings for every term the dashboard, PDF and workbook mark with *. */
  var GLOSSARY = [
    ["tier", "Tier", "A = contact first (fit 8-10), B = good fit (6-7), C = weaker fit (1-5), Cut = no deal in the last 24 months."],
    ["fit", "Fit score", "1 to 10, from: how recent their last deal is, similar companies they backed, sector and stage of recent deals, whether they lead rounds, a warm path, and your target region."],
    ["status", "Active / Slow / Quiet", "Last sourced deal (or new fund) within 12 months / 12-24 months / over 24 months or none found."],
    ["lead", "Lead investor", "The investor who sets the round's terms and usually writes the largest check; others follow."],
    ["stage", "Pre-seed / Seed / Series A", "Funding stages from earliest to later: pre-seed (idea to first users), seed (early traction), Series A (proven growth)."],
    ["check", "Check size", "How much one investor usually puts into one company in one round."],
    ["private_vc", "Private VC", "A private venture capital firm that invests its investors' money in startups for shares."],
    ["gov_public", "Government / public fund", "A fund owned or backed by a government: fund-of-funds, state funds, public development banks, government venture arms."],
    ["other", "Other investors", "Corporate venture arms, family offices, angel investors, angel groups and accelerators."],
    ["partner", "Partner", "The person at an investment firm who decides on, and champions, new investments."],
    ["warm", "Warm intro", "An introduction from someone the investor already knows and trusts; far more likely to get a reply than a cold message."],
    ["stealth", "Stealth OK", "The program accepts startups that have not launched or announced publicly yet."],
    ["fof", "Fund of Funds", "A fund that invests in venture funds, not directly in startups; you reach its money by pitching the funds it backs."],
    ["dpiit", "DPIIT recognition", "India's official startup registration (Department for Promotion of Industry and Internal Trade); needed for most Indian schemes."],
    ["aif", "AIF", "Alternative Investment Fund: a SEBI-registered investment fund in India (most Indian VC funds are AIFs)."],
    ["filing", "PAS-3 / Form D / Form 45-106F1", "Official filings that report a share allotment or fundraise: India (Registrar of Companies), United States (SEC), Canada (securities regulators)."],
    ["accelerator", "Accelerator", "A program that gives a small investment, mentoring and introductions to a batch of startups over a few months."],
    ["aggregator", "Aggregator source", "A data website (for example Tracxn or Crunchbase) rather than a news or official page; confirm before relying on it."],
    ["criteria", "Meets your criteria", "Every investor is checked against the rules in your brief (investor types, country they must invest in, stage, check size). Anyone who fails a rule is capped at a fit score of 3 and marked Cut, so a misfit can never rank high."],
    ["references", "References", "Evidence that the investor is real and right for you: recent investments, their usual cheque size (with a source), and companies or groups they funded in your country or region."],
    ["review", "Reviewer check", "An independent second pass re-opened each source. 'Not re-confirmed' = the page could not be opened again; 'detail differs' = the main fact holds but one detail (stage, role, month or status) did not match. Claims the source did not support were removed."],
    ["fingerprint", "Data fingerprint", "A SHA-256 code of the data behind this report; if any value is changed, the code no longer matches."]
  ];
  var GLOSS = {};
  GLOSSARY.forEach(function (g) { GLOSS[g[0]] = { term: g[1], text: g[2] }; });

  /* ---- Excel workbook (.xlsx), built with no library: Office Open XML parts in a stored (uncompressed) zip. ---- */
  var CRC = (function () {
    var t = [], c, n, k;
    for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function utf8(s) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(s);
    return Uint8Array.from(Buffer.from(s, "utf8")); // eslint-disable-line no-undef
  }
  function zip(files) {
    var parts = [], central = [], off = 0;
    function u16(v) { return [v & 255, (v >>> 8) & 255]; }
    function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var name = utf8(f[0]), data = utf8(f[1]), crc = crc32(data);
      var head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21), u32(crc), u32(data.length),
        u32(data.length), u16(name.length), u16(0));
      parts.push(Uint8Array.from(head), name, data);
      central.push(Uint8Array.from([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0x21),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off))), name);
      off += head.length + name.length + data.length;
    });
    var csize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var end = Uint8Array.from([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(csize), u32(off), u16(0)));
    var all = parts.concat(central, [end]), len = all.reduce(function (a, b) { return a + b.length; }, 0), out = new Uint8Array(len), p = 0;
    all.forEach(function (b) { out.set(b, p); p += b.length; });
    return out;
  }
  /* Text only, never formulas: every cell is an inline string or a number, so nothing in the data can run in Excel. */
  function xml(s) {
    return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").slice(0, 32000);
  }
  function colName(i) { var s = ""; i++; while (i) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - m - 1) / 26; } return s; }
  function sheetXML(sh) {
    var rows = [], r = 1;
    function row(cells, style) {
      rows.push('<row r="' + r + '">' + cells.map(function (v, i) {
        var ref = colName(i) + r;
        if (typeof v === "number" && isFinite(v)) return '<c r="' + ref + '" s="' + (style || 2) + '"><v>' + v + "</v></c>";
        return '<c r="' + ref + '" t="inlineStr" s="' + (style || 2) + '"><is><t xml:space="preserve">' + xml(v) + "</t></is></c>";
      }).join("") + "</row>");
      r++;
    }
    (sh.title || []).forEach(function (t, i) { row([t], i === 0 ? 3 : 4); });
    var headRow = r, table = !sh.notes;
    if (table) row(sh.cols.map(function (c) { return c[0]; }), 1);
    sh.rows.forEach(function (x) { if (Array.isArray(x)) row(x, 2); else row(x.h, 1); });
    var last = colName(sh.cols.length - 1) + Math.max(r - 1, headRow);
    var frozen = table ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + headRow + '" topLeftCell="A' + (headRow + 1) +
      '" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      frozen + "<cols>" + sh.cols.map(function (c, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + c[1] + '" customWidth="1"/>'; }).join("") +
      "</cols><sheetData>" + rows.join("") + "</sheetData>" +
      (table && sh.rows.length ? '<autoFilter ref="A' + headRow + ":" + last + '"/>' : "") + "</worksheet>";
  }
  function sheetName(s) { return String(s).replace(/[\[\]\*\?\/\\:]/g, " ").slice(0, 31); }

  function reviewText(x) {
    return x && x.review === "unconfirmed" ? "not re-confirmed" : x && x.review === "partly" ? "detail differs: " + (x.review_note || "") :
      x && x.review === "confirmed" ? "confirmed" : "";
  }
  function dealText(i) {
    return (i.deals || []).map(function (d) {
      var r = d.review && d.review !== "confirmed" ? " [" + reviewText(d) + "]" : "";
      return d.month + " " + d.company + (d.round ? " (" + d.round + ")" : "") + (d.role === "lead" ? " - led" : "") + r + " " + (d.link || "");
    }).join("\n");
  }
  function scoreText(i) { return (i.reasons || []).map(function (r) { return r.label + ": " + r.points + "/" + r.max + " (" + r.why + ")"; }).join("\n"); }

  function workbookSheets(p) {
    var b = p.brief || {}, STATUS_NAMES = { ACTIVE: "Active", SLOW: "Slow", QUIET: "Quiet" };
    var invCols = [["Rank", 6], ["Investor", 28], ["Tier*", 7], ["Fit score* (1-10)", 10], ["Status*", 9], ["Last deal", 10],
      ["HQ country", 14], ["Stages*", 18], ["Check size*", 18], ["Partner* to contact", 22], ["Partner title", 24], ["Partner profile link", 40],
      ["Why they fit", 50], ["Backed companies like yours", 28], ["Rounds led* (similar companies)", 12], ["Last 3 deals (month, company, round, link)", 60],
      ["Outreach steps", 60], ["Email subject", 28], ["Email (4 lines)", 60], ["Warm intro* contacts", 24], ["Firm website", 30], ["Why this score", 50],
      ["Type", 18], ["Meets your criteria*", 12], ["Criteria checks", 50], ["Cheque size source", 40], ["Local investments (references*)", 60]];
    function invRows(group) {
      return p.investors.filter(function (i) { return group.indexOf("type:") === 0 ? i.type === group.slice(5) : i.group === group; }).map(function (i) {
        return [p.investors.indexOf(i) + 1, i.name, i.tier, i.score, STATUS_NAMES[i.status] || i.status, i.last_deal || "", i.hq_country || "",
          str(i.stages) || (Array.isArray(i.stages) ? i.stages.join(", ") : ""), str(i.check_size), i.partner ? i.partner.name : "",
          i.partner ? i.partner.title || "" : "", i.partner ? i.partner.link || "" : "", i.why_fit || "", (i.from_companies || []).join(", "),
          i.led_count || 0, dealText(i), (i.outreach_steps || []).map(function (s, k) { return (k + 1) + ". " + s; }).join("\n"),
          (i.email || {}).subject || "", ((i.email || {}).lines || []).join("\n"),
          (i.warm || []).map(function (w) { return w.name + (w.how ? " (" + w.how + ")" : ""); }).join(", "), i.website || "", scoreText(i),
          i.type_label || "", (i.checks || []).length ? (i.meets ? "Yes" : "No") : "", (i.checks || []).map(function (c) { return (c.ok ? "OK " : "NO ") + c.label + ": " + c.why; }).join("\n"),
          i.check_size_link || "", (i.local_deals || []).map(function (d) { return d.month + " " + d.company + (d.round ? " (" + d.round + ")" : "") + (d.country ? ", " + d.country : "") + " " + (d.link || ""); }).join("\n")];
      });
    }
    var counts = { private_vc: 0, gov_public: 0, other: 0 };
    p.investors.forEach(function (i) { counts[i.group]++; });
    var how = [["Brief", [b.company, b.oneliner].filter(Boolean).join(": ")],
      ["", [b.stage, b.sector, [b.state, b.country].filter(Boolean).join(", "), b.round_size && "raising " + b.round_size,
        b.investors_from && "investors from " + b.investors_from].filter(Boolean).join(" · ")],
      ["Researched", (p.generated || "") + (p.run ? " (" + p.run + " run)" : "")],
      ["Data fingerprint*", p.integrity && p.integrity.sha256 ? p.integrity.sha256 : "not recorded"],
      ["", ""],
      { h: ["Sheet", "What it holds"] },
      ["2 Private VC", counts.private_vc + " private venture capital firms, best fit first. One row per investor: who to contact, their last deals, outreach steps and a ready email."],
      ["3 Government & Public Funds", counts.gov_public + " government-owned or government-backed funds, same columns."],
      ["4 Other Investors", counts.other + " corporate venture arms, family offices, angels and accelerators, same columns."],
      ["5 Government Programs", p.programs.length + " grants, seed funds and schemes: status, deadline, who can apply and how to apply."],
      ["6 Similar Companies", p.companies.length + " companies like yours that raised recently, and who invested (the source of the investor list)."],
      ["7 Public Filings", p.filings.length + " official funding filings in your space."],
      ["8 Other Countries", p.other_countries.length + " other countries worth a look, with their investors and programs."],
      ["9 Outreach Plan", "Week-by-week plan: who to contact and which applications to send first."],
      ["10 Sources", (p.sources || []).length + " links behind every fact in this workbook."],
      ["", ""],
      ["How to use it", "1. Start on sheet 2 with Tier A, then Tier B. 2. Use the Partner profile link and the Email column to reach out. 3. Check sheet 5 for deadlines. 4. Follow sheet 9 week by week."],
      ["Filters", "Every list sheet has filters on its header row and the header stays visible while you scroll."],
      ["Rules", "Every deal, company, program and filing has a source link and a month, or it is left out. No email addresses or phone numbers are collected. This is research, not investment advice; check links before acting."],
      ["", ""],
      { h: ["Terms marked *", "Meaning"] }].concat(GLOSSARY.map(function (g) { return [g[1] + "*", g[2]]; }));
    var SH = {
      programs: { name: "Government Programs", cols: [["Program", 34], ["Status", 10], ["Deadline", 16], ["Government", 24], ["Country / state", 20],
        ["Kind", 16], ["Amount", 22], ["Stages*", 16], ["Who can apply", 50], ["Stealth OK*", 10], ["Stealth note", 30],
        ["How to apply", 60], ["Announced / opened", 12], ["Source link", 40], ["Source type", 12], ["Reviewer check*", 30]],
        rows: p.programs.map(function (g) {
          return [g.name, g.status, g.deadline || "", g.government || "", [g.state, g.country].filter(Boolean).join(", "), g.kind || "",
            g.amount || "", str(g.stages), g.eligibility || "", g.stealth_ok ? "Yes" : "No", g.stealth_note || "",
            (g.apply_steps || []).map(function (s, k) { return (k + 1) + ". " + s; }).join("\n"), g.month || "", g.link || "", g.source_quality || "", reviewText(g)];
        }) },
      companies: { name: "Similar Companies", cols: [["Company", 26], ["What they do", 50], ["Round", 18], ["Month", 10], ["Amount", 16], ["Country", 14],
        ["Investors (lead* marked)", 60], ["Source link", 40], ["Reviewer check*", 30]],
        rows: p.companies.map(function (c) {
          return [c.name, c.description || "", c.round || "", c.month, c.amount || "", c.country || "",
            (c.investors || []).map(function (x) { return x.name + (x.role === "lead" ? " (lead)" : ""); }).join(", "), c.link, reviewText(c)];
        }) },
      filings: { name: "Public Filings", cols: [["Country", 10], ["Company", 26], ["Form*", 24], ["Month", 10], ["Amount", 22], ["Investors named", 60], ["Source link", 40]],
        rows: p.filings.map(function (f) { return [f.country, f.company, f.form || "", f.month, f.amount || "", (f.investors || []).join(", "), f.link]; }) },
      countries: { name: "Other Countries", cols: [["Country", 18], ["Why", 70], ["Investors there", 50], ["Programs open to foreign startups", 50], ["Source link", 40]],
        rows: p.other_countries.map(function (o) {
          var names = {}; p.investors.forEach(function (i) { names[i.key] = i.name; });
          return [o.country, o.why || "", (o.investor_keys || []).map(function (k) { return names[k]; }).filter(Boolean).join(", "),
            (o.program_names || []).join(", "), o.why_link || ""];
        }) },
      plan: { name: "Outreach Plan", cols: [["Week", 8], ["Focus", 34], ["Actions", 100]],
        rows: p.outreach_plan.map(function (w) { return [w.week, w.title || "", (w.actions || []).map(function (a) { return "• " + a; }).join("\n")]; }) },
      sources: { name: "Sources", cols: [["Title", 60], ["Link", 80], ["Checked", 12]],
        rows: (p.sources || []).map(function (s) { return [s.title || "", s.link, s.checked === "search" ? "search result" : "page opened"]; }) }
    };
    var crit = p.criteria || {}, off = crit.sections || {};
    var invSheets = crit.types && crit.types.length ? (function () {
      var seen = {}, out = [];
      p.investors.forEach(function (i) { if (i.type && !seen[i.type]) { seen[i.type] = 1; out.push([TYPES[i.type][0] + (/s$/.test(TYPES[i.type][0]) ? "" : "s"), "type:" + i.type]); } });
      return out;
    })() : [["Private VC", "private_vc"], ["Government & Public Funds", "gov_public"], ["Other Investors", "other"]];
    var list = invSheets.map(function (x) { return { name: x[0], cols: invCols, rows: invRows(x[1]) }; });
    if (off.programs !== false) list.push(SH.programs);
    list.push(SH.companies);
    if (off.filings !== false) list.push(SH.filings);
    if (off.other_countries !== false) list.push(SH.countries);
    list.push(SH.plan, SH.sources);
    list.forEach(function (x, n) { x.name = (n + 2) + " " + x.name; });
    how.splice(6, 9);
    var whatHolds = list.map(function (x) {
      return [x.name, x.cols === invCols ? x.rows.length + (x.rows.length === 1 ? " investor" : " investors") + ", best fit first: who to contact, references, last deals, outreach steps and a ready email." :
        ({ "Government Programs": p.programs.length + " grants, seed funds and schemes: status, deadline, who can apply and how to apply.",
          "Similar Companies": p.companies.length + " companies like yours that raised recently, and who invested (the source of the investor list).",
          "Public Filings": p.filings.length + " official funding filings in your space.",
          "Other Countries": p.other_countries.length + " other countries worth a look, with their investors and programs.",
          "Outreach Plan": "Week-by-week plan: who to contact and which applications to send first.",
          "Sources": (p.sources || []).length + " links behind every fact in this workbook." })[x.name.replace(/^\d+ /, "")] || ""];
    });
    Array.prototype.splice.apply(how, [6, 0].concat(whatHolds));
    if (crit.any) how.splice(5, 0, ["Your criteria", [crit.types.length ? "investor types: " + crit.types.map(function (t) { return TYPES[t][0]; }).join(", ") : "",
      crit.mustIn ? "must invest in " + crit.mustIn : "", crit.requireStage ? "must invest at your stage" : "",
      crit.excludeLabels.length ? "excluded companies: " + crit.excludeLabels.join(", ") : "",
      off.programs === false ? "no government programs" : ""].filter(Boolean).join(" · ")]);
    return [{ name: "1 How to read", title: ["VC Radar · " + (b.company || "Investor research"), "How to read this workbook"], notes: true, cols: [["", 32], ["", 100]], rows: how }].concat(list);
  }

  function toXLSX(p) {
    var sheets = workbookSheets(p);
    var NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    var R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
    var files = [
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join("") + "</Types>"],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'],
      ["docProps/core.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">' +
        "<dc:title>" + xml("VC Radar · " + ((p.brief || {}).company || "")) + "</dc:title><dc:creator>VC Radar</dc:creator></cp:coreProperties>"],
      ["xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook ' + NS + " " + R + "><sheets>" +
        sheets.map(function (s, i) { return '<sheet name="' + xml(sheetName(s.name)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + "</sheets></workbook>"],
      ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join("") +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ["xl/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ' + NS + ">" +
        '<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
        '<font><b/><sz val="16"/><color rgb="FF0E2A21"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF5B6A63"/><name val="Calibri"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
        '<fill><patternFill patternType="solid"><fgColor rgb="FF0E2A21"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFDCE4DF"/></bottom><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>']
    ];
    sheets.forEach(function (s, i) { files.push(["xl/worksheets/sheet" + (i + 1) + ".xml", sheetXML(s)]); });
    return zip(files);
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
    prepare: prepare, toCSV: toCSV, GROUP_NAMES: GROUP_NAMES, GLOSSARY: GLOSSARY, GLOSS: GLOSS,
    workbookSheets: workbookSheets, toXLSX: toXLSX, criteriaOf: criteriaOf, money: money, TYPES: TYPES };
});
