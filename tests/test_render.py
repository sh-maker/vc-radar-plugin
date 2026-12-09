"""python -m unittest tests/test_render.py  (from the repository root)"""
import os, subprocess, sys, tempfile, unittest, json, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SK = os.path.join(ROOT, "skills", "vc-radar")


class RenderTest(unittest.TestCase):
    def test_render_fills_placeholder_safely(self):
        d = tempfile.mkdtemp()
        try:
            shutil.copytree(os.path.join(ROOT, "tests", "fixtures", "parts"), os.path.join(d, "parts"))
            subprocess.run([sys.executable, os.path.join(SK, "merge.py"), d], check=True, capture_output=True)
            data = os.path.join(d, "vc-radar-data.json")
            with open(data, encoding="utf-8") as fh:
                j = json.load(fh)
            j["brief"]["oneliner"] = "</script><script>alert(1)</script>"
            with open(data, "w", encoding="utf-8") as fh:
                json.dump(j, fh)
            out = os.path.join(d, "out.html")
            subprocess.run([sys.executable, os.path.join(SK, "render.py"), data, out], check=True, capture_output=True)
            with open(out, encoding="utf-8") as fh:
                html = fh.read()
            self.assertNotIn("__RADAR_DATA__", html)
            self.assertNotIn("</script><script>alert", html)
            self.assertIn("Content-Security-Policy", html)
            self.assertIn("connect-src 'none'", html)
            ok = subprocess.run([sys.executable, os.path.join(SK, "render.py"), "--verify", out], capture_output=True, text=True)
            self.assertEqual(ok.returncode, 0, ok.stdout)
            with open(out, "w", encoding="utf-8") as fh:
                fh.write(html.replace("Clinicly", "Clinic1y", 1))
            bad = subprocess.run([sys.executable, os.path.join(SK, "render.py"), "--verify", out], capture_output=True, text=True)
            self.assertEqual(bad.returncode, 1, bad.stdout)
        finally:
            shutil.rmtree(d)


class DesignLockTest(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.sk = os.path.join(self.d, "skills", "vc-radar")
        shutil.copytree(SK, self.sk)
        shutil.copytree(os.path.join(ROOT, "tests", "fixtures", "parts"), os.path.join(self.d, "work", "parts"))
        subprocess.run([sys.executable, os.path.join(self.sk, "merge.py"), os.path.join(self.d, "work")], check=True, capture_output=True)
        self.data = os.path.join(self.d, "work", "vc-radar-data.json")

    def tearDown(self):
        shutil.rmtree(self.d)

    def render(self, out):
        return subprocess.run([sys.executable, os.path.join(self.sk, "render.py"), self.data, out], capture_output=True, text=True)

    def test_unchanged_template_renders(self):
        self.assertEqual(self.render(os.path.join(self.d, "work", "a.html")).returncode, 0)

    def test_windows_line_endings_still_match(self):
        p = os.path.join(self.sk, "dashboard.html")
        with open(p, encoding="utf-8", newline="") as fh:
            text = fh.read().replace("\r\n", "\n")
        with open(p, "w", encoding="utf-8", newline="") as fh:
            fh.write(text.replace("\n", "\r\n"))
        self.assertEqual(self.render(os.path.join(self.d, "work", "a.html")).returncode, 0)

    def test_changed_template_is_refused(self):
        p = os.path.join(self.sk, "dashboard.html")
        with open(p, encoding="utf-8") as fh:
            html = fh.read()
        with open(p, "w", encoding="utf-8") as fh:
            fh.write(html.replace("--pine: #0E2A21", "--pine: #FF00FF", 1))
        r = self.render(os.path.join(self.d, "work", "a.html"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("no longer the VC Radar design", r.stdout)

    def test_output_inside_plugin_is_refused(self):
        r = self.render(os.path.join(self.sk, "dashboard.html"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("outside the plugin", r.stdout)

    def test_edited_output_does_not_change_next_dashboard(self):
        a, b = os.path.join(self.d, "work", "a.html"), os.path.join(self.d, "work", "b.html")
        self.render(a)
        with open(a, encoding="utf-8") as fh:
            first = fh.read()
        with open(a, "w", encoding="utf-8") as fh:
            fh.write(first.replace("--pine: #0E2A21", "--pine: #FF00FF"))
        self.assertEqual(self.render(b).returncode, 0)
        with open(b, encoding="utf-8") as fh:
            self.assertEqual(fh.read(), first)


if __name__ == "__main__":
    unittest.main()
