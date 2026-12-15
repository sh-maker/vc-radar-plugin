"""python -m unittest tests/test_merge.py  (from the repository root)"""
import json, os, shutil, subprocess, sys, tempfile, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MERGE = os.path.join(ROOT, "skills", "vc-radar", "merge.py")


class MergeTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        shutil.copytree(os.path.join(ROOT, "tests", "fixtures", "parts"), os.path.join(self.dir, "parts"))
        r = subprocess.run([sys.executable, MERGE, self.dir, "--today", "2026-12-08"], capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.report = r.stdout
        with open(os.path.join(self.dir, "vc-radar-data.json"), encoding="utf-8") as fh:
            self.d = json.load(fh)

    def tearDown(self):
        shutil.rmtree(self.dir)

    def inv(self, name):
        return [i for i in self.d["investors"] if i["name"] == name][0]

    def test_shape_and_brief(self):
        self.assertEqual(self.d["version"], 1)
        self.assertEqual(self.d["brief"]["company"], "Clinicly (sample)")

    def test_from_companies_and_leads_use_aliases(self):
        a = self.inv("Alpha Ventures")
        self.assertEqual(sorted(a["from_companies"]), ["ClinicOS (sample)", "ScribeCo (sample)"])
        self.assertEqual(a["led_count"], 2)
        self.assertNotIn("stages_source", a)  # unknown fields dropped

    def test_allowed_values(self):
        self.assertEqual(self.inv("Beta Capital")["group"], "other")
        st = {g["name"]: g["status"] for g in self.d["programs"]}
        self.assertEqual(st["State Seed Grant (sample)"], "open")
        self.assertEqual(st["Old Scheme (sample)"], "closed")

    def test_source_quality(self):
        deals = {d["company"]: d["source_quality"] for d in self.inv("Alpha Ventures")["deals"]}
        self.assertEqual(deals["LabNow (sample)"], "aggregator")
        self.assertEqual(self.d["programs"][0]["source_quality"], "official")

    def test_other_country_investors_are_added(self):
        delta = self.inv("Delta Health Fund")
        self.assertEqual(self.d["other_countries"][0]["investor_keys"], [delta["key"]])
        self.assertEqual(delta["deals"][0]["company"], "NoteAI (sample)")

    def test_review_is_applied(self):
        alpha = {d["company"]: d for d in self.inv("Alpha Ventures")["deals"]}
        self.assertEqual(alpha["LabNow (sample)"]["review"], "unconfirmed")
        self.assertEqual(self.inv("Beta Capital")["deals"], [])  # not supported -> removed
        prog = [g for g in self.d["programs"] if g["name"] == "State Seed Grant (sample)"][0]
        self.assertEqual(prog["review"], "partly")
        self.assertIn("not supported", self.report)

    def test_review_batches_written_for_unchecked_claims(self):
        with open(os.path.join(self.dir, "review-batch-1.json"), encoding="utf-8") as fh:
            ids = [x["id"] for x in json.load(fh)]
        self.assertIn("C:ClinicOS (sample)", ids)
        self.assertNotIn("C:ScribeCo (sample)", ids)

    def test_oversized_part_is_refused(self):
        big = os.path.join(self.dir, "parts", "huge.json")
        with open(big, "w") as fh:
            fh.write('{"companies": [' + ",".join(['{"name":"x"}'] * 600000) + "]}")
        r = subprocess.run([sys.executable, MERGE, self.dir], capture_output=True, text=True)
        self.assertIn("Unreadable parts: huge.json", r.stdout)

    def test_bracket_text_does_not_merge_different_firms(self):
        sys.path.insert(0, os.path.join(ROOT, "skills", "vc-radar"))
        import merge
        self.assertNotEqual(set(merge.aliases("X Ventures (India)")), set(merge.aliases("Y Capital (India)")))
        self.assertFalse(set(merge.aliases("X Ventures (India)")) & set(merge.aliases("Y Capital (India)")))
        self.assertIn("sanabil 500", merge.aliases("Sanabil Accelerator (Sanabil 500)"))
        self.assertIn("matrix india", merge.aliases("Z47 (formerly Matrix Partners India)"))

    def test_candidates_and_gaps(self):
        with open(os.path.join(self.dir, "candidates.json"), encoding="utf-8") as fh:
            cand = json.load(fh)
        self.assertEqual([c["name"] for c in cand], ["Gamma Angels"])
        self.assertIn("Beta Capital: deals", self.report)


if __name__ == "__main__":
    unittest.main()
