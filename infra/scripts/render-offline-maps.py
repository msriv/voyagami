#!/usr/bin/env python3
"""Draw the offline map of each city and pack it into one file (VOY-64).

Used by the "Offline maps (dev)" workflow. Reads lines of "id lat lng radius"
(metres) and writes OUT/<id>.pack. Needs docker and nothing else. The data is
OpenStreetMap through a Protomaps daily build, so the app must credit
"© OpenStreetMap contributors" wherever it shows a pack.

A pack is a 4-byte big-endian length, that many bytes of JSON
{"minZoom", "maxZoom", "bounds": [west, south, east, north],
"tiles": [[z, x, y, bytes], ...]}, then the PNGs in the same order. One file, so a phone makes one download.
"""
import json
import math
import pathlib
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

PMTILES = "protomaps/go-pmtiles:v1.31.2"
TILESERVER = "maptiler/tileserver-gl:v5.6.0"
MIN_ZOOM = 10
MARGIN = 1000  # metres of map around the city
HERE = pathlib.Path(__file__).resolve().parent.parent / "offline-maps"


def bounds(lat, lng, radius):
    """West, south, east, north."""
    dlat = (radius + MARGIN) / 111_320
    dlng = dlat / math.cos(math.radians(lat))
    return lng - dlng, lat - dlat, lng + dlng, lat + dlat


def max_zoom(radius):
    """A wide area stops one step earlier, so no pack grows past about 30 MB."""
    return 16 if radius <= 8000 else 15


def tile(lat, lng, z):
    n = 2**z
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return int((lng + 180) / 360 * n), int(y)


def tiles(box, top):
    west, south, east, north = box
    for z in range(MIN_ZOOM, top + 1):
        (x0, y0), (x1, y1) = tile(north, west, z), tile(south, east, z)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                yield z, x, y


def pack(top, box, named):
    """named is [((z, x, y), png), ...]."""
    head = {"minZoom": MIN_ZOOM, "maxZoom": top, "bounds": box, "tiles": [[*zxy, len(png)] for zxy, png in named]}
    raw = json.dumps(head, separators=(",", ":")).encode()
    return len(raw).to_bytes(4, "big") + raw + b"".join(png for _, png in named)


def newest_build():
    for back in range(7):
        url = f"https://build.protomaps.com/{date.today() - timedelta(days=back):%Y%m%d}.pmtiles"
        ask = urllib.request.Request(url, headers={"User-Agent": "voyagami-offline-maps", "Range": "bytes=0-6"})
        try:
            with urllib.request.urlopen(ask, timeout=30) as r:
                if r.read(7) == b"PMTiles":
                    return url
        except urllib.error.URLError as e:
            print(url, e, file=sys.stderr)
    sys.exit("no Protomaps build in the last week")


def get(url, tries=3):
    for left in reversed(range(tries)):
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                return r.read()
        except OSError:
            if not left:
                raise
            time.sleep(2)


def draw(build, lat, lng, radius):
    box, top = bounds(lat, lng, radius), max_zoom(radius)
    with tempfile.TemporaryDirectory() as tmp:
        work = pathlib.Path(tmp)
        work.chmod(0o777)  # the images do not run as this user
        for f in HERE.glob("*.json"):
            shutil.copy(f, work)
        mount = ["-v", f"{work}:/data"]
        subprocess.run(
            ["docker", "run", "--rm", *mount, PMTILES, "extract", build, "/data/map.pmtiles",
             "--maxzoom=15", "--bbox=" + ",".join(f"{v:.5f}" for v in box)],
            check=True,
        )
        server = subprocess.run(
            ["docker", "run", "-d", "--rm", *mount, "-p", "127.0.0.1:8080:8080", TILESERVER],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
        try:
            get("http://127.0.0.1:8080/health", tries=30)
            want = list(tiles(box, top))
            with ThreadPoolExecutor(8) as pool:
                pngs = list(pool.map(lambda t: get("http://127.0.0.1:8080/styles/voyagami/%d/%d/%d@2x.png" % t), want))
        except OSError:
            subprocess.run(["docker", "logs", "--tail", "50", server], check=False)
            raise
        finally:
            subprocess.run(["docker", "stop", server], check=False, capture_output=True)
    return pack(top, box, list(zip(want, pngs)))


def main():
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    build = newest_build()
    for row in sys.stdin.read().splitlines():
        if not row.strip():
            continue
        city, lat, lng, radius = row.split()
        data = draw(build, float(lat), float(lng), float(radius))
        (out / f"{city}.pack").write_bytes(data)
        print(f"{city}: {len(data) / 1e6:.1f} MB", flush=True)


if __name__ == "__main__":
    main()
