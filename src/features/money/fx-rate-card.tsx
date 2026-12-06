"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageSection, SurfaceCard } from "@/components/ui/page-chrome";
import { setFxRate } from "./api";
import { selectFxRateForMonth } from "./selectors";
import type { MoneyData } from "./types";

function majorString(minor: bigint): string {
  const major = minor / 100n;
  const cents = (minor % 100n).toString().padStart(2, "0");
  return `${major.toString()}.${cents}`;
}

export function FxRateCard({ data }: { data: MoneyData }) {
  const queryClient = useQueryClient();
  const hasUsd =
    data.accounts.some((a) => a.currency === "USD") ||
    data.ledger.some((e) => e.currency === "USD" && e.voidedAt == null) ||
    data.budgets.some((b) => b.currency === "USD");
  const rate = selectFxRateForMonth(data.rates, data.today.slice(0, 7));
  const savedRate = "missing" in rate ? "" : majorString(rate.pkrMinorPerUsd);
  const [value, setValue] = React.useState(savedRate);
  const [status, setStatus] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    setValue(savedRate);
  }, [savedRate]);

  if (!hasUsd) return null;

  async function save() {
    const parsed = Number.parseFloat(value.replace(/,/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setStatus("Enter a positive rate.");
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const result = await setFxRate(createClient(), {
        effectiveOn: data.today,
        pkrMinorPerUsd: BigInt(Math.round(parsed * 100)),
      });
      if (!result.ok) {
        setStatus(result.error);
        return;
      }
      setStatus("Rate saved for today.");
      await queryClient.invalidateQueries({ queryKey: ["money"] });
    } finally {
      setSaving(false);
    }
  }

  return (
    <PageSection title="Exchange rate">
      <SurfaceCard className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Converted totals use the latest rate on or before each month&apos;s
          end. Changing today&apos;s rate does not rewrite past months.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            1 USD =
            <Input
              className="ml-2 inline-flex w-28"
              inputMode="decimal"
              placeholder="278.50"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            PKR
          </label>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : "Save today's rate"}
          </Button>
        </div>
        {"missing" in rate ? (
          <p className="text-xs text-destructive">
            No rate yet. USD amounts are excluded from converted totals.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Latest used rate: {majorString(rate.pkrMinorPerUsd)} from{" "}
            {rate.effectiveOn}
          </p>
        )}
        {status ? (
          <p role="status" className="text-sm text-muted-foreground">
            {status}
          </p>
        ) : null}
      </SurfaceCard>
    </PageSection>
  );
}
