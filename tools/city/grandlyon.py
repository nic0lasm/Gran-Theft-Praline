"""Métropole de Lyon open data (data.grandlyon.com) through its public WFS.

Every layer below is published under the Licence Ouverte (checked on the
portal, 2026-11-09). Layers whose own source is OpenStreetMap (benches,
ornamental fountains) inherit ODbL: like every derived table, they stay out of Git.
"""

import json
import os

import citylib as cl

WFS = "https://download.data.grandlyon.com/wfs/grandlyon"
PAGE = 5000
LAYERS = {
    # name in raw/          : (WFS type name, what we use it for)
    "trees": ("metropole-de-lyon:abr_arbres_alignement.abrarbre", "street trees: species, height, crown"),
    "ridges": ("metropole-de-lyon:fpc_fond_plan_communaut.fpclignefaitage", "3D roof ridge lines (2012)"),
    "kerbs": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcbordchaussee", "kerb lines"),
    "islands": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcilot", "traffic islands"),
    "spot_heights": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcpointcotesol", "surveyed ground heights"),
    "bins": ("metropole-de-lyon:gin_nettoiement.gincorbeille", "litter bins with model"),
    "bike_racks": ("metropole-de-lyon:pvo_patrimoine_voirie.pvostationnementvelo", "bike racks with model"),
    "shelters": ("metropole-de-lyon:pvo_patrimoine_voirie.pvomobilierurbain", "bus shelters and ad panels"),
    "benches": ("metropole-de-lyon:adr_voie_lieu.adrbanc_latest", "benches (OSM-sourced, ODbL)"),
    "fountains": ("metropole-de-lyon:adr_voie_lieu.adrfontaineornem_latest", "ornamental fountains (OSM-sourced)"),
    "bridges": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcpont", "bridge decks"),
    # Web version (web_export.py): the whole street space and everything on it.
    "carriageways": ("metropole-de-lyon:pvo_patrimoine_voirie.pvochausseetrottoir", "road sections: widths, lanes, sidewalks, bus lanes, speed"),
    "traffic_islands": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcilotdirection", "directional traffic islands"),
    "roofs_2018": ("metropole-de-lyon:fpc_fond_plan_communaut.fpctoit_2018", "3D roof volumes 2018 with facade and total heights"),
    "parcels_land": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcterrain", "land plots of the urban fabric"),
    "water_bodies": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcplandeau", "Rhône and Saône water surfaces"),
    "water_details": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcplandeaudetail", "ponds and basins"),
    "railways": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcvoieferree", "railway tracks"),
    "parks": ("metropole-de-lyon:com_donnees_communales.comparcjardin_1_0_0", "parks, gardens and squares"),
    "glass_silos": ("metropole-de-lyon:gic_collecte.siloverre", "glass recycling silos"),
    "sorting_silos": ("metropole-de-lyon:gic_collecte.collecteselective", "sorting silos"),
    "waste_silos": ("metropole-de-lyon:gic_collecte.orduresmenageres", "household waste silos"),
    "compost_bins": ("metropole-de-lyon:gic_collecte.bornecompost", "food waste bins"),
    "textile_bins": ("metropole-de-lyon:eco_ecologie.refashion", "textile containers"),
    "velov": ("metropole-de-lyon:pvo_patrimoine_voirie.pvostationvelov", "Vélo'v stations with docks"),
    "moto_parking": ("metropole-de-lyon:pvo_patrimoine_voirie.pvoparc2rm", "motorbike parking"),
    "toilets": ("metropole-de-lyon:adr_voie_lieu.adrtoilettepublique_latest", "public toilets"),
    "drinking_water": ("metropole-de-lyon:eau.bornefontaine", "drinking fountains"),
    "notice_boards": ("metropole-de-lyon:com_donnees_communales.companneauaffichage_1_0_0", "free notice boards"),
    "taxi_ranks": ("metropole-de-lyon:pvo_patrimoine_voirie.pvostationtaxi", "taxi ranks"),
    "car_sharing": ("metropole-de-lyon:pvo_patrimoine_voirie.pvostationautopartage", "car sharing stations"),
    "ev_chargers": ("metropole-de-lyon:nrj_energie.irve", "EV charging points"),
    "disabled_parking": ("metropole-de-lyon:com_donnees_communales.comstationnementpmr_1_0_0", "disabled parking spaces"),
    "car_parks": ("metropole-de-lyon:pvo_patrimoine_voirie.pvoparking", "car parks and their entrances"),
    "cycle_lanes": ("metropole-de-lyon:pvo_patrimoine_voirie.pvoamenagementcyclable", "cycle lanes and tracks"),
    "bus_lanes": ("metropole-de-lyon:pvo_patrimoine_voirie.couloirdebus", "bus lanes"),
    "street_axes": ("metropole-de-lyon:adr_voie_lieu.adraxevoie", "street centre lines with names"),
    "junctions": ("metropole-de-lyon:adr_voie_lieu.adrcarrefour", "junction nodes"),
    "house_numbers": ("metropole-de-lyon:adr_voie_lieu.adrnumerovoie", "house numbers on facades"),
    "defibrillators": ("metropole-de-lyon:defibrillateurs-dae-sur-le-territoire-de-la-metropole-de-lyon", "defibrillators"),
    "markets": ("metropole-de-lyon:gin_nettoiement.ginmarche", "open-air markets"),
    "walls": ("metropole-de-lyon:pub_pcrs.murpcrs", "walls (PCRS)"),
    "steps": ("metropole-de-lyon:pub_pcrs.marcheescalierpcrs", "steps (PCRS)"),
    "quay_edges": ("metropole-de-lyon:pub_pcrs.quaifluviomaritimepcrs", "river quay edges (PCRS)"),
    "surface_points": ("metropole-de-lyon:pub_pcrs.affleurantpointpcrs", "manholes, valves and other flush covers (PCRS)"),
    "dressing_points": ("metropole-de-lyon:pub_pcrs.habillagepointpcrs", "poles, posts and other point features (PCRS)"),
    "rails": ("metropole-de-lyon:pub_pcrs.railpcrs", "tram rails (PCRS)"),
    "bridge_piers": ("metropole-de-lyon:pub_pcrs.pilepontpcrs", "bridge piers (PCRS)"),
    "metro_entrances": ("sytral:tcl_sytral.tclstation", "metro station entrances (SYTRAL)"),
    "stops": ("sytral:tcl_sytral.tclarret", "bus and tram stops (SYTRAL)"),
    "tram_lines": ("sytral:tcl_sytral.tcllignetram_2_0_0", "tram lines (SYTRAL)"),
    "metro_lines": ("sytral:tcl_sytral.tcllignemf_2_0_0", "metro and funicular lines (SYTRAL)"),
    "bus_lines": ("sytral:tcl_sytral.tcllignebus_2_0_0", "bus lines (SYTRAL)"),
    # More surveys, for cross-checking and the remaining objects.
    "pcrs_trees": ("metropole-de-lyon:pub_pcrs.arbrepcrs", "every surveyed tree trunk (PCRS), parks and courtyards too"),
    "pcrs_facades": ("metropole-de-lyon:pub_pcrs.facadepcrs", "facade lines at street level (PCRS)"),
    "pcrs_overhangs": ("metropole-de-lyon:pub_pcrs.proeminencebatipcrs", "balconies, porches, overhangs (PCRS)"),
    "street_furniture": ("metropole-de-lyon:pvo_patrimoine_voirie.pvomobilierurbain", "street furniture register (road heritage)"),
    "signage": ("metropole-de-lyon:mobilier-signaletique", "signage furniture"),
    "roofs_latest": ("metropole-de-lyon:fpc_fond_plan_communaut.fpctoit", "latest roof facets"),
    "roof_structures": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcsurtoit", "structures on the roofs"),
    "constructions": ("metropole-de-lyon:fpc_fond_plan_communaut.fpcbaticonstruction", "building constructions"),
    "delivery_bays": ("ville-de-lyon:vdl_deplacements.desserte_livraison", "delivery bays"),
    "moto_bays": ("ville-de-lyon:vdl_deplacements.emplacement_moto", "motorbike bays"),
    "pmr_bays": ("ville-de-lyon:vdl_deplacements.emplacement_pmr", "disabled parking bays (Ville de Lyon)"),
    "canopy": ("metropole-de-lyon:evg_esp_veg.evgparcindiccanope_latest", "tree canopy of the parks"),
}


