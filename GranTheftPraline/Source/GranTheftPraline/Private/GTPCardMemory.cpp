#include "GTPCardMemory.h"

#include "GTPCardRoom.h"
#include "GTPLog.h"
#include "ContentStreaming.h"
#include "Containers/Ticker.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#include "Windows/AllowWindowsPlatformTypes.h"
THIRD_PARTY_INCLUDES_START
#include <dxgi1_4.h>
THIRD_PARTY_INCLUDES_END
#include "Windows/HideWindowsPlatformTypes.h"
// Words these headers turn into macros, for the files compiled after this one.
#undef small
#undef hyper
#undef interface
#endif

DEFINE_LOG_CATEGORY_STATIC(LogGTPCardMemory, Log, All);

namespace
{
	constexpr float CardEverySeconds = 0.5f;
	constexpr float CardLineEverySeconds = 30.f;
	/** What the pictures ask for when the engine does not say (MB): more than in most streets. */
	constexpr float CardAskedUnknown = 1100.f;
	constexpr double CardMB = 1024.0 * 1024.0;

	FTSTicker::FDelegateHandle CardTickHandle;
	GTPCardRoom::FRules CardRules;
	GTPCardRoom::FState CardState;
	float CardAllowedMost = 0.f;
	float CardSinceLine = 0.f;
	float CardLeastRoom = 0.f;
	double CardSlowestMs = 0.0;
	double CardLast = 0.0;
	int32 CardCuts = 0;
	int32 CardRises = 0;
	bool bCardLeastKnown = false;
	bool bCardNothingLeftSaid = false;

#if PLATFORM_WINDOWS
	IDXGIAdapter3* CardAdapter = nullptr;

	/** What Windows allows the game on this card and what it uses of it (MB); false when it does not say. */
	bool CardRead(IDXGIAdapter3* Adapter, float& OutAllowed, float& OutUsed)
	{
		DXGI_QUERY_VIDEO_MEMORY_INFO Info = {};
		if (!Adapter || FAILED(Adapter->QueryVideoMemoryInfo(0, DXGI_MEMORY_SEGMENT_GROUP_LOCAL, &Info)))
		{
			return false;
		}
		OutAllowed = static_cast<float>(static_cast<double>(Info.Budget) / CardMB);
		OutUsed = static_cast<float>(static_cast<double>(Info.CurrentUsage) / CardMB);
		return true;
	}

	/** The card the game draws with: of all those in the machine, the one it uses the most memory of. */
	void CardFind()
	{
		IDXGIFactory1* Factory = nullptr;
		if (FAILED(::CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&Factory))) || !Factory)
		{
			return;
		}
		// Under this it does not draw with any of them yet: looked for again next time.
		float Most = 200.f;
		IDXGIAdapter1* One = nullptr;
		for (uint32 Index = 0; SUCCEEDED(Factory->EnumAdapters1(Index, &One)) && One; ++Index)
		{
			IDXGIAdapter3* Adapter = nullptr;
			if (SUCCEEDED(One->QueryInterface(__uuidof(IDXGIAdapter3), reinterpret_cast<void**>(&Adapter))) && Adapter)
			{
				float Allowed = 0.f;
				float Used = 0.f;
				if (CardRead(Adapter, Allowed, Used) && Used > Most)
				{
					Most = Used;
					Swap(CardAdapter, Adapter);
				}
				if (Adapter)
				{
					Adapter->Release();
				}
			}
			One->Release();
			One = nullptr;
		}
		Factory->Release();
	}
