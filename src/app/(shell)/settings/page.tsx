"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { updateProfileWithVersion } from "@/lib/profile";
import { fetchBoardDayRecords } from "@/features/board/board-day-api";
import {
  fineRange,
  selectFineSummary,
  type FinePeriod,
} from "@/features/board/fines";
import { formatMinor } from "@/features/money/selectors";
import { parseMajorToMinor } from "@/features/goals/types";
import { ownerClock } from "@/lib/clock";
import type { ProfileRow, Theme } from "@/types/database";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { THEMES, resolveThemeSetting, type BuiltInThemeId } from "@/lib/themes";
import {
  LoadingPulse,
  PageHeader,
  PageSection,
  SurfaceCard,
} from "@/components/ui/page-chrome";
import { useTheme } from "@/components/providers/theme-provider";
import { useOffline } from "@/components/pwa/offline-provider";
import {
  countPendingJobs,
  deleteOwnerDatabase,
} from "@/lib/pwa/idb";
import { registerPush, unregisterPush } from "@/lib/pwa/push";
import { clearPrivatePwaCaches } from "@/lib/pwa/cache";
import {
  TIMEZONE_CHANGE_WARNING,
  TIMEZONE_OPTIONS,
} from "@/lib/timezones";

const FINE_PERIODS: Array<{ id: FinePeriod; label: string }> = [
  { id: "day", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "year", label: "This year" },
  { id: "all", label: "All time" },
];

function minorToMajor(minor: number): string {
  const whole = Math.floor(minor / 100);
  const cents = minor % 100;
  return `${whole}.${String(cents).padStart(2, "0")}`;
}

async function fetchProfile(): Promise<ProfileRow | null> {
  const supabase = createClient();
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userData.user.id)
    .maybeSingle();
  if (error) throw error;
  return data as ProfileRow | null;
}

function pushStatusLabel(): string {
  if (typeof window === "undefined") return "";
  if (!("Notification" in window)) {
    return "Push is unavailable. In-app reminders stay on.";
  }
  if (Notification.permission === "denied") {
    return "Push is unavailable. In-app reminders stay on.";
  }
  if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
    return "Push needs a VAPID key. In-app reminders stay on.";
  }
  if (Notification.permission === "granted") {
    return "Push permission granted.";
  }
  return "Push not requested yet.";
}

