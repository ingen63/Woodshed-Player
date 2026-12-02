#!/usr/bin/env python3
"""Measurement of M1 (#168, docs/UMBAUPLAN-TAURI.md): runs the Tauri spike or the Flutter app in its
measuring mode and prints one JSON line with the values of docs/MIGRATION-MESSUNG.md.

    python3 tools/spike_bench.py tauri  apps/spike/src-tauri/target/release/wp-spike  [seconds]
    python3 tools/spike_bench.py flutter "app/build/macos/Build/Products/Release/Woodshed Player.app" [seconds]
    python3 tools/spike_bench.py web     apps/spike [seconds]     # built page (npm run build) in Chrome

The web mode serves the built page with `vite preview` (COOP/COEP) and opens it in headless Chrome with
sound allowed without a click (WP_CHROME or the usual places); its start time is the page's own
(navigation start to «ready»), the CPU that of Chrome's processes.

Both programs print «BENCH ready {epochMs}» once the window is shown and the generated test file is
loaded, and «BENCH result {...}» at the end (play to sound, stalls and lag of the long run). This script
adds the start time (from its own launch to «ready») and the CPU load: the processor time of the app and
of the processes it started, sampled every 2 s between «ready» and the end, divided by the wall time.
On macOS the WebView of Tauri runs in WebKit's own processes (not children of the app); their time
is counted from the processes named com.apple.WebKit.* that started after the launch (those of other
apps are older). Standard library only.
"""

import json
import os
import platform
import subprocess
import sys
import threading
import time


def program(kind, path):
    if kind == "flutter" and path.endswith(".app"):
        return [os.path.join(path, "Contents", "MacOS", "Woodshed Player")]
    return [path]


def cpu_seconds_unix(pid, since):
    """Processor time of [pid], its descendants and (macOS) the WebKit processes started after [since]
    (epoch seconds, the launch), in seconds. WebKit processes of other apps are older and left out."""
    out = subprocess.run(["ps", "-A", "-o", "pid=,ppid=,etime=,time=,comm="], capture_output=True, text=True).stdout
    age_limit = time.time() - since + 2
    rows = []
    for line in out.splitlines():
        parts = line.split(None, 4)
        if len(parts) == 5:
            young = parse_time(parts[2]) <= age_limit
            rows.append((int(parts[0]), int(parts[1]), parts[3], parts[4], young))
    tree = {pid}
    changed = True
    while changed:
        changed = False
        for p, pp, _, _, _ in rows:
            if pp in tree and p not in tree:
                tree.add(p)
                changed = True
    total = 0.0
    for p, _, t, comm, young in rows:
        if p in tree or (sys.platform == "darwin" and young and "com.apple.WebKit" in comm):
            total += parse_time(t)
    return total


def parse_time(t):
    """ps time: [[dd-]hh:]mm:ss[.cc]"""
    days = 0
    if "-" in t:
        d, t = t.split("-", 1)
        days = int(d)
    parts = [float(x) for x in t.split(":")]
    while len(parts) < 3:
        parts.insert(0, 0.0)
    return days * 86400 + parts[0] * 3600 + parts[1] * 60 + parts[2]


def cpu_seconds_windows(pid):
    """Processor time of [pid] and its descendants (WebView2 included), in seconds."""
    script = (
        "$all = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,KernelModeTime,UserModeTime;"
        f"$tree = @({pid}); $n = 0;"
        "while ($tree.Count -ne $n) { $n = $tree.Count;"
        " $tree = @($tree + ($all | Where-Object { $tree -contains $_.ParentProcessId } | ForEach-Object { $_.ProcessId }))"
        " | Select-Object -Unique };"
        "($all | Where-Object { $tree -contains $_.ProcessId } | Measure-Object -Property KernelModeTime,UserModeTime -Sum"
        " | Measure-Object -Property Sum -Sum).Sum / 1e7"
    )
    out = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True).stdout
    try:
        return float(out.strip().replace(",", "."))
    except ValueError:
        return float("nan")


def cpu_seconds(pid, since):
    return cpu_seconds_windows(pid) if sys.platform == "win32" else cpu_seconds_unix(pid, since)


CHROMES = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "google-chrome", "google-chrome-stable",
           "chromium", "chromium-browser", r"C:\Program Files\Google\Chrome\Application\chrome.exe"]