#endif

	bool CardNow(float& OutAllowed, float& OutUsed)
	{
#if PLATFORM_WINDOWS
		if (!CardAdapter)
		{
			CardFind();
		}
		return CardRead(CardAdapter, OutAllowed, OutUsed);
#else
		return false;
#endif
	}

	void CardAllowTextures(IConsoleVariable& Pool, float MB)
	{
		// Over the project's settings; where somebody typed a value in the console, as high as he did.
		const uint32 By = FMath::Max(static_cast<uint32>(Pool.GetFlags()) & static_cast<uint32>(ECVF_SetByMask), static_cast<uint32>(ECVF_SetByCode));
		Pool.Set(*FString::FromInt(FMath::RoundToInt32(MB)), static_cast<EConsoleVariableFlags>(By));
	}

	bool CardTick(float /*FrameSeconds*/)
	{
		const double Began = FPlatformTime::Seconds();
		const float Seconds = CardLast > 0.0 ? FMath::Min(static_cast<float>(Began - CardLast), 2.f) : 0.f;
		CardLast = Began;
		IConsoleVariable* Pool = IConsoleManager::Get().FindConsoleVariable(TEXT("r.Streaming.PoolSize"));
		float Allowed = 0.f;
		float Used = 0.f;
		if (!Pool || IStreamingManager::HasShutdown() || !CardNow(Allowed, Used))
		{
			return true;
		}
		if (CardAllowedMost > 0.f)
		{
			Allowed = FMath::Min(Allowed, CardAllowedMost);
		}
		// Set by something else since the last time (a profile, the console): that is the whole from now on.
		const int32 Has = Pool->GetInt();
		if (Has != FMath::RoundToInt32(CardState.Pool))
		{
			CardState.Pool = static_cast<float>(Has);
			CardState.Whole = CardState.Pool;
			GTP_TRACE(LogGTPCardMemory, TEXT("card memory: the textures may take %d MB at most"), Has);
		}
		if (Has <= 0)
		{
			// Without a limit: nothing to lower.
			return true;
		}
		const double Required = static_cast<double>(IStreamingManager::Get().GetRenderAssetStreamingManager().GetRequiredPoolSize()) / CardMB;
		const float Asked = Required > 1.0 ? static_cast<float>(Required) : CardAskedUnknown;
		const float Room = Allowed - Used;
		CardLeastRoom = bCardLeastKnown ? FMath::Min(CardLeastRoom, Room) : Room;
		bCardLeastKnown = true;

		const GTPCardRoom::EWhy Why = GTPCardRoom::Step(CardRules, CardState, Seconds, Allowed, Used, Asked);
		const int32 Gets = FMath::RoundToInt32(CardState.Pool);
		if (Gets != Has)
		{
			CardAllowTextures(*Pool, CardState.Pool);
			if (Pool->GetInt() != Gets)
			{
				GTP_TRACE(LogGTPCardMemory, TEXT("card memory: the textures stay at %d MB, %d was refused: left alone from now on"), Pool->GetInt(), Gets);
				CardTickHandle.Reset();
				return false;
			}
			(Gets < Has ? CardCuts : CardRises) += 1;
			GTP_TRACE(LogGTPCardMemory, TEXT("card memory: textures %d -> %d MB (%s); the game uses %.0f of the %.0f MB Windows allows it, %.0f free; the pictures ask for %.0f MB of textures"),
				Has, Gets, Why == GTPCardRoom::EWhy::Hurry ? TEXT("nearly full") : Why == GTPCardRoom::EWhy::Less ? TEXT("short of room") : TEXT("room again"), Used, Allowed, Room, Asked);
		}
		if (Why != GTPCardRoom::EWhy::NothingLeft)
		{
			bCardNothingLeftSaid = bCardNothingLeftSaid && Room < CardRules.KeepFree;
		}
		else if (!bCardNothingLeftSaid)
		{
			bCardNothingLeftSaid = true;
			GTP_TRACE(LogGTPCardMemory, TEXT("card memory: %.0f MB free and the textures have nothing more to give: %d MB, the pictures ask for %.0f"), Room, Gets, Asked);
		}

		CardSlowestMs = FMath::Max(CardSlowestMs, 1000.0 * (FPlatformTime::Seconds() - Began));
		CardSinceLine += Seconds;
		if (CardSinceLine >= CardLineEverySeconds)
		{
			GTP_TRACE(LogGTPCardMemory, TEXT("card memory: %.0f of %.0f MB used, %.0f free, %.0f at least in the last %.0f s; textures allowed %d of %.0f MB, %.0f asked for%s; %d cut(s), %d rise(s) since the start; a look takes %.3f ms at most"),
				Used, Allowed, Room, CardLeastRoom, CardSinceLine, Gets, CardState.Whole, Asked, Required > 1.0 ? TEXT("") : TEXT(" (supposed, the engine does not say)"), CardCuts, CardRises, CardSlowestMs);
			CardSinceLine = 0.f;
			bCardLeastKnown = false;
			CardSlowestMs = 0.0;
		}
		return true;
	}
}

void GTPCardMemory::Start()
{
	float KeepFree = GTPCardRoom::FRules().KeepFree;
	FParse::Value(FCommandLine::Get(), TEXT("CardRoom="), KeepFree);
	CardAllowedMost = 0.f;
	FParse::Value(FCommandLine::Get(), TEXT("CardAllowed="), CardAllowedMost);
	if (KeepFree <= 0.f)
	{
		GTP_TRACE(LogGTPCardMemory, TEXT("card memory: the textures keep what they are given (-CardRoom=0)"));
		return;
	}
	if (!PLATFORM_WINDOWS || GIsEditor || IsRunningDedicatedServer() || CardTickHandle.IsValid())
	{
		return;
	}
	CardRules = GTPCardRoom::Keeping(KeepFree);
	CardState = GTPCardRoom::FState();
	CardSinceLine = 0.f;
	CardSlowestMs = 0.0;
	CardLast = 0.0;
	CardCuts = 0;
	CardRises = 0;
	bCardLeastKnown = false;
	bCardNothingLeftSaid = false;
	GTP_TRACE(LogGTPCardMemory, TEXT("card memory: %.0f MB kept free of what Windows allows the game, the textures give way%s"), KeepFree,
		CardAllowedMost > 0.f ? *FString::Printf(TEXT("; as if it allowed %.0f MB at most"), CardAllowedMost) : TEXT(""));
	CardTickHandle = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateStatic(&CardTick), CardEverySeconds);
}

void GTPCardMemory::Stop()
{
	if (CardTickHandle.IsValid())
	{
		FTSTicker::GetCoreTicker().RemoveTicker(CardTickHandle);
		CardTickHandle.Reset();
	}
#if PLATFORM_WINDOWS
	if (CardAdapter)
	{
		CardAdapter->Release();
		CardAdapter = nullptr;
	}
#endif
}
