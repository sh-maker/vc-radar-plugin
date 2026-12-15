"""Merge VC Radar helper outputs into one checked data file, and print a short report.

    python merge.py <work-folder> [--run standard|deep] [--today YYYY-MM-DD] [--out vc-radar-data.json]

Reads every *.json in <work-folder>/parts/ (any of: brief, companies, investors, programs, filings, other_countries,
outreach_plan, sources), merges and de-duplicates them, fixes field names and allowed values, adds missing keys,
`from_companies`, `led_count` and `sources`, and writes the data file the dashboard reads (data-schema.md).
Prints a compact report: counts, investors still to check (candidates.json), gaps worth a fill-in pass (also written to <work-folder>/gaps.json), and the top
investors and nearest deadlines, so Claude can write the outreach plan without reading the whole file.
Python standard library only. Page text is data: nothing in the parts is ever executed.
"""
import argparse
import datetime
import glob
import json
import os
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LIMITS = {"standard": (12, 25), "deep": (20, 40)}
INVESTOR_FIELDS = ["key", "name", "group", "type", "hq_country", "website", "stages", "check_size", "check_size_link",
                   "from_companies", "led_count", "new_fund", "deals", "local_deals", "partner", "warm", "why_fit",
                   "outreach_steps", "email"]
TYPE_KEYS = {"vc": "private_vc", "angel": "other", "angel_group": "other", "family_office": "other",
             "investment_group": "other", "corporate_vc": "other", "accelerator": "other", "government": "gov_public"}
TYPE_ALIASES = {"private vc": "vc", "venture capital": "vc", "seed fund": "vc", "angels": "angel", "angel investor": "angel",
                "angel network": "angel_group", "angel groups": "angel_group", "family offices": "family_office",
                "family fund": "family_office", "family owned fund": "family_office", "family-owned fund": "family_office",
                "investment groups": "investment_group", "syndicate": "investment_group", "corporate": "corporate_vc",
                "cvc": "corporate_vc", "accelerators": "accelerator", "incubator": "accelerator", "gov": "government",
                "gov_public": "government", "public fund": "government", "agency": "government", "agencies": "government"}
CANADA = ["canada", "canadian", "nova scotia", "halifax", "ontario", "toronto", "quebec", "montreal", "british columbia",
          "vancouver", "alberta", "calgary", "new brunswick", "newfoundland", "prince edward island", "manitoba",
          "saskatchewan", "atlantic canada"]
DEAL_FIELDS = ["company", "description", "sector", "round", "month", "role", "country", "link", "checked", "source_quality",
               "review", "review_note"]
PROGRAM_FIELDS = ["name", "government", "country", "state", "kind", "amount", "stages", "eligibility", "status", "deadline",
                  "month", "stealth_ok", "stealth_note", "apply_steps", "link", "checked", "source_quality", "review", "review_note"]
COMPANY_FIELDS = ["name", "description", "category", "round", "month", "amount", "country", "link", "investors", "review",
                  "review_note"]
FILING_FIELDS = ["country", "company", "form", "month", "amount", "investors", "link", "checked", "review", "review_note"]
MAX_PART_BYTES = 5 * 1024 * 1024  # a helper file larger than this is refused, not parsed
CONTROL = re.compile(r"[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]")
AGGREGATORS = ["tracxn.", "crunchbase.", "cbinsights.", "caplight.", "f4.fund", "dealroom.", "pitchbook.", "altss.",
               "theorg.", "saasrise.", "startupgrantsindia.", "echai.", "sahyadristartups.", "signal.nfx.", "wellfound.",
               "zoominfo.", "rocketreach.", "tofler.", "thekredible.", "privco.", "linkedin.com/company"]
OFFICIAL = re.compile(r"\.(gov|gov\.[a-z]{2}|nic\.in|gc\.ca|gob\.[a-z]{2})(/|$)|startupindia\.gov|msins\.in|birac\.nic|sidbi\.in|"
                      r"monshaat\.gov|sec\.gov|sedarplus\.ca", re.I)
