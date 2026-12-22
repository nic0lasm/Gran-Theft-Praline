#pragma once

// What the controls screen lists: one row per action with the keys of each
// device. No Unreal types; the test checks every action name is in the string
// table. Only bindings that exist in code are listed (GTPVehicleInput.cpp,
// GTPCombatInput.cpp, tools/character/create_player_assets.py); the table is
// updated with them. Ten rows at most on foot: past that nobody reads them.

#include <cstddef>
#include <cstring>

namespace GTPUI
{
enum class EControlGroup
{
	OnFoot,
	Driving,
	Everywhere
};

struct FControlRow
{
	EControlGroup Group;
	const char* ActionKey; // string table key
	const char* Azerty;
	const char* Qwerty;
	const char* Gamepad;
};

inline constexpr FControlRow ControlRows[] = {
	{EControlGroup::OnFoot, "controls.move", "Z Q S D", "W A S D", "L"},
	{EControlGroup::OnFoot, "controls.run", "Maj / Shift", "Shift", "A"},
	{EControlGroup::OnFoot, "controls.jump", "Espace / Space", "Espace / Space", "X"},
	{EControlGroup::OnFoot, "controls.crouch", "C", "C", "B"},
	{EControlGroup::OnFoot, "controls.aim", "Clic droit / Right click", "Clic droit / Right click", "LT"},
	{EControlGroup::OnFoot, "controls.fire", "Clic gauche / Left click", "Clic gauche / Left click", "RT"},
	{EControlGroup::OnFoot, "controls.weapon", "1", "1", "D-pad \xE2\x86\x93"},
	{EControlGroup::OnFoot, "controls.next_weapon", "2 / Molette / Wheel", "2 / Molette / Wheel", "LB"},
	{EControlGroup::OnFoot, "controls.reload", "R", "R", "B"},
	{EControlGroup::OnFoot, "controls.interact", "E", "E", "D-pad \xE2\x86\x92"},
	{EControlGroup::Driving, "controls.throttle", "Z / \xE2\x86\x91", "W / \xE2\x86\x91", "RT"},
	{EControlGroup::Driving, "controls.brake", "S / \xE2\x86\x93", "S / \xE2\x86\x93", "LT"},
	{EControlGroup::Driving, "controls.steer", "Q D / \xE2\x86\x90 \xE2\x86\x92", "A D / \xE2\x86\x90 \xE2\x86\x92", "L"},
	{EControlGroup::Driving, "controls.handbrake", "Espace / Space", "Espace / Space", "RB"},
	{EControlGroup::Driving, "controls.look_behind", "C", "C", "R3"},
	{EControlGroup::Everywhere, "controls.enter_exit", "F", "F", "Y"},
	{EControlGroup::Everywhere, "controls.camera", "V", "V", "View"},
	{EControlGroup::Everywhere, "controls.recenter", "Clic molette / Middle click", "Clic molette / Middle click", "-"},
	{EControlGroup::Everywhere, "controls.map", "M", "M", "D-pad \xE2\x86\x91"},
	{EControlGroup::Everywhere, "controls.pause", "Echap / Esc", "Echap / Esc", "Menu"},
};

inline constexpr std::size_t ControlRowCount = sizeof(ControlRows) / sizeof(ControlRows[0]);

/** String table key of a group's title. */
inline const char* ControlGroupKey(EControlGroup Group)
{
	return Group == EControlGroup::OnFoot ? "controls.group_foot" : (Group == EControlGroup::Driving ? "controls.group_drive" : "controls.group_all");
}

/** The keys of an action for the device in hand; empty when it has none. For the prompts on screen. */
inline const char* KeysFor(const char* ActionKey, bool bGamepad, bool bQwerty)
{
	for (const FControlRow& Row : ControlRows)
	{
		if (std::strcmp(Row.ActionKey, ActionKey) == 0)
		{
			const char* Keys = bGamepad ? Row.Gamepad : (bQwerty ? Row.Qwerty : Row.Azerty);
			return std::strcmp(Keys, "-") == 0 ? "" : Keys;
		}
	}
	return "";
}
} // namespace GTPUI
