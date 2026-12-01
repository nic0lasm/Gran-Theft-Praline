#!/usr/bin/env python3
"""Cross-check the sources of a zone exported by web_export.py.

For each kind of object present in two or more sources (Métropole de Lyon,
SYTRAL, IGN BD TOPO, OpenStreetMap), list what one source has and the
other lacks, so the gaps can be filled or checked on site:

  trees          Métropole register + PCRS trunks against OSM trees
  buildings      latest roof survey against the 2018 one (built, demolished)
  establishments IGN BD TOPO establishments open to the public against OSM
  furniture      Métropole furniture against OSM, by category
  street names   Métropole street axes against OSM street names

Writes <zone>/ecarts.json (ODbL: it holds OSM positions) and prints a summary.

  python3 tools/city/cross_check.py --zone-dir assets/geo/lyon-reel/presqu-ile
"""

import argparse
import json
import math
import os
import sys
import unicodedata

import numpy as np
from scipy.spatial import cKDTree
from shapely.ops import unary_union

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import web_export as W  # noqa: E402


def norm(s):
    s = (s or "").replace("œ", "oe").replace("Œ", "Oe").replace("æ", "ae")
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return " ".join("".join(c if c.isalnum() else " " for c in s).split())


STOP = {"de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "et"}
ABBR = {"dr": "docteur", "st": "saint", "ste": "sainte", "pl": "place", "av": "avenue", "bd": "boulevard", "pr": "professeur"}


def street_key(s):
    """Street name without articles, hyphens or abbreviations."""
    return " ".join(ABBR.get(w, w) for w in norm(s).split() if w not in STOP)


def unmatched(a, b, radius):
    """Items of a (list of (x, z, ...)) with nothing of b within radius."""
    if not len(b):
        return list(a)
    t = cKDTree(np.array([[p[0], p[1]] for p in b]))
    return [p for p in a if t.query([p[0], p[1]])[0] > radius]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--name", default="lyon")
    ap.add_argument("--zone-dir", default=os.path.join(W.REPO, "assets", "geo", "lyon-reel", "presqu-ile"))
    a = ap.parse_args()
    raw = W.Raw(a.name)
    idx = json.load(open(os.path.join(a.zone_dir, "index.json")))
    z = idx["zone"]
    out = W.Out(a.zone_dir, (z["x0"], z["z0"], z["x1"], z["z1"]))
    osm = json.load(open(os.path.join(a.zone_dir, "osm.json")))
    objs = osm["objets"]
    report = {"licence": "ODbL 1.0", "credit": "© OpenStreetMap contributors; Métropole de Lyon, SYTRAL, IGN (Licence Ouverte)"}
    summary = {}

    # Trees: OSM trees already left out when within 3 m of the register; those
    # left in osm.json are compared with the PCRS trunks too.
    trees = json.load(open(os.path.join(a.zone_dir, "arbres.json")))
    reg = [(t["x"], t["z"]) for t in trees]
    osm_t = [(t["x"], t["z"], t["osm"]) for t in objs.get("arbres", [])]
    only_osm = unmatched(osm_t, reg, 3.0)
    report["arbres_seulement_osm"] = [{"x": p[0], "z": p[1], "osm": p[2]} for p in only_osm]
    summary["arbres"] = {"metropole_registre_et_pcrs": len(reg), "osm_seulement": len(only_osm)}

    # Buildings: latest roof survey against 2018.
    zone_poly = W.Polygon([(z["x0"], z["z0"]), (z["x1"], z["z0"]), (z["x1"], z["z1"]), (z["x0"], z["z1"])])

    def union_of(layer):
        return unary_union([W.game_shape(f).buffer(0) for f in raw.gl(layer)]).intersection(zone_poly)
    new, old = union_of("roofs_latest"), union_of("roofs_2018")
    numbers = [(*W.point_xy(f), f["properties"]) for f in raw.gl("house_numbers")]
    nt = cKDTree(np.array([[n[0], n[1]] for n in numbers]))

    def address(x, zz):
        d, i = nt.query([x, zz])
        pr = numbers[i][2]
        return "%s %s" % (pr.get("numero"), pr.get("voie")) if d < 40 else None

    def pieces(g):
        res = []
        for p in W.polys_of(g):
            if p.area > 30 and p.minimum_rotated_rectangle.length > 0 and p.buffer(-1.5).area > 5:
                c = p.representative_point()
                res.append({"x": W.r2(c.x), "z": W.r2(c.y), "surface_m2": round(p.area), "adresse": address(c.x, c.y)})
        return sorted(res, key=lambda r: -r["surface_m2"])
    built, gone = pieces(new.difference(old.buffer(1))), pieces(old.difference(new.buffer(1)))
    report["batiments_nouveaux"] = built
    report["batiments_disparus"] = gone
    summary["batiments"] = {"construits_depuis_2018": len(built), "disparus_depuis_2018": len(gone)}

    # Establishments open to the public (BD TOPO, geocoded) against OSM names.
    shops = osm["commerces"]
    by_name = {}
    for s in shops:
        for k in (s.get("nom"), s.get("enseigne")):
            if k:
                by_name.setdefault(norm(k), []).append(s)
    erp_missing = []
    n_erp = 0
    for f in raw.ign("erp"):
        p = f["properties"]
        if p.get("etat_de_l_objet") != "En service":
            continue
        x, zz = W.point_xy(f)
        if not out.inside(x, zz):
            continue
        n_erp += 1
        lab = norm(p.get("libelle"))
        words = [w for w in lab.split() if len(w) > 3 and w not in ("magasin", "restaurant", "hotel", "lyon", "societe", "boutique")]
        near = [s for s in shops if math.hypot(s["x"] - x, s["z"] - zz) < 60]
        if any(lab == norm(s.get("nom")) or (words and all(w in norm(s.get("nom")) for w in words[:2])) for s in near):
            continue
        erp_missing.append({"x": W.r2(x), "z": W.r2(zz), "libelle": p.get("libelle"), "activite": p.get("activite_principale"),
                            "adresse": " ".join(v for v in (p.get("adresse_numero"), p.get("adresse_nom_1")) if v),
                            "precision_m": p.get("precision_planimetrique")})
    report["etablissements_ign_absents_osm"] = erp_missing
    summary["etablissements"] = {"ign_erp": n_erp, "absents_osm": len(erp_missing), "osm_commerces": len(shops)}

    # Furniture: Métropole category against the OSM kind.
    mob = json.load(open(os.path.join(a.zone_dir, "mobilier.json")))
    pairs = {"corbeilles": ("corbeilles", 5), "arceaux_velo": ("arceaux_velo", 8), "velov": ("velos_libre_service", 20),
             "acces_metro": ("acces_metro", 15), "toilettes": ("toilettes", 15), "fontaines_eau_potable": ("fontaines_eau_potable", 10),
             "stations_taxi": ("stations_taxi", 30), "bornes_recharge": ("bornes_recharge", 15), "defibrillateurs": ("defibrillateurs", 15),
             "abris_et_mupi": ("mupi", 10)}
    fur = {}
    for gl_cat, (osm_kind, radius) in pairs.items():
        g = [(m["x"], m["z"]) for m in mob.get(gl_cat, [])]
        o = [(m["x"], m["z"], m["osm"]) for m in objs.get(osm_kind, [])]
        only_o = unmatched(o, g, radius)
        only_g = unmatched(g, o, radius)
        fur[gl_cat] = {"metropole": len(g), "osm": len(o), "seulement_metropole": len(only_g), "seulement_osm": len(only_o),
                       "positions_seulement_osm": [{"x": p[0], "z": p[1], "osm": p[2]} for p in only_o]}
    report["mobilier"] = fur
    summary["mobilier"] = {k: {kk: v[kk] for kk in ("metropole", "osm", "seulement_metropole", "seulement_osm")} for k, v in fur.items()}

    # Street names: Métropole axes against OSM ways.
    nodes, ways, game_xy = W.parse_osm(raw.dir)
    osm_names = set()
    for wid, (refs, t) in ways.items():
        if "highway" in t and t.get("name"):
            pts = [game_xy(r) for r in refs if r in nodes]
            if any(out.inside(x, zz) for x, zz in pts):
                osm_names.add(street_key(t["name"]))
    gl_names = set()
    for f in raw.gl("street_axes"):
        g = W.game_shape(f)
        if g.intersects(zone_poly) and f["properties"].get("nom"):
            gl_names.add(f["properties"]["nom"])
    missing = sorted(n for n in gl_names if street_key(n) not in osm_names)
    report["rues_metropole_sans_nom_osm"] = missing
    summary["rues"] = {"metropole": len(gl_names), "osm": len(osm_names), "noms_metropole_absents_osm": len(missing)}

    report["resume"] = summary
    path = os.path.join(a.zone_dir, "ecarts.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(W.drop_rejected(report), fh, ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
