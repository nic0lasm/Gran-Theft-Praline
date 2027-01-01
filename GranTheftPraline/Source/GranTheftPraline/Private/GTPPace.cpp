#include "GTPPace.h"

#include "GTPLog.h"
#include "Framework/Application/SlateApplication.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "PhysicsEngine/PhysicsSettings.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

DEFINE_LOG_CATEGORY_STATIC(LogGTPPace, Log, All);

namespace
{
	/** Longest frame that gets a single physics step (ms). */
	constexpr float PaceStepMs = 22.f;

	FDelegateHandle PaceFrontHandle;
	bool bPaceRaised = false;

	void PaceServeFirst(bool bInFront)
	{
#if PLATFORM_WINDOWS
		if (bInFront == bPaceRaised)
		{
			return;
		}
		// Started with another priority on purpose (start /high): left as it is.
		const unsigned long Has = ::GetPriorityClass(::GetCurrentProcess());
		const unsigned long Expected = bPaceRaised ? ABOVE_NORMAL_PRIORITY_CLASS : NORMAL_PRIORITY_CLASS;
		if (Has != Expected)
		{
			return;
		}
		if (::SetPriorityClass(::GetCurrentProcess(), bInFront ? ABOVE_NORMAL_PRIORITY_CLASS : NORMAL_PRIORITY_CLASS))
		{
			bPaceRaised = bInFront;
			GTP_TRACE(LogGTPPace, TEXT("pace: the game is %s"), bInFront ? TEXT("in front, served before the programs behind it")
				: TEXT("behind, served like any other program"));
		}
#endif
	}
}

void GTPPace::Start()
{
	float StepMs = PaceStepMs;
	FParse::Value(FCommandLine::Get(), TEXT("PhysicsStep="), StepMs);
	StepMs = FMath::Clamp(StepMs, 8.f, 33.333f);
	UPhysicsSettings* Physics = UPhysicsSettings::Get();
	if (Physics && Physics->bSubstepping)
	{
		// The world reads it at each frame (UWorld::SetupPhysicsTickFunctions).
		Physics->MaxSubstepDeltaTime = StepMs / 1000.f;
	}
	int32 ServeFirst = 1;
	FParse::Value(FCommandLine::Get(), TEXT("GamePriority="), ServeFirst);
	GTP_TRACE(LogGTPPace, TEXT("pace: one physics step for a frame of up to %.1f ms; %s"), StepMs,
		ServeFirst != 0 ? TEXT("served before the programs behind it while in front") : TEXT("never served before other programs (-GamePriority=0)"));
	if (ServeFirst == 0 || GIsEditor || IsRunningDedicatedServer() || !FSlateApplication::IsInitialized())
	{
		return;
	}
	FSlateApplication& Slate = FSlateApplication::Get();
	PaceFrontHandle = Slate.OnApplicationActivationStateChanged().AddStatic(&PaceServeFirst);
	PaceServeFirst(Slate.IsActive());
}

void GTPPace::Stop()
{
	if (PaceFrontHandle.IsValid() && FSlateApplication::IsInitialized())
	{
		FSlateApplication::Get().OnApplicationActivationStateChanged().Remove(PaceFrontHandle);
	}
	PaceFrontHandle.Reset();
	PaceServeFirst(false);
}
