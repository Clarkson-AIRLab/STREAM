# APS bridge

Sends scans from a TSI APS 3321 to STREAM while Aerosol Instrument Manager
(AIM) keeps running the instrument. The bridge watches the folder AIM exports
into and sends each new sample once.

## On the APS computer

1. Install Python 3.9 or newer. Nothing else is needed.
2. Copy `aps_bridge.py` to the computer.
3. In AIM, export to a text file in a folder of your choice (rows or columns,
   comma or tab separated, any weighting). The bridge reads the diameters and
   the weighting from the file.
4. Try it without sending anything:
   ```
   python aps_bridge.py --watch "C:\APS\exports" --dry-run --once
   ```
   Each sample should print with its start time and 51 channels.
5. Make `stream_bridge.json` next to the script. The address and key are the
   lab project's public values (`supabase/project.json`); the token is secret:
   ```json
   { "url": "https://nsqwcgivsbbscwpmakev.supabase.co",
     "anon_key": "sb_publishable_8dolSSrY-PkOq44AVDuy5A_ZUi0s4uR",
     "token": "<this stream's token>" }
   ```
6. Run it:
   ```
   python aps_bridge.py --watch "C:\APS\exports" --config stream_bridge.json --tz America/New_York
   ```
   It looks every 10 s (`--interval`), waits until a file has stopped
   changing, and retries with growing pauses if the network drops. Scans
   already sent are listed in `.stream_bridge_state.json` in the export
   folder, so re-exporting a whole file or restarting sends nothing twice.

## What it sends

One scan per AIM sample: start and end time, channel midpoints in µm (the
`<0.523` channel is left out), the values as exported, and the weighting
(`dN/dlogDp`, `dN`, `dS/dlogDp`, ...). Times are taken in the AIM computer's
time zone unless `--tz` is given.

`examples/` has two made-up exports in the two layouts AIM can write; the
tests in `tests/test_aps_bridge.py` use them. A real export from the lab's
APS should be added there to confirm the parser.
