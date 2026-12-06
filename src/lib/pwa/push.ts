import { createClient } from "@/lib/supabase/client";

export type PushRegisterResult =
  | { ok: true }
  | {
      ok: false;
      reason: "unsupported" | "no_key" | "denied" | "not_ready" | "error";
      message: string;
    };

const UNSUPPORTED =
  "Push is unavailable in this browser. In-app reminders stay on.";

function urlBase64ToArrayBuffer(base64String: string): ArrayBuffer {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return buffer;
}

/**
 * Subscribes this device to Web Push and stores the subscription while
 * reminders are enabled. Delivery also needs server-side VAPID keys; without a
 * public key the settings screen reports that push is off and the in-app inbox
 * remains the fallback.
 */
export async function registerPush(options?: {
  permission?: NotificationPermission | "unsupported";
}): Promise<PushRegisterResult> {
  if (
    typeof window === "undefined" ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return { ok: false, reason: "unsupported", message: UNSUPPORTED };
  }

  const permission =
    options?.permission ??
    ("Notification" in window ? Notification.permission : "unsupported");
  if (permission === "unsupported") {
    return { ok: false, reason: "unsupported", message: UNSUPPORTED };
  }
  if (permission !== "granted") {
    return {
      ok: false,
      reason: "denied",
      message: "Push permission was not granted. In-app reminders stay on.",
    };
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!publicKey) {
    return {
      ok: false,
      reason: "no_key",
      message:
        "Push needs NEXT_PUBLIC_VAPID_PUBLIC_KEY. In-app reminders stay on.",
    };
  }

  let registration: ServiceWorkerRegistration | null =
    (await navigator.serviceWorker.getRegistration()) ?? null;
  if (!registration) {
    registration = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 4000)),
    ]);
  }
  if (!registration) {
    return {
      ok: false,
      reason: "not_ready",
      message: "Push starts after the app shell is active. In-app reminders stay on.",
    };
  }

  try {
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ??
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToArrayBuffer(publicKey),
      }));
    const json = subscription.toJSON();
    const endpoint = json.endpoint;
    const p256dh = json.keys?.p256dh;
    const auth = json.keys?.auth;
    if (!endpoint || !p256dh || !auth) {
      return {
        ok: false,
        reason: "error",
        message: "The push subscription was incomplete. In-app reminders stay on.",
      };
    }

    const supabase = createClient();
    const { data } = await supabase.auth.getUser();
    if (!data.user) {
      return { ok: false, reason: "error", message: "Sign in again to enable push." };
    }

    const { error } = await supabase.from("push_subscriptions").upsert(
      {
        owner_id: data.user.id,
        endpoint,
        p256dh,
        auth,
      },
      { onConflict: "endpoint" },
    );
    if (error) {
      return {
        ok: false,
        reason: "error",
        message: "Could not save the push subscription. In-app reminders stay on.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: "error",
      message: "Could not subscribe to push. In-app reminders stay on.",
    };
  }
}

/** Removes this device's push subscription and its stored endpoint. */
export async function unregisterPush(): Promise<void> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await subscription.unsubscribe();
  } catch {
    // Still remove the server row below.
  }
  const supabase = createClient();
  await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
}
