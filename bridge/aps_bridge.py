#!/usr/bin/env python3
"""STREAM bridge for the TSI APS: watch the files Aerosol Instrument Manager
(AIM) exports and send each new scan to STREAM.

AIM keeps control of the instrument; the bridge only reads the text files you
export (File > Export, or AIM's automatic export). Each sample row becomes one
scan. Scans already sent are remembered in a small state file, so re-exporting
a whole file, or restarting the bridge, does not send anything twice.

Standard library only (Python 3.9+). Typical use on the APS computer:

    python aps_bridge.py --watch "C:\\APS\\exports" --config stream_bridge.json

    # try it without sending anything:
    python aps_bridge.py --watch exports --dry-run --once

stream_bridge.json holds the project address, its public (anon) key and the
stream token from create_stream; see README.md. Keep the token private.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import glob
import io
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None

# Diameters an APS reports, in micrometres. Cells in this range in a header
# row (or first column) are taken as channel midpoints.
D_MIN_UM, D_MAX_UM = 0.3, 25.0
MIN_CHANNELS = 10

WEIGHT_RE = re.compile(r"\bd\s*([NSVM])\s*/\s*d\s*log\s*D\s*p\b", re.I)
WEIGHT_NAMES = {"N": "dN/dlogDp", "S": "dS/dlogDp", "V": "dV/dlogDp", "M": "dM/dlogDp"}
DATE_FORMATS = ("%m/%d/%y", "%m/%d/%Y", "%Y-%m-%d", "%d.%m.%Y", "%Y/%m/%d")
TIME_FORMATS = ("%H:%M:%S", "%H:%M", "%I:%M:%S %p", "%I:%M %p")


# ---------------------------------------------------------------------------
# Parsing
# ---------------------------------------------------------------------------
def _num(cell: str):
    s = cell.strip().replace("\u00b5", "u")
    if not s or s.startswith("<") or s.startswith(">"):
        return None
    try:
        v = float(s)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def _rows(text: str):
    sample = text[:4096]
    delim = "\t" if sample.count("\t") > sample.count(",") else ","
    return [[c.strip() for c in r] for r in csv.reader(io.StringIO(text), delimiter=delim)]


def _diameter_run(cells):
    """Longest run of increasing diameters in a list of cells -> (start, stop)."""
    best, start, prev = (0, 0), None, None
    for i, c in enumerate(cells + [""]):
        v = _num(c)
        ok = v is not None and D_MIN_UM <= v <= D_MAX_UM and (prev is None or v > prev)
        if ok:
            if start is None:
                start = i
            prev = v
        else:
            if start is not None and i - start > best[1] - best[0]:
                best = (start, i)
            start, prev = None, None
            v2 = _num(c)
            if v2 is not None and D_MIN_UM <= v2 <= D_MAX_UM:
                start, prev = i, v2
    return best


def _parse_date(s: str):
    for f in DATE_FORMATS:
        try:
            return dt.datetime.strptime(s.strip(), f).date()
        except ValueError:
            pass
    return None


def _parse_time(s: str):
    for f in TIME_FORMATS:
        try:
            return dt.datetime.strptime(s.strip(), f).time()
        except ValueError:
            pass
    return None


def _find_weight(rows, override=None):
    if override:
        return override
    for r in rows[:60]:
        for c in r:
            m = WEIGHT_RE.search(c)
            if m:
                return WEIGHT_NAMES[m.group(1).upper()]
            if re.fullmatch(r"(?i)d\s*N|concentration|counts?", c.strip()):
                return "dN"
    return "dN/dlogDp"


def _sample_seconds(rows):
    for r in rows[:60]:
        for i, c in enumerate(r[:-1]):
            if re.search(r"(?i)sample\s*(length|time|duration)", c):
                v = _num(r[i + 1])
                if v and v > 0:
                    return v
    return None


def parse_aim_export(text: str, tz=None, weight=None):
    """Return a list of scans from one AIM text export.

    Handles row-per-sample exports (diameters across a header row) and
    column-per-sample exports (diameters down the first column). Each scan is
    {t_start, t_end, sample, data: {d_um, y, weight, instrument}}.
    """
    rows = _rows(text)
    w = _find_weight(rows, weight)
    secs = _sample_seconds(rows)
    tz = tz or dt.datetime.now().astimezone().tzinfo

    # Row per sample: a header row with a run of diameters.
    for hi, r in enumerate(rows):
        a, b = _diameter_run(r)
        if b - a >= MIN_CHANNELS:
            return _rows_layout(rows, hi, a, b, w, secs, tz)

    # Column per sample: diameters down the first column.
    first = [r[0] if r else "" for r in rows]
    a, b = _diameter_run(first)
    if b - a >= MIN_CHANNELS:
        return _columns_layout(rows, a, b, w, secs, tz)
    raise ValueError("no APS diameter channels found in this file")


def _stamp(date, tm, tz, secs):
    if date is None or tm is None:
        return None, None
    t0 = dt.datetime.combine(date, tm).replace(tzinfo=tz)
    t1 = t0 + dt.timedelta(seconds=secs) if secs else None
    return t0.isoformat(), (t1.isoformat() if t1 else None)


def _rows_layout(rows, hi, a, b, w, secs, tz):
    head = rows[hi]
    d = [_num(c) for c in head[a:b]]
    low = [h.lower() for h in head]
    di = next((i for i, h in enumerate(low) if "date" in h), None)
    ti = next((i for i, h in enumerate(low) if "time" in h and "dead" not in h), None)
    si = next((i for i, h in enumerate(low) if "sample" in h and "#" in h), 0)
    scans = []
    for r in rows[hi + 1:]:
        if len(r) < b:
            continue
        y = [_num(c) for c in r[a:b]]
        if sum(v is not None for v in y) < len(y) // 2:
            continue                       # a units row, blank row or a repeated header
        date = _parse_date(r[di]) if di is not None else None
        tm = _parse_time(r[ti]) if ti is not None else None
        t0, t1 = _stamp(date, tm, tz, secs)
        if t0 is None:
            continue
        scans.append({"t_start": t0, "t_end": t1, "sample": r[si] if si < len(r) else "",
                      "data": {"d_um": d, "y": y, "weight": w, "instrument": "tsi-3321"}})
    return scans


def _columns_layout(rows, a, b, w, secs, tz):
    d = [_num(rows[i][0]) for i in range(a, b)]
    label_rows = rows[:a]

    def find(word, avoid=("dead", "length", "duration")):
        for r in label_rows:
            lab = r[0].lower() if r else ""
            if word in lab and not any(x in lab for x in avoid):
                return r
        return None

    dates, times, samples = find("date"), find("time"), find("sample")
    ncol = max(len(rows[i]) for i in range(a, b))
    scans = []
    for j in range(1, ncol):
        y = [_num(rows[i][j]) if j < len(rows[i]) else None for i in range(a, b)]
        if sum(v is not None for v in y) < len(y) // 2:
            continue
        date = _parse_date(dates[j]) if dates and j < len(dates) else None
        tm = _parse_time(times[j]) if times and j < len(times) else None
        t0, t1 = _stamp(date, tm, tz, secs)
        if t0 is None:
            continue
        scans.append({"t_start": t0, "t_end": t1,
                      "sample": samples[j] if samples and j < len(samples) else str(j),
                      "data": {"d_um": d, "y": y, "weight": w, "instrument": "tsi-3321"}})
    return scans


# ---------------------------------------------------------------------------
# Sending
# ---------------------------------------------------------------------------
class Sender:
    def __init__(self, url, anon_key, token, timeout=20):
        self.endpoint = url.rstrip("/") + "/functions/v1/ingest"
        self.anon_key, self.token, self.timeout = anon_key, token, timeout

    def send(self, scans):
        body = json.dumps({"scans": [{k: s[k] for k in ("t_start", "t_end", "data")}
                                     for s in scans]}).encode()
        headers = {"content-type": "application/json", "x-stream-token": self.token}
        if self.anon_key:
            headers["apikey"] = self.anon_key
            if self.anon_key.startswith("eyJ"):       # legacy anon key (a JWT)
                headers["authorization"] = "Bearer " + self.anon_key
        req = urllib.request.Request(self.endpoint, data=body, method="POST", headers=headers)
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return json.loads(r.read() or b"{}")


class DryRun:
    def send(self, scans):
        for s in scans:
            y = [v for v in s["data"]["y"] if v is not None]
            print(f"  scan {s['sample'] or '?':>5}  {s['t_start']}  {len(y)} channels  "
                  f"sum={sum(y):.4g} {s['data']['weight']}")
        return {"stored": len(scans), "skipped": 0, "dry_run": True}


# ---------------------------------------------------------------------------
# Watching
# ---------------------------------------------------------------------------
class State:
    """Remembers which scans were sent (by start time) and each file's mtime."""
    KEEP = 50000

    def __init__(self, path):
        self.path = path
        self.sent, self.mtimes = [], {}
        if path and os.path.exists(path):
            with open(path) as f:
                s = json.load(f)
            self.sent, self.mtimes = s.get("sent", []), s.get("mtimes", {})
        self._set = set(self.sent)

    def is_sent(self, key):
        return key in self._set

    def mark(self, keys):
        for k in keys:
            if k not in self._set:
                self.sent.append(k)
                self._set.add(k)
        if len(self.sent) > self.KEEP:
            drop = self.sent[:-self.KEEP]
            self.sent = self.sent[-self.KEEP:]
            self._set.difference_update(drop)

    def save(self):
        if not self.path:
            return
        tmp = self.path + ".tmp"
        with open(tmp, "w") as f:
            json.dump({"sent": self.sent, "mtimes": self.mtimes}, f)
        os.replace(tmp, self.path)


