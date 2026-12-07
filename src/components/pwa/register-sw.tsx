"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { isQuickAddDirty } from "@/lib/pwa/idb";

function shouldSkipServiceWorker() {
  // Registrations stay off in `next dev` (HMR chunks go stale) but work for a
  // production build on localhost, which is a secure context too.
  return process.env.NODE_ENV === "development";
}

async function unregisterAllServiceWorkers() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.all(regs.map((reg) => reg.unregister()));
}

export function RegisterServiceWorker() {
  const [waiting, setWaiting] = React.useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = React.useState(false);

  React.useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    if (shouldSkipServiceWorker()) {
      // Drop stale dev registrations, but leave Cache Storage alone: another
      // tab may be running the production build on the same origin.
      void unregisterAllServiceWorkers();
      return;
    }

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        if (reg.waiting) setWaiting(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              setWaiting(worker);
            }
          });
        });
      })
      .catch(() => undefined);

    const onController = () => setWaiting(null);
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onController);
    };
  }, []);

  async function refresh() {
    if (isQuickAddDirty()) return;
    const worker = waiting;
    if (!worker) return;
    setDismissed(false);
    // Wait for the new worker to take control before reloading, otherwise the
    // old worker serves the page again and the banner reappears.
    await new Promise<void>((resolve) => {
      const onChange = () => {
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          onChange,
        );
        resolve();
      };
      navigator.serviceWorker.addEventListener("controllerchange", onChange);
      worker.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(resolve, 3000);
    });
    window.location.reload();
  }

  if (shouldSkipServiceWorker() || !waiting || dismissed) return null;

  return (
    <div
      className="fixed left-0 right-0 top-0 z-[60] border-b border-primary/20 bg-card/90 px-4 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] text-sm shadow-premium backdrop-blur-md"
      style={{ animation: "db-fade-up 0.45s cubic-bezier(0.22, 1, 0.36, 1) both" }}
      role="status"
      data-testid="sw-update-banner"
    >
      <div className="flex w-full flex-wrap items-center justify-between gap-2 px-4 md:px-8 lg:px-10">
        <span className="font-medium text-foreground">
          <span className="text-primary">●</span> Update ready
        </span>
        <div className="flex gap-2">
          <Button type="button" size="sm" onClick={() => void refresh()}>
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setDismissed(true)}
          >
            Later
          </Button>
        </div>
      </div>
    </div>
  );
}