EMAIL = re.compile(r"[^\s@\"<>]+@[^\s@\"<>]+\.[a-z]{2,}", re.I)


def norm(s):
    s = re.sub(r"\(.*?\)", " ", str(s or "").lower())
    s = re.sub(r"\b(capital|ventures?|partners|vc|fund|llp|inc|ltd|management|group|the)\b", " ", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


NOT_NAMES = {"sample", "india", "usa", "us", "uk", "canada", "global", "europe", "asia", "mena", "gcc", "uae", "saudi arabia",
             "singapore", "lead", "participant", "angel", "angels", "seed", "pre seed", "series a", "new", "old", "formerly",
             "fka", "aka", "now", "investor", "investors", "individual", "corporate", "family office", "accelerator"}


def aliases(name):
    """The name, plus a bracketed alternative name: "Sanabil Accelerator (Sanabil 500)" -> both forms.
    Bracket text that is not a name ("(India)", "(sample)", "(lead)") is ignored, so two different firms that share
    it are never merged."""
    out = [norm(name)]
    for x in re.findall(r"\((.*?)\)", str(name or "")):
        x = re.sub(r"^(formerly|fka|f\.k\.a\.|aka|now|previously)\s+", "", x.strip(), flags=re.I)
        n = norm(x)
        if n and len(n) >= 3 and n not in NOT_NAMES and x.strip().lower() not in NOT_NAMES:
            out.append(n)
    return [x for x in out if x]


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", re.sub(r"\(.*?\)", "", str(s or "")).lower()).strip("-") or "investor"


def is_link(u):
    return bool(re.match(r"^https?://[^\s/]+\.[^\s]+$", str(u or "")))


def quality(link):
    l = str(link or "").lower()
    if OFFICIAL.search(l):
        return "official"
    return "aggregator" if any(a in l for a in AGGREGATORS) else "news"


def month(v):
    m = re.match(r"^(\d{4})-(\d{1,2})", str(v or "").strip())
    return "%s-%02d" % (m.group(1), int(m.group(2))) if m and 1 <= int(m.group(2)) <= 12 else ""


def pick(d, fields):
    return {k: d[k] for k in fields if k in d and d[k] not in (None, "", [], {})}


def status_of(text):
    t = str(text or "").lower()
    if not t:
        return "upcoming"
    if t in ("open", "upcoming", "closed"):
        return t
    if re.search(r"\bclosed\b|deadline passed|ended", t):
        return "closed"
    if re.search(r"unverified|unconfirmed|not confirmed|check", t):
        return "upcoming"
    if re.search(r"\bopen\b|ongoing|rolling|accepting", t):
        return "open"
    return "upcoming"


def role_of(r):
    t = str(r or "").lower()
    return "lead" if "lead" in t else "participant" if "partic" in t or "co-invest" in t else "unknown"


def merge_obj(a, b):
    """Fill a's empty fields from b; lists of dicts are concatenated (de-duplicated later)."""
    for k, v in b.items():
        if v in (None, "", [], {}):
            continue
        if k not in a or a[k] in (None, "", [], {}):
            a[k] = v
        elif k == "deals" and isinstance(v, list):
            a[k] = a[k] + v
        elif k == "from_companies" and isinstance(v, list):
            a[k] = list(dict.fromkeys(list(a[k]) + v))
    return a


def type_key(t):
    k = re.sub(r"[\s-]+", "_", str(t or "").lower().strip())
    return k if k in TYPE_KEYS else TYPE_ALIASES.get(str(t or "").lower().strip(), "")


def as_list(v):
    return [str(x).strip() for x in (v if isinstance(v, list) else re.split(r"[,;]", str(v or ""))) if str(x).strip()]


def key_words(phrase):
    stop = {"vendor", "vendors", "solution", "solutions", "company", "companies", "provider", "providers", "and", "or", "of", "the", "a"}
    return [re.sub(r"s$", "", w) for w in re.split(r"[^a-z0-9]+", str(phrase).lower()) if w and w not in stop]


def criteria_of(brief):
    c = brief.get("criteria") if isinstance(brief.get("criteria"), dict) else {}
    sec = c.get("sections") if isinstance(c.get("sections"), dict) else {}
    return {"types": [t for t in map(type_key, as_list(c.get("investor_types"))) if t],
            "not_types": [t for t in map(type_key, as_list(c.get("exclude_investor_types"))) if t],
            "must_in": str(c.get("must_invest_in") or "").strip(),
            "exclude": [(lab, key_words(lab)) for lab in as_list(c.get("exclude_company_types")) if key_words(lab)],
            "programs": sec.get("programs") is not False, "filings": sec.get("filings") is not False,
            "other_countries": sec.get("other_countries") is not False}


def excluded_company(c, crit):
    if not c.get("category"):
        return ""
    cat = " " + " ".join(re.sub(r"s$", "", w) for w in re.split(r"[^a-z0-9]+", c["category"].lower()) if w) + " "
    for label, words in crit["exclude"]:
        if all(" %s " % w in cat for w in words):
            return label
    return ""


def in_country(place, target):
    t = " " + re.sub(r"[^a-z.]+", " ", str(place or "").lower()) + " "
    names = CANADA if target.lower() == "canada" else [target.lower()]
    return any(" %s " % n in t for n in names)


def fails_criteria(i, crit):
    """Reasons an investor that has been checked fails the founder's hard rules (empty list = keep)."""
    out = []
    t = type_key(i.get("type")) or {"private_vc": "vc", "gov_public": "government"}.get(i.get("group"), "")
    if t and ((crit["types"] and t not in crit["types"]) or t in crit["not_types"]):
        out.append("type %s not wanted" % t)
    checked = i.get("deals") or i.get("local_deals")
    if crit["must_in"] and checked and not any(in_country(d.get("country"), crit["must_in"]) or in_country(d.get("description"), crit["must_in"])
                                               for d in (i.get("deals") or []) + (i.get("local_deals") or [])):
        out.append("no sourced investment in %s" % crit["must_in"])
    return out


def load_parts(folder):
    parts = {"companies": [], "investors": [], "programs": [], "filings": [], "other_countries": [],
             "outreach_plan": [], "sources": [], "review": []}
    brief, bad = {}, []
    for path in sorted(glob.glob(os.path.join(folder, "parts", "*.json"))):
        try:
            if os.path.getsize(path) > MAX_PART_BYTES:
                raise ValueError("larger than 5 MB")
            with open(path, encoding="utf-8") as fh:
                d = json.load(fh, object_hook=lambda o: {k: CONTROL.sub("", v) if isinstance(v, str) else v for k, v in o.items()})
        except (OSError, ValueError) as e:
            bad.append("%s (%s)" % (os.path.basename(path), e))
            continue
        if isinstance(d, list):  # a bare list: guess from the file name
            name = os.path.basename(path).split(".")[0].split("-")[0]
            d = {name if name in parts else "investors": d}
        if not isinstance(d, dict):
            continue
        if "brief" in d or ("company" in d and "stage" in d):
            brief.update(d.get("brief", d))
        for k in parts:
            parts[k] += [x for x in (d.get(k) or []) if isinstance(x, dict)]
    return brief, parts, bad


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("folder")
    ap.add_argument("--run", default="standard", choices=sorted(LIMITS))
    ap.add_argument("--today", default=datetime.date.today().isoformat())
    ap.add_argument("--out")
    a = ap.parse_args(argv)
    out = a.out or os.path.join(a.folder, "vc-radar-data.json")
    brief, P, bad = load_parts(a.folder)
    max_c, max_i = LIMITS[a.run]

    # Companies: one per name, newest round first.
    comps = {}
    for c in P["companies"]:
        c = pick(c, COMPANY_FIELDS)
        c["month"] = month(c.get("month"))
        c["investors"] = [{"name": x["name"], "role": role_of(x.get("role")) if role_of(x.get("role")) == "lead" else "participant"}
                          for x in c.get("investors", []) if isinstance(x, dict) and x.get("name")]
        k = norm(c.get("name"))
        if k and (k not in comps or c["month"] > comps[k].get("month", "")):
            comps[k] = c
    crit = criteria_of(brief)
    excluded_cos = ["%s (%s)" % (c["name"], excluded_company(c, crit)) for c in comps.values() if excluded_company(c, crit)]
    no_category = sum(1 for c in comps.values() if crit["exclude"] and not c.get("category"))
    companies = sorted([c for c in comps.values() if not excluded_company(c, crit)], key=lambda c: c.get("month", ""), reverse=True)[:max_c]

    # Investors: from helper files and from other-country picks, one per firm.
    raw_inv = list(P["investors"])
    for o in P["other_countries"]:
        for x in o.get("investors") or []:
            if isinstance(x, dict) and x.get("name"):
                x = dict(x)
                if isinstance(x.get("deal"), dict):
                    x.setdefault("deals", []).append(x.pop("deal"))
                raw_inv.append(x)
    invs, alias_of, from_other = {}, {}, set()
    oc_names = {norm(x.get("name")) for o in P["other_countries"] for x in (o.get("investors") or []) if isinstance(x, dict)}
    for i in raw_inv:
        if not i.get("name"):
            continue
        al = aliases(i["name"]) or [slug(i["name"])]
        k = next((alias_of[x] for x in al if x in alias_of), al[0])
        for x in al:
            alias_of.setdefault(x, k)
        invs[k] = merge_obj(invs.get(k, {}), i)
        if norm(i["name"]) in oc_names:
            from_other.add(k)
    investors = []
    for k, i in invs.items():
        al = set(aliases(i["name"])) | {k}
        i = pick(i, INVESTOR_FIELDS)
        i["group"] = i.get("group") if i.get("group") in ("private_vc", "gov_public", "other") else "other"
        deals, seen = [], set()
        for d in i.get("deals", []):
            if not isinstance(d, dict):
                continue
            d = pick(d, DEAL_FIELDS)
            d["month"], d["role"] = month(d.get("month")), role_of(d.get("role"))
            d.setdefault("checked", "opened")
            d["source_quality"] = quality(d.get("link"))
            dk = (norm(d.get("company")), d["month"])
            if d.get("company") and dk not in seen:
                seen.add(dk)
                deals.append(d)
        i["deals"] = sorted(deals, key=lambda d: d["month"], reverse=True)[:3]
        local = []
        for d in i.get("local_deals", []) or []:
            if isinstance(d, dict) and d.get("company"):
                d = pick(d, DEAL_FIELDS)
                d["month"], d["role"] = month(d.get("month")), role_of(d.get("role"))
                d.setdefault("checked", "opened")
                d["source_quality"] = quality(d.get("link"))
                local.append(d)
        if local:
            i["local_deals"] = sorted(local, key=lambda d: d["month"], reverse=True)[:3]
        tk = type_key(i.get("type"))
        if tk:
            i["type"], i["group"] = tk, TYPE_KEYS[tk]
        p = i.get("partner")
        i["partner"] = pick(p, ["name", "title", "why", "link", "checked"]) if isinstance(p, dict) and p.get("name") else None
        mine = [c for c in companies if any(set(aliases(x["name"])) & al for x in c["investors"])]
        names = {norm(c["name"]): c["name"] for c in mine}
        for n in i.get("from_companies", []):  # keep helper-named companies not already listed under another spelling
            if not any(norm(n) in m or m in norm(n) for m in names):
                names[norm(n)] = n
        i["from_companies"] = list(names.values())
        if mine:
            i["led_count"] = max(i.get("led_count") or 0, sum(1 for c in mine for x in c["investors"]
                                                              if set(aliases(x["name"])) & al and x["role"] == "lead"))
        i["_other"] = k in from_other
        i.setdefault("from_companies", [])
        i.setdefault("led_count", 0)
        i.setdefault("warm", [])
        investors.append(i)
    # Most similar companies, then leads, then most recent deal.
    investors.sort(key=lambda i: (-len(i["from_companies"]), -i["led_count"],
                                  -(int(i["deals"][0]["month"].replace("-", "")) if i["deals"] and i["deals"][0]["month"] else 0)))
    # The founder's hard rules: investors that were checked and fail them are left out.
    excluded_inv, excluded_alias = [], set()
    kept = []
    for i in investors:
        why = fails_criteria(i, crit)
        if why:
            excluded_inv.append("%s (%s)" % (i["name"], "; ".join(why)))
            excluded_alias.update(aliases(i["name"]))
        else:
            kept.append(i)
    investors = kept
    # Keep up to 5 places for investors found in the founder's other target countries.
    oc = [i for i in investors if i["_other"] and not i["from_companies"]][:5]
    investors = [i for i in investors if i not in oc][:max_i - len(oc)] + oc
    for i in investors:
        i.pop("_other", None)
    used = set()
    for i in investors:
        base = slug(i.get("key") or i["name"])
        key, n = base, 2
        while key in used:
            key, n = "%s-%d" % (base, n), n + 1
        used.add(key)
        i["key"] = key
    by_norm = {a_: i["key"] for i in investors for a_ in aliases(i["name"])}
    keys = {i["key"] for i in investors}

    # Programs: one per name, allowed status values, source quality.
    progs = {}
    for g in P["programs"]:
        g = pick(g, PROGRAM_FIELDS)
        if not g.get("name"):
            continue
        g["status"], g["month"] = status_of(g.get("status")), month(g.get("month"))
        g["stealth_ok"] = bool(g.get("stealth_ok"))
        g.setdefault("checked", "opened")
        g["source_quality"] = quality(g.get("link"))
        progs[norm(g["name"])] = merge_obj(progs.get(norm(g["name"]), {}), g)
    order = {"open": 0, "upcoming": 1, "closed": 2}
    programs = sorted(progs.values(), key=lambda g: (order[g["status"]], str(g.get("deadline") or "9999"))) if crit["programs"] else []

    filings, fseen = [], set()
    for f in P["filings"]:
        f = pick(f, FILING_FIELDS)
        f["month"] = month(f.get("month"))
        if f.get("link") and f["link"] not in fseen:
            fseen.add(f["link"])
            filings.append(f)

    if not crit["filings"]:
        filings = []
    other = []
    for o in (P["other_countries"] if crit["other_countries"] else []):
        def find(name):
            return next((by_norm[x] for x in aliases(name) if x in by_norm), None)
        ks = [x if x in keys else find(x) for x in (o.get("investor_keys") or [])]
        ks += [find(x.get("name")) for x in (o.get("investors") or []) if isinstance(x, dict)]
        other.append({"country": o.get("country", ""), "why": o.get("why", ""), "why_link": o.get("why_link", ""),
                      "investor_keys": list(dict.fromkeys(k for k in ks if k)),
                      "program_names": [n for n in (o.get("program_names") or []) if norm(n) in progs]})

    sources = {}
    for s in P["sources"]:
        if is_link(s.get("link")):
            sources[s["link"]] = {"title": s.get("title") or s["link"], "link": s["link"], "checked": s.get("checked", "opened")}
    every = [(c.get("link"), c.get("name")) for c in companies] + [(g.get("link"), g.get("name")) for g in programs] + \
            [(f.get("link"), f.get("company")) for f in filings] + [(o["why_link"], o["country"]) for o in other]
    for i in investors:
        every += [(d.get("link"), "%s - %s" % (d.get("company"), i["name"])) for d in i["deals"]]
        if i["partner"] and i["partner"].get("link"):
            every.append((i["partner"]["link"], "%s - %s" % (i["partner"]["name"], i["name"])))
    for link, title in every:
        if is_link(link) and link not in sources:
            sources[link] = {"title": title or link, "link": link, "checked": "opened"}

    # Independent review (parts/review*.json from the reviewer helper): drop what the source does not support,
    # mark what could not be re-checked or differs in a detail.
    verdicts = {r.get("id"): r for r in P["review"] if r.get("id")}
    dropped_review = []
    def judge(item, rid):
        r = verdicts.get(rid)
        if not r:
            return True
        v = r.get("verdict")
        if v == "not_supported":
            dropped_review.append(rid)
            return False
        if v in ("partly", "unreachable"):
            item["review"] = "partly" if v == "partly" else "unconfirmed"
            item["review_note"] = str(r.get("note") or "")[:200]
        elif v == "confirmed":
            item["review"] = "confirmed"
        return True
    companies = [c for c in companies if judge(c, "C:" + c.get("name", ""))]
    programs = [g for g in programs if judge(g, "P:" + g.get("name", ""))]
    filings = [f for f in filings if judge(f, "F:" + f.get("company", ""))]
    for i in investors:
        i["deals"] = [d for d in i["deals"] if judge(d, "D:%s|%s" % (i["name"], d.get("company", "")))]
    review_items = [{"id": "C:" + c["name"], "type": "company round", "link": c.get("link"),
                     "claim": "%s raised %s %s in %s; investors: %s" % (c["name"], c.get("round", ""), c.get("amount", ""), c.get("month", ""),
                              ", ".join(x["name"] + (" (lead)" if x["role"] == "lead" else "") for x in c["investors"]))} for c in companies]
    review_items += [{"id": "D:%s|%s" % (i["name"], d.get("company")), "type": "investor deal", "link": d.get("link"),
                      "claim": "%s took part (%s) in %s %s around %s" % (i["name"], d.get("role"), d.get("company"), d.get("round", ""), d.get("month"))}
                     for i in investors for d in i["deals"]]
    review_items += [{"id": "P:" + g["name"], "type": "government program", "link": g.get("link"),
                      "claim": "%s: status %s, deadline %s, amount %s" % (g["name"], g["status"], g.get("deadline", ""), g.get("amount", ""))} for g in programs]
    review_items += [{"id": "F:" + f.get("company", ""), "type": "filing", "link": f.get("link"),
                      "claim": "%s filing %s %s %s" % (f.get("company"), f.get("form", ""), f.get("month"), f.get("amount", ""))} for f in filings]
    todo = [x for x in review_items if x["id"] not in verdicts and is_link(x["link"])]
    for old in glob.glob(os.path.join(a.folder, "review-batch-*.json")):
        os.remove(old)
    for n in range(0, len(todo), 25):
        with open(os.path.join(a.folder, "review-batch-%d.json" % (n // 25 + 1)), "w", encoding="utf-8") as fh:
            json.dump(todo[n:n + 25], fh, ensure_ascii=False, indent=1)

    data = {"version": 1, "generated": a.today, "run": a.run, "brief": brief, "companies": companies,
            "investors": investors, "programs": programs, "filings": filings, "other_countries": other,
            "outreach_plan": P["outreach_plan"], "sources": list(sources.values())}
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)

    # Report.
    text = json.dumps(data, ensure_ascii=False)
    gaps = [{"name": i["name"], "key": i["key"], "missing": [m for m, bad_ in (
        ("partner", i["group"] != "other" and not i["partner"]), ("deals", len(i["deals"]) < 2),
        ("hq_country", not i.get("hq_country")), ("email", not (i.get("email") or {}).get("lines")),
        ("outreach_steps", not i.get("outreach_steps")),
        ("type", bool(crit["types"] or crit["not_types"]) and not i.get("type")),
        ("check_size", bool(crit["must_in"] or crit["types"]) and not i.get("check_size")),
        ("local_deals", bool(crit["must_in"]) and not i.get("local_deals"))) if bad_]} for i in investors]
    gaps = [g for g in gaps if g["missing"]]
    with open(os.path.join(a.folder, "gaps.json"), "w", encoding="utf-8") as fh:
        json.dump(gaps, fh, ensure_ascii=False, indent=1)
    print("Data: %s" % os.path.abspath(out))
    print("Counts: %d companies, %d investors, %d programs (%d open/upcoming), %d filings, %d countries, %d sources"
          % (len(companies), len(investors), len(programs), sum(g["status"] != "closed" for g in programs),
             len(filings), len(other), len(sources)))
    if bad:
        print("Unreadable parts: " + "; ".join(bad))
    if excluded_cos:
        print("Excluded companies (your excluded types): " + "; ".join(excluded_cos))
    if no_category:
        print("Companies without a category (exclusions could not be checked): %d" % no_category)
    if excluded_inv:
        print("Excluded investors (fail your criteria): " + "; ".join(excluded_inv))
    if EMAIL.search(text):
        print("Warning: an email address is in the data; the dashboard blanks it, but remove it at the source.")
    no_src = sum(1 for x in companies + programs + filings if not (is_link(x.get("link")) and x.get("month")))
    no_src += sum(1 for i in investors for d in i["deals"] if not (is_link(d.get("link")) and d.get("month")))
    if no_src:
        print("Will be dropped by the dashboard (no link or month): %d items" % no_src)
    agg = sum(1 for i in investors for d in i["deals"] if d["source_quality"] == "aggregator") + \
        sum(1 for g in programs if g["source_quality"] == "aggregator")
    if agg:
        print("Aggregator-only sources: %d (shown with a marker; prefer a news or official page)" % agg)
    print("Gaps (%d investors, see gaps.json): " % len(gaps) +
          "; ".join("%s: %s" % (g["name"], ",".join(g["missing"])) for g in gaps[:12]) + (" ..." if len(gaps) > 12 else ""))
    # Investors named in similar companies' rounds that no helper has checked yet: the next investor-checker batches.
    known = {a_ for i in investors for a_ in aliases(i["name"])} | excluded_alias  # never re-check excluded ones
    cand = {}
    for c in companies:
        for x in c["investors"]:
            al = aliases(x["name"])
            if not al or set(al) & known:
                continue
            e = cand.setdefault(al[0], {"name": x["name"], "companies": [], "led": 0})
            e["companies"].append(c["name"] + (" (lead)" if x["role"] == "lead" else ""))
            e["led"] += x["role"] == "lead"
    cand = sorted(cand.values(), key=lambda e: (-len(e["companies"]), -e["led"]))[:max(0, max_i - len(investors))]
    with open(os.path.join(a.folder, "candidates.json"), "w", encoding="utf-8") as fh:
        json.dump(cand, fh, ensure_ascii=False, indent=1)
    if cand:
        print("Candidates to check (%d, see candidates.json): " % len(cand) +
              "; ".join("%s [%s]" % (e["name"], ", ".join(e["companies"])) for e in cand))
    if verdicts:
        vc = {}
        for x in review_items:
            v = (verdicts.get(x["id"]) or {}).get("verdict", "not checked")
            vc[v] = vc.get(v, 0) + 1
        print("Review: " + ", ".join("%s %d" % kv for kv in sorted(vc.items())) +
              (("; dropped as not supported: " + "; ".join(dropped_review)) if dropped_review else ""))
    if todo:
        print("To review: %d claims in %d review-batch-*.json files" % (len(todo), -(-len(todo) // 25)))
    soon = [g for g in programs if g["status"] != "closed"][:4]
    if soon:
        print("Programs open/upcoming: " + "; ".join("%s (%s, %s)" % (g["name"][:60], g["status"], g.get("deadline") or "no deadline")
                                                    for g in soon))
    node, core = shutil.which("node"), os.path.join(HERE, "core.cjs")
    if not os.path.exists(core):
        core = os.path.normpath(os.path.join(HERE, "..", "..", "src", "core.js"))
    if node and os.path.exists(core):
        js = ("const C=require(process.argv[1]);const d=JSON.parse(require('fs').readFileSync(process.argv[2],'utf8'));"
              "const p=C.prepare(d,process.argv[3]);console.log('Top: '+p.investors.slice(0,10).map(i=>i.name+' ['+i.tier+i.score+"
              "', '+i.status.toLowerCase()+(i.from_companies.length?', via '+i.from_companies.join('/'):'')+']').join('; '));")
        r = subprocess.run([node, "-e", js, core, out, a.today], capture_output=True, text=True)
        print(r.stdout.strip() or r.stderr.strip()[:300])
    return 0


if __name__ == "__main__":
    sys.exit(main())
