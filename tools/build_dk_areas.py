"""Builds worker/public/geo/dk-areas.json: simplified Danish postcode and municipality areas for the map.

    pip install "shapely>=2.1"
    curl -o postnumre.geojson https://raw.githubusercontent.com/ok-dk/dagi/master/geojson/postnumre.geojson
    curl -o kommuner.geojson https://raw.githubusercontent.com/ok-dk/dagi/master/geojson/kommuner.geojson
    python tools/build_dk_areas.py postnumre.geojson kommuner.geojson

Source: DAGI (Danmarks Administrative Geografiske Inddeling), Styrelsen for Dataforsyning og
Infrastruktur, 1:500.000, via Open Knowledge Danmark (github.com/ok-dk/dagi). Free data;
the map credits it.

The postcode areas are simplified together as one coverage (shapely.coverage_simplify), so two
neighbours keep exactly the same border points. The dashboard relies on that: it merges the
areas you choose by dropping the borders they share, and draws a border only where an area meets
one you did not choose (public/app.js, areaOutline).
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

import shapely
from shapely.geometry import MultiPolygon, Polygon, mapping, shape

OUT = Path(__file__).resolve().parent.parent / "worker" / "public" / "geo" / "dk-areas.json"
# Finer in the capital area (postcodes 1000-2999), where areas are small and most listings are.
CAPITAL_TOLERANCE = 0.0004    # degrees, about 30 m
POSTCODE_TOLERANCE = 0.0015   # about 100 m
MUNICIPALITY_TOLERANCE = 0.003
DIGITS = 4                    # about 10 m


def rounded(geom) -> list:
    """GeoJSON-style coordinates for a (Multi)Polygon, rounded, as a list of polygons."""
    polys = geom.geoms if isinstance(geom, MultiPolygon) else [geom]
    out = []
    for p in polys:
        if p.is_empty:
            continue
        rings = [p.exterior, *p.interiors]
        out.append([[[round(x, DIGITS), round(y, DIGITS)] for x, y in ring.coords] for ring in rings])
    return out


def by_key(path: str, key, name) -> dict:
    groups: dict[str, list] = defaultdict(list)
    names: dict[str, str] = {}
    for f in json.loads(Path(path).read_text(encoding="utf-8"))["features"]:
        k = key(f["properties"])
        groups[k].append(shapely.force_2d(shape(f["geometry"])).buffer(0))
        names[k] = name(f["properties"])
    return {k: (names[k], shapely.union_all(v)) for k, v in groups.items()}


def simplified(items: dict, tolerance: float, fine: float | None = None, is_fine=lambda k: False) -> dict:
    """Simplifies the areas as one coverage. With `fine`, the areas where is_fine(key) get that
    tolerance instead: an area's own borders and borders between two areas of the same kind
    still line up; only a border between a fine and a coarse area may differ a little."""
    keys = list(items)
    geoms = [items[k][1] for k in keys]
    if fine is None:
        simple = list(shapely.coverage_simplify(geoms, tolerance, simplify_boundary=True))
    else:
        fine_i = [i for i, k in enumerate(keys) if is_fine(k)]
        rest_i = [i for i, k in enumerate(keys) if not is_fine(k)]
        simple = [None] * len(keys)
        for idx, tol in ((fine_i, fine), (rest_i, tolerance)):
            for i, g in zip(idx, shapely.coverage_simplify([geoms[i] for i in idx], tol, simplify_boundary=True)):
                simple[i] = g
    return {k: (items[k][0], g) for k, g in zip(keys, simple) if g is not None and not g.is_empty}


def main(postcodes_path: str, municipalities_path: str) -> None:
    postcodes = simplified(by_key(postcodes_path, lambda p: p["POSTNR_TXT"], lambda p: p["POSTBYNAVN"]), POSTCODE_TOLERANCE,
                           CAPITAL_TOLERANCE, lambda k: k[:1] in "12")
    municipalities = simplified(by_key(municipalities_path, lambda p: p["KOMKODE"], lambda p: p["KOMNAVN"]), MUNICIPALITY_TOLERANCE)
    data = {
        "source": "DAGI, Styrelsen for Dataforsyning og Infrastruktur (1:500.000), via Open Knowledge Danmark",
        # [code or range, name, polygons]; polygons are GeoJSON order: [lon, lat]
        "postcodes": [[k, name, rounded(g)] for k, (name, g) in sorted(postcodes.items())],
        "municipalities": [[name, rounded(g)] for _k, (name, g) in sorted(municipalities.items())],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB): {len(postcodes)} postcode areas, {len(municipalities)} municipalities")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