def fetch_layer(type_name, env):
    xmin, ymin, xmax, ymax = env
    feats, start = [], 0
    while True:
        url = WFS + "?" + cl.qs({
            "SERVICE": "WFS", "VERSION": "2.0.0", "REQUEST": "GetFeature", "TYPENAMES": type_name,
            "OUTPUTFORMAT": "application/json", "SRSNAME": "EPSG:2154", "COUNT": PAGE, "STARTINDEX": start,
            "SORTBY": "gid", "BBOX": f"{xmin},{ymin},{xmax},{ymax},urn:ogc:def:crs:EPSG::2154"})
        page = cl.http_json(url)
        feats += page.get("features", [])
        if len(page.get("features", [])) < PAGE:
            return {"type": "FeatureCollection", "features": feats}
        start += PAGE


def fetch(out_dir, env, skip_existing=False):
    for name, (type_name, _) in LAYERS.items():
        path = os.path.join(out_dir, f"grandlyon_{name}.geojson")
        if skip_existing and os.path.exists(path):
            continue
        try:
            fc = fetch_layer(type_name, env)
        except Exception as e:  # noqa: BLE001 - one missing layer must not stop the others
            print(f"grandlyon {name}: skipped ({e})")
            continue
        with open(path, "w", encoding="utf-8") as f:
            json.dump(fc, f, ensure_ascii=False)
        print(f"grandlyon {name}: {len(fc['features'])} features")


def load(raw_dir, name):
    path = os.path.join(raw_dir, f"grandlyon_{name}.geojson")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]
