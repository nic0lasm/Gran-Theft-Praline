#pragma once

// What is said in a mission and who stands there (docs/gameplay/missions.md): rows of dialogues.csv and people.csv in
// Content/Data/Missions/, the texts themselves in strings.tsv. This header reads and checks them and counts the time of
// the lines. No engine types: tools/missions/mission_test compiles it.

#include "GTPMissionTable.h"

#include <algorithm>
#include <cstdint>
#include <iterator>

namespace GTPDialogue
{
struct FLine
{
	/** Who says it: "speaker.<Speaker>" is his name, and the person of people.csv with this name speaks when he is there. */
	std::string Speaker;
	std::string TextKey;
	/** What he does with his hands meanwhile (GestureNames), empty: nothing. */
	std::string Gesture;
	/** Seconds on the screen; 0: as long as it takes to read. */
	float Seconds = 0.f;

	std::string NameKey() const { return "speaker." + Speaker; }
};

/** Somebody of a mission who stands somewhere while it is played, from an objective to another. */
struct FPerson
{
	std::string Id;
	std::string Speaker;
	std::string Mission;
	/** First and last objective he is there for; -1: also before the mission, for who gives it. */
	int From = 0;
	int To = 0;
	/** City local metres, as the zones; or bAtCar: on the pavement beside the mission's car, wherever that one stands. */
	float X = 0.f;
	float Y = 0.f;
	bool bAtCar = false;
	/** Degrees in Unreal. He turns to the player when that one comes near. */
	float Yaw = 0.f;
	/** Always the same person: what the dice are thrown with for his face, his hair and his clothes. */
	std::uint32_t Look = 1;
	bool bWoman = false;
	/** The lamp on the wall behind him, lit by night (lumens), its light alone where there is no wall; 0: none. */
	float Lamp = 0.f;
	/** What his hands do when he says nothing, by objective ("1:call;3:protest"); from that objective on, until the next one named. */
	std::map<int, std::string> Hands;

	std::string HandsAt(int Objective) const
	{
		std::string Out;
		for (const auto& Pair : Hands)
		{
			Out = Pair.first <= Objective ? Pair.second : Out;
		}
		return Out;
	}
};

constexpr const char* GestureNames[] = {"talk", "call", "protest", "easy", "pockets"};

inline bool IsGesture(const std::string& Name)
{
	return Name.empty() || std::any_of(std::begin(GestureNames), std::end(GestureNames), [&Name](const char* Known) { return Name == Known; });
}

struct FBook
{
	std::map<std::string, std::vector<FLine>> Dialogues;
	std::vector<FPerson> People;
	std::vector<std::string> Errors;