def scan_once(folder, pattern, state, sender, tz=None, weight=None, batch=50, log=print):
    """Look at every matching file once; send scans not sent before."""
    sent_total = 0
    for path in sorted(glob.glob(os.path.join(folder, pattern))):
        try:
            mt = os.path.getmtime(path)
        except OSError:
            continue
        if state.mtimes.get(path) == mt:
            continue
        if time.time() - mt < 2:           # AIM may still be writing it
            continue
        try:
            with open(path, encoding="utf-8-sig", errors="replace") as f:
                scans = parse_aim_export(f.read(), tz=tz, weight=weight)
        except ValueError as e:
            log(f"skip {os.path.basename(path)}: {e}")
            state.mtimes[path] = mt
            continue
        new = [s for s in scans if not state.is_sent(s["t_start"])]
        for i in range(0, len(new), batch):
            part = new[i:i + batch]
            sender.send(part)              # raises on failure: retried next pass
            state.mark(s["t_start"] for s in part)
            state.save()
            sent_total += len(part)
        state.mtimes[path] = mt
        state.save()
        if new:
            log(f"{os.path.basename(path)}: sent {len(new)} new scan(s)")
    return sent_total


def load_config(path):
    cfg = {}
    if path:
        with open(path) as f:
            cfg = json.load(f)
    cfg.setdefault("url", os.environ.get("STREAM_URL", ""))
    cfg.setdefault("anon_key", os.environ.get("STREAM_ANON_KEY", ""))
    cfg.setdefault("token", os.environ.get("STREAM_TOKEN", ""))
    return cfg


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--watch", required=True, help="folder AIM exports into")
    p.add_argument("--pattern", default="*.txt", help="file pattern (default *.txt)")
    p.add_argument("--config", help="JSON with url, anon_key, token")
    p.add_argument("--state", help="state file (default: .stream_bridge_state.json in the folder)")
    p.add_argument("--interval", type=float, default=10, help="seconds between looks (default 10)")
    p.add_argument("--tz", help="time zone of the AIM computer, e.g. America/New_York "
                                "(default: this computer's)")
    p.add_argument("--weight", help="override the weighting if the file does not say, e.g. dN")
    p.add_argument("--dry-run", action="store_true", help="print scans instead of sending")
    p.add_argument("--once", action="store_true", help="look once and stop")
    a = p.parse_args(argv)

    tz = ZoneInfo(a.tz) if a.tz and ZoneInfo else None
    if a.dry_run:
        sender, state = DryRun(), State(None)
    else:
        cfg = load_config(a.config)
        missing = [k for k in ("url", "token") if not cfg.get(k)]
        if missing:
            p.error("missing " + ", ".join(missing) + " (config file or STREAM_* variables)")
        sender = Sender(cfg["url"], cfg["anon_key"], cfg["token"])
        state = State(a.state or os.path.join(a.watch, ".stream_bridge_state.json"))

    print(f"watching {a.watch} for {a.pattern}" + (" (dry run)" if a.dry_run else ""))
    wait = a.interval
    while True:
        try:
            scan_once(a.watch, a.pattern, state, sender, tz=tz, weight=a.weight)
            wait = a.interval
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            msg = e.read().decode(errors="replace")[:200] if isinstance(e, urllib.error.HTTPError) else ""
            print(f"send failed ({e}) {msg}; will retry", file=sys.stderr)
            if isinstance(e, urllib.error.HTTPError) and e.code in (400, 401, 413):
                print("the server refused these scans; check the token and the file", file=sys.stderr)
            wait = min(wait * 2, 300)
        if a.once:
            return 0
        time.sleep(wait)


if __name__ == "__main__":
    sys.exit(main())
