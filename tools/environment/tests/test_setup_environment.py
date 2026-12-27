"""The editor script outside the editor: which assets each mode saves. A stand-in plays the editor's module."""

import json
import os
import runpy
import sys
from unittest import mock

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
SCRIPT = os.path.join(REPO, "tools", "environment", "unreal", "setup_environment.py")
WEATHER = "Environment/Weather/"
EVERYTHING = ("MPC_Environment", "T_RainStreaks", "T_PuddleNoise", "SM_RainLayer", "M_RainLayer", "M_RainDrops",
              "M_RainDropsLate", "SM_CloudDome", "M_CloudDome", "M_CloudShadowLF")
RAIN = ("M_RainDrops", "M_RainDropsLate")


class Asset(mock.MagicMock):
    path = ""


def run(tmp_path, monkeypatch, only, there):
    project = tmp_path / "GranTheftPraline"
    content = project / "Content"
    (content / "Environment" / "Weather").mkdir(parents=True)
    os.symlink(os.path.join(REPO, "tools"), str(tmp_path / "tools"))

    def on_disk(path):
        return content / (path.replace("/Game/", "", 1) + ".uasset")

    for name in there:
        on_disk("/Game/" + WEATHER + name).write_text("before")

    def asset(path):
        a = Asset()
        a.path = path
        a.get_editor_property.return_value = []
        return a

    saves = []

    def save(path):
        saves.append(path.rsplit("/", 1)[1])
        if path.startswith("/Game/"):
            on_disk(path).write_text("saved %d" % len(saves))

    editor = mock.MagicMock()
    eal = editor.EditorAssetLibrary
    eal.does_asset_exist.side_effect = lambda path: path.startswith("/Engine/") or on_disk(path).exists()
    eal.load_asset.side_effect = asset
    eal.save_loaded_asset.side_effect = lambda a: save(a.path)
    eal.save_asset.side_effect = lambda path, **_: save(path)
    editor.AssetToolsHelpers.get_asset_tools.return_value.create_asset.side_effect = (
        lambda name, folder, cls, factory: asset(folder + "/" + name))
    editor.Paths.convert_relative_path_to_full.side_effect = lambda path: path
    editor.Paths.project_dir.return_value = str(project)
    editor.Paths.project_content_dir.return_value = str(content)
    editor.Paths.project_saved_dir.return_value = str(project / "Saved")
    monkeypatch.setitem(sys.modules, "unreal", editor)
    monkeypatch.delitem(sys.modules, "gtp_weather", raising=False)
    monkeypatch.setattr(sys, "path", list(sys.path))
    monkeypatch.delenv("GTP_ENV_WET", raising=False)
    monkeypatch.setenv("GTP_ENV_ONLY", only)
    runpy.run_path(SCRIPT, run_name="__main__")
    monkeypatch.delitem(sys.modules, "gtp_weather", raising=False)
    return saves, json.loads((project / "Saved" / "Environment" / "setup_report.json").read_text())


@pytest.mark.parametrize("there", [[n for n in EVERYTHING if n not in RAIN], EVERYTHING])
def test_rain_only_saves_its_two_materials(tmp_path, monkeypatch, there):
    saves, report = run(tmp_path, monkeypatch, "rain", there)
    assert report["errors"] == []
    assert sorted(saves) == sorted(RAIN)
    assert report["saved_files"] == [WEATHER + n + ".uasset" for n in RAIN]
    assert report["removed_files"] == []


def test_rain_only_tells_what_is_missing(tmp_path, monkeypatch):
    _, report = run(tmp_path, monkeypatch, "rain", [n for n in EVERYTHING if n not in RAIN + ("M_CloudDome",)])
    assert report["errors"] == ["not saved on disk: Environment/Weather/M_CloudDome.uasset"]


def test_an_unknown_mode_saves_nothing(tmp_path, monkeypatch):
    saves, report = run(tmp_path, monkeypatch, "clouds", EVERYTHING)
    assert saves == [] and len(report["errors"]) == 1


def test_without_the_mode_the_clouds_are_made_as_before(tmp_path, monkeypatch):
    saves, report = run(tmp_path, monkeypatch, "", EVERYTHING)
    assert report["errors"] == [] and "saved_files" not in report
    assert "M_CloudShadowLF" in saves and "MPC_Environment" in saves
    assert not set(RAIN) & set(saves)
