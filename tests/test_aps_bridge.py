"""Checks for bridge/aps_bridge.py. Run: python -m unittest tests/test_aps_bridge.py"""
import json
import os
import shutil
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "bridge"))
import aps_bridge as B  # noqa: E402

EX = os.path.join(HERE, "..", "bridge", "examples")
NY = ZoneInfo("America/New_York")


def read(name):
    with open(os.path.join(EX, name), encoding="utf-8-sig") as f:
        return f.read()


class Parse(unittest.TestCase):
    def test_rows_layout(self):
        s = B.parse_aim_export(read("aim_export_rows.txt"), tz=NY)
        self.assertEqual(len(s), 6)
        d = s[0]["data"]
        self.assertEqual(len(d["d_um"]), 51)          # '<0.523' channel left out
        self.assertAlmostEqual(d["d_um"][0], 0.542, places=3)
        self.assertAlmostEqual(d["d_um"][-1], 19.81, places=2)
        self.assertEqual(d["weight"], "dN/dlogDp")
        self.assertEqual(s[0]["t_start"], "2026-12-14T20:00:00-05:00")
        self.assertEqual(s[0]["t_end"], "2026-12-14T20:00:20-05:00")   # Sample Length 20 s
        self.assertEqual(s[5]["sample"], "6")
        self.assertTrue(all(v is not None for v in d["y"]))

    def test_columns_layout(self):
        s = B.parse_aim_export(read("aim_export_columns.txt"), tz=NY)
        self.assertEqual(len(s), 3)
        self.assertEqual(s[0]["data"]["weight"], "dN")
        self.assertEqual(s[2]["t_start"], "2026-12-14T20:02:40-05:00")   # 8:02:40 PM
        self.assertEqual(s[0]["sample"], "1")
        self.assertEqual(len(s[0]["data"]["d_um"]), 51)

    def test_not_an_aps_file(self):
        with self.assertRaises(ValueError):
            B.parse_aim_export("a,b,c\n1,2,3\n")


class Recorder:
    def __init__(self):
        self.batches = []

    def send(self, scans):
        self.batches.append([s["t_start"] for s in scans])
        return {}


class Watch(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.f = os.path.join(self.dir, "lab.txt")
        lines = read("aim_export_rows.txt").splitlines()
        self.head, self.rows = lines[:8], lines[8:]
        self.write(self.rows[:4])

    def tearDown(self):
        shutil.rmtree(self.dir)

    def write(self, rows):
        with open(self.f, "w", encoding="utf-8") as fh:
            fh.write("\n".join(self.head + rows) + "\n")
        old = time.time() - 10            # look settled, not mid-write
        os.utime(self.f, (old, old))

    def test_sends_each_scan_once(self):
        state = B.State(os.path.join(self.dir, "state.json"))
        rec = Recorder()
        self.assertEqual(B.scan_once(self.dir, "*.txt", state, rec, tz=NY, log=lambda *a: 0), 4)
        self.assertEqual(B.scan_once(self.dir, "*.txt", state, rec, tz=NY, log=lambda *a: 0), 0)
        # AIM re-exports the whole file with two more samples
        self.write(self.rows)
        os.utime(self.f, (time.time() - 5, time.time() - 5))
        self.assertEqual(B.scan_once(self.dir, "*.txt", state, rec, tz=NY, log=lambda *a: 0), 2)
        # a restarted bridge reads the state file and sends nothing again
        state2 = B.State(os.path.join(self.dir, "state.json"))
        state2.mtimes = {}
        self.assertEqual(B.scan_once(self.dir, "*.txt", state2, rec, tz=NY, log=lambda *a: 0), 0)
        self.assertEqual(sum(len(b) for b in rec.batches), 6)

    def test_file_still_being_written_waits(self):
        os.utime(self.f, None)            # modified just now
        rec = Recorder()
        self.assertEqual(B.scan_once(self.dir, "*.txt", B.State(None), rec, tz=NY), 0)


class FakeIngest(BaseHTTPRequestHandler):
    fail_next = 0
    received = []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["content-length"])))
        FakeIngest.received.append((self.path, {k.lower(): v for k, v in self.headers.items()}, body))
        if FakeIngest.fail_next:
            FakeIngest.fail_next -= 1
            self.send_response(503)
            self.end_headers()
            return
        out = json.dumps({"stored": len(body["scans"]), "skipped": 0}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *a):
        pass


class Send(unittest.TestCase):
    def setUp(self):
        self.srv = HTTPServer(("127.0.0.1", 0), FakeIngest)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.srv.server_port}"
        FakeIngest.received = []
        self.dir = tempfile.mkdtemp()
        shutil.copy(os.path.join(EX, "aim_export_rows.txt"), self.dir)
        old = time.time() - 10
        os.utime(os.path.join(self.dir, "aim_export_rows.txt"), (old, old))

    def tearDown(self):
        self.srv.shutdown()
        shutil.rmtree(self.dir)

    def test_request_shape_and_retry(self):
        token = "ab" * 32
        sender = B.Sender(self.url, "sb_publishable_test", token)
        state = B.State(os.path.join(self.dir, "s.json"))
        FakeIngest.fail_next = 1
        with self.assertRaises(Exception):
            B.scan_once(self.dir, "*.txt", state, sender, tz=NY, log=lambda *a: 0)
        self.assertFalse(state.sent)      # nothing marked after a failed send
        self.assertEqual(B.scan_once(self.dir, "*.txt", state, sender, tz=NY, log=lambda *a: 0), 6)
        path, headers, body = FakeIngest.received[-1]
        self.assertEqual(path, "/functions/v1/ingest")
        self.assertEqual(headers["x-stream-token"], token)
        self.assertEqual(headers["apikey"], "sb_publishable_test")
        self.assertNotIn("authorization", headers)   # new-style keys are not JWTs
        self.assertEqual(len(body["scans"]), 6)
        self.assertEqual(set(body["scans"][0]), {"t_start", "t_end", "data"})


if __name__ == "__main__":
    unittest.main()
