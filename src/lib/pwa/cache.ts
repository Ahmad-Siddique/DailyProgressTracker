/**
 * Private PWA cache helpers.
 *
 * Navigation HTML is cached per account on this device. It must be removed
 * whenever the signed-in owner changes, otherwise an offline visit can render
 * the previous account's goals and notes.
 */
export const PRIVATE_CACHE_PREFIX = "dayboard-shell-";

export function isPrivateCacheName(name: string): boolean {
  return name.startsWith(PRIVATE_CACHE_PREFIX);
}

function workerClear(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve();
  }
  const controller = navigator.serviceWorker.controller;
  if (!controller) return Promise.resolve();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(resolve, 1500);
    channel.port1.onmessage = () => {
      window.clearTimeout(timer);
      resolve();
    };
    controller.postMessage({ type: "CLEAR_PRIVATE_CACHES" }, [channel.port2]);
  });
}

/** Delete every shell cache and ask the active worker to do the same. */
export async function clearPrivatePwaCaches(): Promise<string[]> {
  if (typeof caches === "undefined") return [];
  const keys = await caches.keys();
  const privateKeys = keys.filter(isPrivateCacheName);
  await Promise.all(privateKeys.map((key) => caches.delete(key)));
  await workerClear();
  return privateKeys;
}