	const std::vector<FLine>* Find(const std::string& Id) const
	{
		const auto It = Dialogues.find(Id);
		return It == Dialogues.end() ? nullptr : &It->second;
	}
};

inline void LoadDialogues(const std::string& Csv, FBook& Out)
{
	for (const auto& Row : GTPMission::ParseRows(Csv, "dialogues", Out.Errors))
	{
		const std::string Id = Row.at("dialogue_id");
		std::vector<FLine>& Lines = Out.Dialogues[Id];
		FLine Line;
		double Index = 0.0, Seconds = 0.0;
		Line.Speaker = Row.at("speaker");
		Line.TextKey = Row.at("text_key");
		Line.Gesture = Row.at("gesture");
		if (Id.empty() || Line.Speaker.empty() || Line.TextKey.empty() || !GTPMission::ParseNumber(Row.at("index"), Index) || !GTPMission::ParseNumber(Row.at("seconds"), Seconds) || Seconds < 0.0)
		{
			Out.Errors.push_back("dialogues: bad row for '" + Id + "'");
			continue;
		}
		if (static_cast<int>(Index) != static_cast<int>(Lines.size()))
		{
			Out.Errors.push_back("dialogues: " + Id + ": line " + std::to_string(static_cast<int>(Index)) + " out of order, expected " + std::to_string(Lines.size()));
			continue;
		}
		if (!IsGesture(Line.Gesture))
		{
			Out.Errors.push_back("dialogues: " + Id + ": unknown gesture '" + Line.Gesture + "'");
			continue;
		}
		Line.Seconds = static_cast<float>(Seconds);
		Lines.push_back(Line);
	}
}

inline void LoadPeople(const std::string& Csv, FBook& Out)
{
	for (const auto& Row : GTPMission::ParseRows(Csv, "people", Out.Errors))
	{
		FPerson Person;
		Person.Id = Row.at("id");
		Person.Speaker = Row.at("speaker");
		Person.Mission = Row.at("mission_id");
		const std::string Place = Row.at("place");
		double From = 0.0, To = 0.0, X = 0.0, Y = 0.0, Yaw = 0.0, Look = 0.0, Woman = 0.0, Lamp = 0.0;
		Person.bAtCar = Place == "car";
		const std::vector<std::string> Metres = GTPMission::Split(Place, ' ');
		const bool bPlace = Person.bAtCar || (Metres.size() == 2 && GTPMission::ParseNumber(Metres[0], X) && GTPMission::ParseNumber(Metres[1], Y));
		if (Person.Id.empty() || Person.Speaker.empty() || !bPlace || !GTPMission::ParseNumber(Row.at("from"), From) || !GTPMission::ParseNumber(Row.at("to"), To)
			|| !GTPMission::ParseNumber(Row.at("yaw_deg"), Yaw) || !GTPMission::ParseNumber(Row.at("look"), Look) || !GTPMission::ParseNumber(Row.at("woman"), Woman)
			|| !GTPMission::ParseNumber(Row.at("lamp"), Lamp) || Lamp < 0.0 || From < -1.0 || To < From || Look < 1.0)
		{
			Out.Errors.push_back("people: bad row for '" + Person.Id + "'");
			continue;
		}
		bool bHands = true;
		for (const std::string& Part : GTPMission::SplitList(Row.at("hands")))
		{
			const std::vector<std::string> Pair = GTPMission::Split(Part, ':');
			double At = 0.0;
			bHands = bHands && Pair.size() == 2 && GTPMission::ParseNumber(Pair[0], At) && IsGesture(Pair[1]);
			if (bHands)
			{
				Person.Hands[static_cast<int>(At)] = Pair[1];
			}
		}
		if (!bHands)
		{
			Out.Errors.push_back("people: " + Person.Id + ": bad hands '" + Row.at("hands") + "'");
			continue;
		}
		Person.From = static_cast<int>(From);
		Person.To = static_cast<int>(To);
		Person.X = static_cast<float>(X);
		Person.Y = static_cast<float>(Y);
		Person.Yaw = static_cast<float>(Yaw);
		Person.Look = static_cast<std::uint32_t>(Look);
		Person.bWoman = Woman != 0.0;
		Person.Lamp = static_cast<float>(Lamp);
		Out.People.push_back(Person);
	}
}

/** What the missions, the lines and the people name of each other and is not there. */
inline std::vector<std::string> Unknown(const GTPMission::FTables& Tables, const FBook& Book)
{
	std::vector<std::string> Out;
	std::set<std::string> Heard;
	for (const GTPMission::FMission& Mission : Tables.Missions)
	{
		if (Mission.Kind == "story")
		{
			Heard.insert(GTPMission::CallDialogue(Mission.Id));
			if (!Book.Find(GTPMission::CallDialogue(Mission.Id)))
			{
				Out.push_back(Mission.Id + ": nobody calls him for it, no dialogue '" + GTPMission::CallDialogue(Mission.Id) + "'");
			}
		}
		for (const GTPMission::FObjective& Objective : Mission.Objectives)
		{
			for (const char* Param : GTPMission::DialogueParams)
			{
				const std::string Id = Objective.ParamStr(Param);
				const std::vector<FLine>* Lines = Id.empty() ? nullptr : Book.Find(Id);
				Heard.insert(Id);
				if (!Id.empty() && (!Lines || Lines->empty()))
				{
					Out.push_back(Mission.Id + "#" + std::to_string(Objective.Index) + ": no dialogue '" + Id + "'");
				}
			}
		}
	}
	for (const auto& Pair : Book.Dialogues)
	{
		if (!Heard.count(Pair.first))
		{
			Out.push_back("dialogue '" + Pair.first + "' is never heard");
		}
	}
	for (const FPerson& Person : Book.People)
	{
		const GTPMission::FMission* Mission = Tables.Find(Person.Mission);
		if (!Mission || Person.To >= static_cast<int>(Mission->Objectives.size()))
		{
			Out.push_back("people: " + Person.Id + ": no such mission or objective");
		}
	}
	return Out;
}

/** The texts the lines need, names included. */
inline std::set<std::string> StringKeys(const FBook& Book)
{
	std::set<std::string> Keys;
	for (const auto& Pair : Book.Dialogues)
	{
		for (const FLine& Line : Pair.second)
		{
			Keys.insert(Line.TextKey);
			Keys.insert(Line.NameKey());
		}
	}
	return Keys;
}

/** Letters a second somebody reads under a picture he also looks at, and what it takes to see that there is a line. */
constexpr float LettersPerSecond = 15.f;
constexpr float NoticeSeconds = 1.f;
constexpr float ShortestLine = 2.f;
constexpr float LongestLine = 8.f;

inline float SecondsToRead(int Letters)
{
	return std::min(std::max(NoticeSeconds + static_cast<float>(Letters) / LettersPerSecond, ShortestLine), LongestLine);
}

/** The lines one after the other. A key held down or pressed twice does not take two of them. */
class FPlayer
{
public:
	static constexpr float LeastShown = 0.35f;

