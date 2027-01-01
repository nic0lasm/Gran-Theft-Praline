"""Night of the quays (GTPOpenNight.h): what DefaultGame.ini gives on the ground, on the hero and in the air."""

import math
import os
import re
import statistics
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import environment_model as em  # noqa: E402

CFG = em.load_config()
STREET_LUX = 15.0    # the least a street already set has on its ground at night (median)
ASPHALT = 0.2 / math.pi


def lines():
    text = open(em.INI, encoding="utf-8").read()
    number = r"(-?[\d.]+)"
    point = r"\(X=" + number + ",Y=" + number + ",Z=" + number + r"\)"
    found = re.findall(r"^\+OpenLightLines=\(From=" + point + ",To=" + point + r"\)$", text, re.M)
    assert len(found) == text.count("\n+OpenLightLines=")
    return [([float(v) for v in f[:3]], [float(v) for v in f[3:]]) for f in found]


def along(a, b):
    """Twin of GTPOpenNight::Along (held by open_night_test.cpp)."""
    length = math.dist(a[:2], b[:2])
    count = max(1, round(length / CFG["OpenLightEvery"]))
    for i in range(count):
        t = (i + 0.5) / count
        side = CFG["OpenLightAside"] * (1 if i % 2 else -1)
        yield (a[0] + (b[0] - a[0]) * t - (b[1] - a[1]) / length * side,
               a[1] + (b[1] - a[1]) * t + (b[0] - a[0]) / length * side,
               a[2] + (b[2] - a[2]) * t + CFG["OpenLightHeight"])


def lux(lights, point, normal):
    """Light of Unreal's point lights (inverse square, smooth end at the radius) on a surface; centimetres."""
    total = 0.0
    for light in lights:
        v = [a - b for a, b in zip(light, point)]
        d = math.hypot(*v)
        if d < CFG["OpenLightRadius"]:
            facing = max(0.0, sum(a * b for a, b in zip(v, normal)) / d)
            window = max(0.0, 1 - (d / CFG["OpenLightRadius"]) ** 4) ** 2
            total += CFG["OpenLightLumens"] / (4 * math.pi) / (d / 100) ** 2 * facing * window
    return total


def test_the_ground_of_every_quay_is_lit_but_less_than_a_street():
    for a, b in lines():
        lights = list(along(a, b))
        ground = []
        for i in range(41):
            t = i / 40
            for aside in range(-1500, 1501, 300):
                p = [a[0] + (b[0] - a[0]) * t + aside, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
                ground.append(lux(lights, p, (0, 0, 1)))
        assert 3.0 < statistics.median(ground) < STREET_LUX / 2, a
        assert max(ground) < 22.0, a


def test_the_hero_is_read_from_behind_where_the_quay_was_black():
    lights = [s for a, b in lines() for s in along(a, b)]
    yaw = math.radians(64)
    assert lux(lights, (36657, -24197, 210), (-math.cos(yaw), -math.sin(yaw), 0)) > 2.0


def glow(weather):
    """(nits of the glow, density) of one weather at night, without the morning mist."""
    density = weather["FogDensity"]
    share = min(1.0, (CFG["CityGlowDensity"] / density) ** 0.6)
    c = CFG["CityGlow"]
    return (0.2126 * c["R"] + 0.7152 * c["G"] + 0.0722 * c["B"]) * share, density


def through(density, metres):
    """What a fog of this density puts before something at this distance (Unreal: powers of 2, density / 1000 a centimetre)."""
    return 1 - 2 ** (-density / 1000 * 100 * metres)


def test_the_glow_leaves_the_streets_as_they_are():
    lit = STREET_LUX * ASPHALT
    for w in CFG["WeatherPresets"]:
        nits, density = glow(w)
        # At 50 m, and the thickest air excepted, at 100 m: 6 % of the light of the ground there at most.
        assert nits * through(density, 50) < 0.06 * lit, w["Name"]
        if density <= 0.02:
            assert nits * through(density, 100) < 0.06 * lit, w["Name"]


def test_the_sky_of_a_clear_night_shows_behind_the_roofs_of_the_other_bank():
    clear = next(w for w in CFG["WeatherPresets"] if w["Name"] == "Clear")
    nits, density = glow(clear)
    # Air seen 5 degrees up: density over falloff (per centimetre, / 1000), over the sine.
    sky = nits * (1 - 2 ** (-density / (clear["FogHeightFalloff"] * math.log(2)) / math.sin(math.radians(5))))
    roofs = nits * through(density, 250)
    middle_grey = 0.125 * 2 ** (CFG["ExposureCurve"][0]["Y"] - CFG["ExposureHalfRange"])
    assert sky > 0.06 * middle_grey and sky > 1.5 * roofs