def chrome():
    import shutil
    for c in [os.environ.get("WP_CHROME", "")] + CHROMES:
        if c and (os.path.exists(c) or shutil.which(c)):
            return c
    sys.exit("spike_bench: no Chrome found (set WP_CHROME)")


def web_command(spike, seconds, port=5175):
    """Starts `vite preview` of [spike]; returns (server, Chrome command line)."""
    import tempfile
    npx = "npx.cmd" if sys.platform == "win32" else "npx"
    server = subprocess.Popen([npx, "vite", "preview", "--port", str(port), "--strictPort"], cwd=spike,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(3)
    profile = tempfile.mkdtemp(prefix="wp-spike-chrome")
    return server, [chrome(), "--headless=new", "--autoplay-policy=no-user-gesture-required",
                    "--enable-logging=stderr", "--v=0", "--no-first-run", f"--user-data-dir={profile}",
                    f"http://localhost:{port}/?bench={seconds}"]


def main():
    if len(sys.argv) < 3 or sys.argv[1] not in ("tauri", "flutter", "web"):
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    kind, path = sys.argv[1], sys.argv[2]
    seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 600
    env = dict(os.environ, WP_BENCH_SECONDS=str(seconds))
    if kind == "flutter":
        env["WP_SMOKE"] = "bench"
    server = None
    command = program(kind, path)
    if kind == "web":
        server, command = web_command(path, seconds)
    launch = time.time() * 1000
    proc = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            text=True, encoding="utf-8", errors="replace")
    ready = None
    result = None
    samples = []  # (wall seconds, cpu seconds) after «ready»
    tail = []  # last lines of the output, shown when there is no result
    stop = threading.Event()

    def sample():
        while not stop.wait(2.0):
            # web: «ready» only arrives with the result; the first sample (2 s after the start) is the base
            if ready is not None or kind == "web":
                c = cpu_seconds(proc.pid, launch / 1000)
                if c == c and c > 0:
                    samples.append((time.time(), c))

    sampler = threading.Thread(target=sample, daemon=True)
    sampler.start()
    deadline = time.time() + seconds + 300
    for line in proc.stdout:
        line = line.rstrip()
        tail = (tail + [line])[-30:]
        if kind == "web" and "BENCH result " in line:
            # Chrome logs console.log as «[…:CONSOLE(n)] "BENCH result {...}", source: … (n)»
            body = line[line.index("BENCH result ") + len("BENCH result "):]
            result = json.loads(body[: body.rindex("}") + 1])
            ready = launch + result["readyMs"]
            samples.append((time.time(), cpu_seconds(proc.pid, launch / 1000)))
            proc.terminate()
            continue
        if line.startswith("BENCH ready "):
            ready = json.loads(line[len("BENCH ready "):])["epochMs"]
            samples.append((time.time(), cpu_seconds(proc.pid, launch / 1000)))
        elif line.startswith("BENCH result "):
            result = json.loads(line[len("BENCH result "):])
        elif kind != "web" and ("FAILED" in line or "error" in line.lower()):
            print(line, file=sys.stderr)
        if time.time() > deadline:
            proc.kill()
            break
    proc.wait()
    stop.set()
    if server is not None:
        server.terminate()
    if ready is None or result is None:
        print(f"spike_bench: no result from {kind} (exit {proc.returncode}), last output:", file=sys.stderr)
        for line in tail:
            print(f"  {line}", file=sys.stderr)
        sys.exit(1)
    cpu = None
    if len(samples) >= 2:
        # Sum of the increments: a helper process that ends lowers the total, which is no negative load.
        used = sum(max(0.0, b[1] - a[1]) for a, b in zip(samples, samples[1:]))
        wall = samples[-1][0] - samples[0][0]
        cpu = round(100 * used / wall, 1) if wall > 0 else None
    out = {
        "app": kind,
        "os": f"{platform.system()} {platform.machine()}",
        "startMs": round(ready - launch),  # web: the page's own, from navigation start
        "playToSoundMs": result["playToSoundMs"],
        "seconds": round(result["seconds"]),
        "stalls": result["stalls"],
        "longestGapMs": result["longestGapMs"],
        "lagMs": result["lagMs"],
        "cpuPercent": cpu,
    }
    print(json.dumps(out))


if __name__ == "__main__":
    main()