	void Start(const std::string& InId, const std::vector<float>& InSeconds, bool bInWaitedFor)
	{
		Id = InId;
		Seconds = InSeconds;
		Index = 0;
		Shown = 0.f;
		bWaitedFor = bInWaitedFor;
	}
	void Stop() { Seconds.clear(); }

	bool IsOn() const { return Index < Seconds.size(); }
	std::size_t GetIndex() const { return Index; }
	const std::string& GetId() const { return Id; }
	/** The mission goes on at the end of the lines (a talk). */
	bool IsWaitedFor() const { return IsOn() && bWaitedFor; }

	/** True when the last line has just ended. */
	bool Tick(float Dt)
	{
		if (!IsOn())
		{
			return false;
		}
		Shown += Dt;
		return Shown >= Seconds[Index] && Next();
	}

	/** The next line now. bOutEnded: it was the last one. False when there is none to pass, or it has only just come. */
	bool Skip(bool& bOutEnded)
	{
		bOutEnded = false;
		if (!IsOn() || Shown < LeastShown)
		{
			return false;
		}
		bOutEnded = Next();
		return true;
	}

private:
	bool Next()
	{
		++Index;
		Shown = 0.f;
		return !IsOn();
	}

	std::string Id;
	std::vector<float> Seconds;
	std::size_t Index = 0;
	float Shown = 0.f;
	bool bWaitedFor = false;
};

/**
 * The picture goes dark, stays so while something is done that is not shown, and comes back. It lasts what it lasts whatever
 * happens in the game: it cannot stay down.
 */
class FCurtain
{
public:
	static constexpr float Falls = 0.6f;
	static constexpr float Down = 3.6f;
	static constexpr float Rises = 0.8f;

	void Fall()
	{
		At = 0.f;
		bTold = false;
	}
	void Stop() { At = -1.f; }
	bool IsOn() const { return At >= 0.f; }

	/** True once, when all is dark: the time to do what is not to be seen. */
	bool Tick(float Dt)
	{
		if (!IsOn())
		{
			return false;
		}
		At += Dt;
		const bool bDark = !bTold && At >= Falls;
		bTold = bTold || bDark;
		if (At >= Falls + Down + Rises)
		{
			Stop();
		}
		return bDark;
	}

	/** 0: the picture as it is; 1: black. */
	float Darkness() const
	{
		if (!IsOn())
		{
			return 0.f;
		}
		return At < Falls ? At / Falls : At < Falls + Down ? 1.f : std::max(0.f, 1.f - (At - Falls - Down) / Rises);
	}

private:
	float At = -1.f;
	bool bTold = false;
};
} // namespace GTPDialogue
