const PROFILE_OPTIONS = [
  { id: "languages", label: "Languages" },
  { id: "nationality", label: "Nationality" },
  { id: "location", label: "Location" },
  { id: "interests", label: "Interests" },
] as const;

export type OnboardingProfileOption = (typeof PROFILE_OPTIONS)[number]["id"];

export function OnboardingSkipHint({
  current,
  note,
}: {
  current?: OnboardingProfileOption;
  note?: string;
}) {
  return (
    <div className="mt-4 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-3">
      <p className="text-xs leading-relaxed text-slate-600">
        {note || "You can skip this for now. Fill it in later from Settings → Profile."}
      </p>
      {current ? (
        <>
          <p className="mt-2 text-xs font-semibold text-slate-800">Settings → Profile</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PROFILE_OPTIONS.map((option) => {
              const active = option.id === current;
              return (
                <span
                  key={option.id}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-slate-200 bg-white text-slate-500"
                  }`}
                >
                  {option.label}
                </span>
              );
            })}
          </div>
        </>
      ) : null}
    </div>
  );
}
