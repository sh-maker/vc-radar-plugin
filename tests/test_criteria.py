"""python -m unittest tests/test_criteria.py  (from the repository root)"""
import json, os, shutil, subprocess, sys, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SK = os.path.join(ROOT, "skills", "vc-radar")


class CriteriaTest(unittest.TestCase):
    """The founder's rules are hard filters: misfits are left out and can never score high."""

    @classmethod
    def setUpClass(cls):
        cls.dir = tempfile.mkdtemp()
        shutil.copytree(os.path.join(ROOT, "tests", "fixtures", "criteria", "parts"), os.path.join(cls.dir, "parts"))
        r = subprocess.run([sys.executable, os.path.join(SK, "merge.py"), cls.dir, "--today", "2026-12-15"], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        cls.report = r.stdout
        with open(os.path.join(cls.dir, "vc-radar-data.json"), encoding="utf-8") as fh:
            cls.d = json.load(fh)

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.dir)

    def test_excluded_company_types_are_removed(self):
        names = [c["name"] for c in self.d["companies"]]
        self.assertEqual(names, ["CatchLog (sample)"])
        self.assertIn("SensorBuoy (sample) (hardware vendors)", self.report)
        self.assertIn("PlantFlow (sample) (food processing)", self.report)

    def test_investors_failing_rules_are_left_out(self):
        names = {i["name"] for i in self.d["investors"]}
        self.assertNotIn("Big Seed VC (sample)", names)          # VC not on the type list
        self.assertNotIn("Ocean Family Office (sample)", names)  # no investment in Canada
        self.assertIn("East Coast Angels (sample)", names)
        self.assertIn("Excluded investors", self.report)

    def test_excluded_investors_are_not_candidates_again(self):
        with open(os.path.join(self.dir, "candidates.json"), encoding="utf-8") as fh:
            self.assertNotIn("Big Seed VC (sample)", [c["name"] for c in json.load(fh)])

    def test_switched_off_sections_are_empty(self):
        self.assertEqual(self.d["programs"], [])
        self.assertEqual(self.d["other_countries"], [])

    def test_scores_honour_the_rules(self):
        node = shutil.which("node")
        if not node:
            self.skipTest("node not available")
        js = ("const C=require(process.argv[1]);const d=JSON.parse(require('fs').readFileSync(process.argv[2]));"
              "const raw=JSON.parse(require('fs').readFileSync(process.argv[3]));"
              "d.investors=d.investors.concat(raw.investors.filter(i=>!d.investors.some(x=>x.name===i.name)));"
              "const p=C.prepare(d,'2026-12-15');console.log(JSON.stringify(p.investors.map(i=>[i.name,i.score,i.tier,i.meets])));"
              "console.log(JSON.stringify(C.workbookSheets(p).map(s=>s.name)));")
        r = subprocess.run([node, "-e", js, os.path.join(ROOT, "src", "core.js"), os.path.join(self.dir, "vc-radar-data.json"),
                            os.path.join(self.dir, "parts", "investors-1.json")], capture_output=True, text=True, check=True)
        rows, sheets = [json.loads(x) for x in r.stdout.strip().splitlines()]
        by = {n: (s, t, m) for n, s, t, m in rows}
        self.assertTrue(by["East Coast Angels (sample)"][2])
        for misfit in ("Big Seed VC (sample)", "Ocean Family Office (sample)", "Mega Investment Group (sample)"):
            self.assertFalse(by[misfit][2], misfit)
            self.assertLessEqual(by[misfit][0], 3, misfit)
            self.assertEqual(by[misfit][1], "Cut", misfit)
        self.assertEqual(rows[0][0], "East Coast Angels (sample)")
        self.assertIn("2 Angel groups", sheets)
        self.assertFalse(any("Government Programs" in s for s in sheets))


if __name__ == "__main__":
    unittest.main()
