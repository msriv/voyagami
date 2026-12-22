#!/usr/bin/env python3
"""Packs the world's borders for services/api/internal/countries.

Source: Natural Earth 1:10m admin 0 countries, public domain. Run it again only for a newer release:

    curl -o borders.geojson https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson
    python3 infra/scripts/build-country-borders.py borders.geojson services/api/internal/countries/borders.bin.gz

What it writes, gzipped, for each country: its two letters, how many rings, and for each ring how
many points and the points, as steps of 0.001 degrees from the one before (longitude, latitude).
"""

import gzip
import json
import sys

# Natural Earth gives these no code; ISO 3166-1 counts them with these countries. Areas nobody lives
# in that have no code either are left out.
WITHOUT_CODE = {"CYN": "CY", "CNM": "CY", "SOL": "SO"}


def varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    out.append(n)
    return bytes(out)


def signed(n):
    return varint(n << 1 if n >= 0 else (-n << 1) - 1)


def pack(features):
    rings = {}
    for f in features:
        p, g = f["properties"], f["geometry"]
        code = WITHOUT_CODE.get(p["ADM0_A3"], p["ISO_A2_EH"])
        if len(code) != 2 or not code.isalpha():
            continue
        polygons = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        rings.setdefault(code, []).extend(r for polygon in polygons for r in polygon)
    out = bytearray()
    for code in sorted(rings):
        packed = []
        for ring in rings[code]:
            points = [(round(x * 1000), round(y * 1000)) for x, y in ring]
            points = [q for i, q in enumerate(points) if i == 0 or q != points[i - 1]]
            if len(points) < 4:
                continue  # smaller than the grid
            body, before = bytearray(varint(len(points))), (0, 0)
            for x, y in points:
                body += signed(x - before[0]) + signed(y - before[1])
                before = (x, y)
            packed.append(body)
        out += code.encode() + varint(len(packed)) + b"".join(packed)
    return bytes(out)


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf-8") as src:
        data = pack(json.load(src)["features"])
    with open(sys.argv[2], "wb") as dst:
        dst.write(gzip.compress(data, 9, mtime=0))
