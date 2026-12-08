"""Put a VC Radar data file into the dashboard.

    python render.py vc-radar-data.json vc-radar-<company>-<date>.html [--csv] [--today YYYY-MM-DD]

Writes a self-contained HTML dashboard. With --csv also writes the CSV beside it (needs Node, which runs the same
core.js the dashboard uses; without Node, use the dashboard's CSV button). Python standard library only.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, "dashboard.html")
PLACEHOLDER = "__RADAR_DATA__"
CORE = os.path.normpath(os.path.join(HERE, "..", "..", "src", "core.js"))


def safe_json(data):
    """JSON that cannot end the <script> block early or break JavaScript parsing."""
    text = json.dumps(data, ensure_ascii=False)
    return (text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


def write_csv(data_path, csv_path, today):
    node = shutil.which("node")
    if not node or not os.path.exists(CORE):
        print("CSV not written: Node.js is not available here. Use the CSV button in the dashboard.")
        return False
    script = ("const C=require(process.argv[1]);const fs=require('fs');"
              "const d=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));"
              "fs.writeFileSync(process.argv[3],C.toCSV(C.prepare(d,process.argv[4]||d.generated)),'utf8');")
    subprocess.run([node, "-e", script, CORE, data_path, csv_path, today or ""], check=True)
    return True


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("data")
    ap.add_argument("out")
    ap.add_argument("--csv", action="store_true")
    ap.add_argument("--today")
    a = ap.parse_args(argv)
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
    html = html.replace(PLACEHOLDER, safe_json(data), 1)
    with open(a.out, "w", encoding="utf-8") as fh:
        fh.write(html)
    print("Dashboard: %s" % os.path.abspath(a.out))
    if a.csv:
        csv_path = os.path.splitext(a.out)[0] + ".csv"
        if write_csv(a.data, csv_path, a.today):
            print("CSV: %s" % os.path.abspath(csv_path))
    return 0


if __name__ == "__main__":
    sys.exit(main())