export default function SettingsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { pendingCount, userId } = useOffline();
  const { theme: uiTheme, resolvedTheme, setTheme: setUiTheme } = useTheme();
  const [timezoneDraft, setTimezoneDraft] = React.useState("Asia/Karachi");
  const [showTzWarning, setShowTzWarning] = React.useState(false);
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [signOutOpen, setSignOutOpen] = React.useState(false);
  const [signOutPending, setSignOutPending] = React.useState(0);
  const [pushStatus, setPushStatus] = React.useState("");
  const [fineMandatoryDraft, setFineMandatoryDraft] = React.useState("0.00");
  const [fineOtherDraft, setFineOtherDraft] = React.useState("0.00");
  const [finePeriod, setFinePeriod] = React.useState<FinePeriod>("week");

  const { data: profile, isLoading } = useQuery({
    queryKey: ["profile"],
    queryFn: fetchProfile,
  });

  React.useEffect(() => {
    setPushStatus(pushStatusLabel());
  }, [profile?.reminders_enabled]);

  React.useEffect(() => {
    if (profile) {
      setTimezoneDraft(profile.timezone);
      setUiTheme(profile.theme);
      setFineMandatoryDraft(minorToMajor(profile.fine_mandatory_minor ?? 0));
      setFineOtherDraft(minorToMajor(profile.fine_other_minor ?? 0));
    }
  }, [profile, setUiTheme]);

  const { data: fineRecords = [] } = useQuery({
    queryKey: ["board-day-fines"],
    enabled: !!profile,
    queryFn: async () => fetchBoardDayRecords(createClient()),
  });

  const fineSummary = React.useMemo(() => {
    const clock = ownerClock(
      { timezone: profile?.timezone ?? "Asia/Karachi" },
      new Date(),
    );
    return selectFineSummary(fineRecords, fineRange(finePeriod, clock), {
      mandatoryMinor: BigInt(profile?.fine_mandatory_minor ?? 0),
      otherMinor: BigInt(profile?.fine_other_minor ?? 0),
    });
  }, [finePeriod, fineRecords, profile]);

  const activeThemeId: BuiltInThemeId | null = uiTheme === "system"
    ? null
    : resolveThemeSetting(uiTheme, resolvedTheme).themeId;

  function modePressed(mode: "system" | "light" | "dark"): boolean {
    if (mode === "system") return uiTheme === "system";
    if (uiTheme === mode) return true;
    if (mode === "light") return uiTheme === "light" || uiTheme === "sandstone";
    return uiTheme === "dark" || uiTheme === "ink";
  }

  async function persistTheme(next: Theme) {
    if (!profile) return;
    setUiTheme(next);
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    const result = await updateProfileWithVersion(supabase, profile, {
      theme: next,
    });
    setSaving(false);
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      await queryClient.invalidateQueries({ queryKey: ["profile-prefs"] });
      setStatus("Theme saved.");
    } else if (result.conflict) {
      setStatus("Theme conflict — reload and try again.");
    } else {
      setStatus(result.error);
    }
  }

  async function saveFines() {
    if (!profile) return;
    const mandatoryMinor = parseMajorToMinor(fineMandatoryDraft.trim() || "0");
    const otherMinor = parseMajorToMinor(fineOtherDraft.trim() || "0");
    if (mandatoryMinor == null || otherMinor == null) {
      setStatus("Enter a valid fine amount.");
      return;
    }
    if (mandatoryMinor > 2_147_483_647n || otherMinor > 2_147_483_647n) {
      setStatus("Fine amount is too large.");
      return;
    }
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    const result = await updateProfileWithVersion(supabase, profile, {
      fine_mandatory_minor: Number(mandatoryMinor),
      fine_other_minor: Number(otherMinor),
    });
    setSaving(false);
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      await queryClient.invalidateQueries({ queryKey: ["profile-prefs"] });
      setStatus("Fines saved.");
    } else if (result.conflict) {
      setStatus("Fines conflict — reload and try again.");
    } else {
      setStatus(result.error);
    }
  }

  async function confirmTimezoneSave() {
    if (!profile) return;
    setSaving(true);
    setStatus(null);
    const supabase = createClient();
    const result = await updateProfileWithVersion(supabase, profile, {
      timezone: timezoneDraft,
    });
    setSaving(false);
    setShowTzWarning(false);
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      await queryClient.invalidateQueries({ queryKey: ["profile-prefs"] });
      setStatus("Timezone saved.");
    } else if (result.conflict) {
      setStatus("Timezone conflict — reload and try again.");
    } else {
      setStatus(result.error);
    }
  }

  function onTimezoneChange(value: string) {
    setTimezoneDraft(value);
    if (profile && value !== profile.timezone) {
      setShowTzWarning(true);
    } else {
      setShowTzWarning(false);
    }
  }

  async function setRemindersEnabled(next: boolean) {
    if (!profile) return;
    setSaving(true);
    setStatus(null);

    // Ask for permission inside the click gesture before any network await.
    let permission: NotificationPermission | "unsupported" = "unsupported";
    if (next && "Notification" in window) {
      permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
    }

    const supabase = createClient();
    const result = await updateProfileWithVersion(supabase, profile, {
      reminders_enabled: next,
    });
    if (!result.ok) {
      setSaving(false);
      setStatus(result.conflict ? "Reminders conflict — reload." : result.error);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ["profile"] });

    if (next) {
      const push = await registerPush({ permission });
      setSaving(false);
      setPushStatus(push.ok ? "Push subscribed." : push.message);
      setStatus(
        push.ok ? "Reminders on. Push is active." : `Reminders on. ${push.message}`,
      );
      return;
    }

    await unregisterPush();
    setSaving(false);
    setStatus("Reminders off.");
    setPushStatus(pushStatusLabel());
  }

  async function setHideAmounts(next: boolean) {
    if (!profile) return;
    setSaving(true);
    const supabase = createClient();
    const result = await updateProfileWithVersion(supabase, profile, {
      hide_amounts_on_lock_screen: next,
    });
    setSaving(false);
    if (result.ok) {
      await queryClient.invalidateQueries({ queryKey: ["profile"] });
      setStatus("Lock screen preference saved.");
    } else {
      setStatus(result.conflict ? "Conflict — reload." : result.error);
    }
  }

  async function openSignOutConfirm() {
    const uid = userId;
    const count = uid ? await countPendingJobs(uid) : pendingCount;
    setSignOutPending(count);
    setSignOutOpen(true);
  }

  async function confirmSignOut() {
    const supabase = createClient();
    try {
      await unregisterPush();
      const { data } = await supabase.auth.getUser();
      const uid = data.user?.id;
      if (uid) {
        await deleteOwnerDatabase(uid);
      }
    } catch {
      // Local cleanup must not trap the owner in a signed-in session.
    }
    // The service worker caches rendered pages per account. Drop them before
    // the session ends so the next account cannot read them offline.
    try {
      await clearPrivatePwaCaches();
    } catch {
      // Cache Storage can be unavailable in private modes; sign-out still wins.
    }
    await supabase.auth.signOut();
    setSignOutOpen(false);
    router.replace("/login");
    router.refresh();
  }

  if (isLoading) {
    return (
      <>
        <PageHeader title="Settings" />
        <LoadingPulse label="Loading settings" />
      </>
    );
  }

  return (
    <section aria-labelledby="settings-heading" className="space-y-8">
      <PageHeader title="Settings" />

      <PageSection title="Reminders">
      <SurfaceCard data-testid="settings-reminders">
      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Reminders</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={profile?.reminders_enabled ?? false}
            disabled={saving}
            onChange={(e) => void setRemindersEnabled(e.target.checked)}
          />
          Enable reminders
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={profile?.hide_amounts_on_lock_screen ?? true}
            disabled={saving || !profile?.reminders_enabled}
            onChange={(e) => void setHideAmounts(e.target.checked)}
          />
          Hide amounts on lock screen
        </label>
        <p className="text-sm text-muted-foreground" role="status">
          {pushStatus}
        </p>
        <p className="text-xs text-muted-foreground">
          Add the app to your home screen for install. Safe area padding keeps the
          tab bar visible on phones.
        </p>
      </fieldset>
      </SurfaceCard>
      </PageSection>

      <PageSection title="Theme">
      <SurfaceCard className="space-y-5" data-testid="theme-picker">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Mode</legend>
          <div className="flex flex-wrap gap-2">
            {(["system", "light", "dark"] as const).map((t) => (
              <Button
                key={t}
                type="button"
                variant={modePressed(t) ? "default" : "outline"}
                aria-pressed={modePressed(t)}
                disabled={saving}
                onClick={() => void persistTheme(t)}
              >
                {t}
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            System follows your device light or dark setting with the default
            look. Pick a theme below for a full restyle.
          </p>
        </fieldset>

        <div>
          <p className="text-sm font-medium">Themes</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {THEMES.length} looks. Tap one to apply it at once and save it to
            your profile.
          </p>
          <div
            role="group"
            aria-label="Themes"
            className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
          >
            {THEMES.map((theme) => {
              const active = activeThemeId === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  data-testid={`theme-${theme.id}`}
                  aria-pressed={active}
                  disabled={saving}
                  onClick={() => void persistTheme(theme.id)}
                  className={cn(
                    "group overflow-hidden rounded-xl border text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60",
                    active
                      ? "border-primary shadow-premium ring-2 ring-primary/40"
                      : "border-border/80 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-premium",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="block p-2.5"
                    style={{ background: theme.preview.bg }}
                  >
                    <span
                      className="flex items-center gap-1.5 px-0.5 pb-2"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: theme.preview.primary }}
                      />
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ background: theme.preview.accent }}
                      />
                      <span
                        className="h-1.5 flex-1 rounded-full opacity-30"
                        style={{ background: theme.preview.text }}
                      />
                    </span>
                    <span
                      className="block rounded-lg p-2"
                      style={{ background: theme.preview.card }}
                    >
                      <span
                        className="block h-1.5 w-2/3 rounded-full"
                        style={{ background: theme.preview.text, opacity: 0.85 }}
                      />
                      <span
                        className="mt-1.5 block h-1.5 w-1/2 rounded-full"
                        style={{ background: theme.preview.text, opacity: 0.35 }}
                      />
                      <span className="mt-2 flex gap-1.5">
                        <span
                          className="h-3.5 w-10 rounded-full"
                          style={{ background: theme.preview.primary }}
                        />
                        <span
                          className="h-3.5 w-6 rounded-full"
                          style={{ background: theme.preview.accent }}
                        />
                      </span>
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2 border-t border-border/60 bg-card px-3 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">
                        {theme.name}
                      </span>
                      <span className="block truncate text-[0.7rem] text-muted-foreground">
                        {theme.tagline}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full border border-border/70 bg-muted/60 px-1.5 py-0.5 text-[0.62rem] font-medium uppercase tracking-wide text-muted-foreground">
                      {active ? "Active" : theme.mode === "dark" ? "Dark" : "Light"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </SurfaceCard>
      </PageSection>

      <PageSection title="Timezone">
      <SurfaceCard className="space-y-2">
        <Label htmlFor="timezone">Timezone</Label>
        <select
          id="timezone"
          name="timezone"
          className="db-input h-11"
          value={timezoneDraft}
          onChange={(e) => onTimezoneChange(e.target.value)}
        >
          {TIMEZONE_OPTIONS.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </select>
        {showTzWarning ? (
          <div className="db-surface mt-3 p-3 text-sm" role="status">
            <p>{TIMEZONE_CHANGE_WARNING}</p>
            <Button
              type="button"
              className="mt-3"
              disabled={saving}
              onClick={() => void confirmTimezoneSave()}
            >
              Save timezone
            </Button>
          </div>
        ) : null}
      </SurfaceCard>
      </PageSection>

      <PageSection title="Missed-task fines">
        <SurfaceCard className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Set what each missed task costs. Fines use submitted day records in{" "}
            {profile?.reporting_currency ?? "PKR"}; a day with no record is not
            charged.
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="fine-mandatory">
                Fine per missed mandatory task
              </Label>
              <Input
                id="fine-mandatory"
                inputMode="decimal"
                value={fineMandatoryDraft}
                disabled={saving}
                onChange={(e) => setFineMandatoryDraft(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fine-other">Fine per missed other task</Label>
              <Input
                id="fine-other"
                inputMode="decimal"
                value={fineOtherDraft}
                disabled={saving}
                onChange={(e) => setFineOtherDraft(e.target.value)}
              />
            </div>
          </div>

          <Button type="button" disabled={saving} onClick={() => void saveFines()}>
            Save fines
          </Button>

          <div>
            <p className="text-sm font-medium">Total fine</p>
            <div
              className="mt-2 flex flex-wrap gap-1"
              role="group"
              aria-label="Fine period"
            >
              {FINE_PERIODS.map((period) => (
                <Button
                  key={period.id}
                  type="button"
                  size="sm"
                  variant={finePeriod === period.id ? "default" : "outline"}
                  aria-pressed={finePeriod === period.id}
                  onClick={() => setFinePeriod(period.id)}
                >
                  {period.label}
                </Button>
              ))}
            </div>

            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <SurfaceCard className="text-sm">
                <p className="text-xs text-muted-foreground">Mandatory left</p>
                <p className="text-lg font-semibold">
                  {fineSummary.mandatoryLeft}
                </p>
              </SurfaceCard>
              <SurfaceCard className="text-sm">
                <p className="text-xs text-muted-foreground">Other left</p>
                <p className="text-lg font-semibold">{fineSummary.otherLeft}</p>
              </SurfaceCard>
              <SurfaceCard className="text-sm" data-testid="fine-total">
                <p className="text-xs text-muted-foreground">Total fine</p>
                <p className="text-lg font-semibold">
                  {formatMinor(
                    fineSummary.fineMinor,
                    profile?.reporting_currency ?? "PKR",
                  )}
                </p>
              </SurfaceCard>
            </div>

            <p className="mt-2 text-xs text-muted-foreground">
              {fineSummary.recordedDays} recorded day
              {fineSummary.recordedDays === 1 ? "" : "s"}
              {fineSummary.unrecordedDays != null
                ? ` · ${fineSummary.unrecordedDays} without a record`
                : ""}
              {" · "}
              {fineSummary.daysWithMissedMandatory} with missed mandatory
            </p>

            {fineSummary.days.length > 0 ? (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th scope="col" className="py-1 pr-2 font-medium">
                        Date
                      </th>
                      <th scope="col" className="py-1 pr-2 font-medium">
                        Mandatory left
                      </th>
                      <th scope="col" className="py-1 pr-2 font-medium">
                        Other left
                      </th>
                      <th scope="col" className="py-1 font-medium">
                        Fine
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {fineSummary.days.slice(0, 14).map((day) => (
                      <tr key={day.localDate} className="border-t border-border/60">
                        <td className="py-1 pr-2">{day.localDate}</td>
                        <td className="py-1 pr-2">{day.mandatoryLeft}</td>
                        <td className="py-1 pr-2">{day.otherLeft}</td>
                        <td className="py-1">
                          {formatMinor(
                            day.fineMinor,
                            profile?.reporting_currency ?? "PKR",
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">
                No submitted day records in this period.
              </p>
            )}

            <p className="mt-3 text-xs text-muted-foreground">
              Submit the live board from{" "}
              <Link href="/board" className="underline underline-offset-2">
                Board → Day record
              </Link>{" "}
              to count that day.
            </p>
          </div>
        </SurfaceCard>
      </PageSection>

      {status ? (
        <p className="text-sm text-muted-foreground" role="status">
          {status}
        </p>
      ) : null}

      <Button
        type="button"
        variant="destructive"
        onClick={() => void openSignOutConfirm()}
      >
        Sign out
      </Button>

      {signOutOpen ? (
        <SurfaceCard
          role="dialog"
          aria-labelledby="sign-out-title"
          data-testid="sign-out-confirm"
        >
          <h2 id="sign-out-title" className="font-medium">
            Sign out?
          </h2>
          {signOutPending > 0 ? (
            <p className="mt-2 text-sm">
              {signOutPending} edit{signOutPending === 1 ? "" : "s"} are only on this
              device. Confirming removes them.
            </p>
          ) : (
            <p className="mt-2 text-sm">This clears saved data on this phone.</p>
          )}
          <div className="mt-4 flex gap-2">
            <Button type="button" onClick={() => void confirmSignOut()}>
              Confirm
            </Button>
            <Button type="button" variant="outline" onClick={() => setSignOutOpen(false)}>
              Cancel
            </Button>
          </div>
        </SurfaceCard>
      ) : null}
    </section>
  );
}