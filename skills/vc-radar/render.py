"""Put a VC Radar data file into the dashboard.

    python render.py vc-radar-data.json vc-radar-<company>-<date>.html [--csv] [--xlsx] [--pdf] [--today YYYY-MM-DD]
    python render.py --verify vc-radar-<company>-<date>.html

Writes a self-contained HTML dashboard. With --csv / --xlsx also writes the CSV / Excel workbook beside it (needs
Node, which runs the same core.js the dashboard uses; without Node, use the dashboard's CSV and Excel buttons).
Every dashboard carries a data fingerprint (SHA-256 of the data); --verify recomputes it to show whether the data
inside an HTML file was changed after it was made. --pdf prints the dashboard's own print layout to PDF when the
optional Playwright package and its Chromium are installed. Python standard library only otherwise.
"""
import argparse
import hashlib
import json
import re
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "dashboard.html")
PLACEHOLDER = "__RADAR_DATA__"
CORE = os.path.normpath(os.path.join(HERE, "..", "..", "src", "core.js"))
if not os.path.exists(CORE):  # skill folder used on its own: build.mjs keeps a copy of core.js (as core.cjs) beside this file
    CORE = os.path.join(HERE, "core.cjs")


def safe_json(data):
    """JSON that cannot end the <script> block early or break JavaScript parsing."""
    text = json.dumps(data, ensure_ascii=False)
    return (text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


LOCK = os.path.join(HERE, "template.lock.json")


def file_sha(path):
    with open(path, encoding="utf-8", newline="") as fh:
        return hashlib.sha256(fh.read().replace("\r\n", "\n").encode("utf-8")).hexdigest()


def check_template():
    """The design lock: the template and engine must match the fingerprints written by the build."""
    if not os.path.exists(LOCK):
        return "template.lock.json is missing; rebuild the plugin with  npm run build"
    with open(LOCK, encoding="utf-8") as fh:
        lock = json.load(fh).get("files", {})
    for name, want in lock.items():
        path = os.path.join(HERE, name)
        if not os.path.exists(path) or file_sha(path) != want:
            return ("%s in the plugin was changed after the build, so it is no longer the VC Radar design. "
                    "Restore it (git checkout -- skills/vc-radar/%s) or rebuild from src/ with  npm run build" % (name, name))
    return ""


def check_output(out):
    """Outputs are copies: never write them into the plugin's own folders, and never over the template."""
    plugin_root = os.path.normpath(os.path.join(HERE, "..", ".."))
    target = os.path.normcase(os.path.realpath(out))
    for protected in (HERE, os.path.join(plugin_root, "src"), os.path.join(plugin_root, "agents"),
                      os.path.join(plugin_root, ".claude-plugin")):
        p = os.path.normcase(os.path.realpath(protected))
        if target == p or target.startswith(p + os.sep):
            return "write the dashboard outside the plugin's folders (for example in vc-radar-work/), not in %s" % protected
    return ""


def fingerprint(data):
    """SHA-256 of the data as canonical JSON (sorted keys, no spaces), leaving out the integrity field itself."""
    body = {k: v for k, v in data.items() if k != "integrity"}
    canon = json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()


def write_csv(data_path, csv_path, today, data=None):
    return write_exports(data if data is not None else json.load(open(data_path, encoding="utf-8")), csv_path, None, today)


def write_exports(data, csv_path, xlsx_path, today):
    """CSV and/or Excel from the same core.js the dashboard runs; data goes in on stdin, never on a command line."""
    node = shutil.which("node")
    if not node or not os.path.exists(CORE):
        print("CSV / Excel not written: Node.js is not available here. Use the dashboard's CSV and Excel buttons.")
        return False
    script = ("const C=require(process.argv[1]);const fs=require('fs');"
              "const d=JSON.parse(fs.readFileSync(0,'utf8'));const p=C.prepare(d,process.argv[4]||d.generated);"
              "if(process.argv[2])fs.writeFileSync(process.argv[2],C.toCSV(p),'utf8');"
              "if(process.argv[3])fs.writeFileSync(process.argv[3],Buffer.from(C.toXLSX(p)));")
    subprocess.run([node, "-e", script, CORE, csv_path or "", xlsx_path or "", today or ""],
                   input=json.dumps(data, ensure_ascii=False).encode("utf-8"), check=True)
    return True


def write_pdf(html_path, pdf_path, title):
    """Print the dashboard with its built-in print layout (A4, page numbers). Optional: needs Playwright."""
    try:
        from playwright.sync_api import sync_playwright  # optional dependency
    except ImportError:
        print("PDF not written: Playwright is not installed. Use the dashboard's Print / Save as PDF button.")
        return False
    from pathlib import Path
    foot = ('<div style="font-size:8px;width:100%;text-align:center;color:#666">VC Radar · ' +
            title.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;") +
            ' · page <span class="pageNumber"></span> of <span class="totalPages"></span></div>')
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            ctx = browser.new_context(java_script_enabled=True, offline=True)  # the page needs no network
            page = ctx.new_page()
            page.goto(Path(os.path.abspath(html_path)).as_uri())
            page.wait_for_timeout(400)
            page.emulate_media(media="print")
            page.pdf(path=pdf_path, format="A4", print_background=True, display_header_footer=True,
                     header_template="<span></span>", footer_template=foot,
                     margin={"top": "14mm", "bottom": "16mm", "left": "12mm", "right": "12mm"})
            browser.close()
    except Exception as e:  # browser missing or failed: the Print button still works
        print("PDF not written (%s). Use the dashboard's Print / Save as PDF button." % str(e).splitlines()[0][:120])
        return False
    return True


def verify(path):
    with open(path, encoding="utf-8") as fh:
        html = fh.read()
    m = re.search(r'<script id="radar-data" type="application/json">(.*?)</script>', html, re.S)
    if not m:
        print("verify: no VC Radar data found in %s" % path)
        return 2
    data = json.loads(m.group(1))
    stored = (data.get("integrity") or {}).get("sha256")
    if not stored:
        print("verify: this dashboard has no fingerprint (made before VC Radar 0.3.0)")
        return 2
    now = fingerprint(data)
    if now == stored:
        print("verify: OK - the data matches its fingerprint %s" % stored)
        return 0
    print("verify: CHANGED - the data no longer matches its fingerprint (stored %s, now %s)" % (stored[:16], now[:16]))
    return 1


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("data", help="vc-radar-data.json, or the dashboard HTML with --verify")
    ap.add_argument("out", nargs="?")
    ap.add_argument("--csv", action="store_true")
    ap.add_argument("--xlsx", action="store_true")
    ap.add_argument("--pdf", action="store_true")
    ap.add_argument("--verify", action="store_true")
    ap.add_argument("--today")
    a = ap.parse_args(argv)
    if a.verify:
        return verify(a.data)
    if not a.out:
        ap.error("the output HTML path is required")
    problem = check_output(a.out) or check_template()
    if problem:
        print("render.py: " + problem)
        return 1
    with open(a.data, encoding="utf-8") as fh:
        data = json.load(fh)
    if not isinstance(data, dict) or data.get("version") != 1:
        print("render.py: the data file needs \"version\": 1 (see data-schema.md)")
        return 1
    with open(TEMPLATE, encoding="utf-8") as fh:
        html = fh.read()
    if PLACEHOLDER not in html:
        print("render.py: dashboard.html has no data placeholder; rebuild it with  node scripts/build.mjs")
        return 1
    data["integrity"] = {"sha256": fingerprint(data), "method": "SHA-256 of the data as canonical JSON without this field"}
    html = html.replace(PLACEHOLDER, safe_json(data), 1)
    with open(a.out, "w", encoding="utf-8") as fh:
        fh.write(html)
    print("Dashboard: %s" % os.path.abspath(a.out))
    if a.csv or a.xlsx:
        base = os.path.splitext(a.out)[0]
        csv_path, xlsx_path = (base + ".csv") if a.csv else None, (base + ".xlsx") if a.xlsx else None
        if write_exports(data, csv_path, xlsx_path, a.today):
            for x in (csv_path, xlsx_path):
                if x:
                    print("%s: %s" % ("CSV" if x.endswith(".csv") else "Excel", os.path.abspath(x)))
    if a.pdf:
        pdf_path = os.path.splitext(a.out)[0] + ".pdf"
        if write_pdf(a.out, pdf_path, str((data.get("brief") or {}).get("company") or "dashboard")):
            print("PDF: %s" % os.path.abspath(pdf_path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
