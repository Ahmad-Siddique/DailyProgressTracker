let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

function isPhoneChat(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(max-width: 767px)").matches
  );
}

/** Call from a tap or key press so the short tick can play later. */
export function primeChatAudio(): void {
  if (!isPhoneChat()) return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
}

/** Small vibration and soft blip on phones when a reply or change lands. */
export function playChatFeedback(
  kind: "done" | "applied",
  enabled: boolean,
): void {
  if (!enabled || !isPhoneChat()) return;
  try {
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate(kind === "applied" ? [10, 35, 14] : 8);
    }
  } catch {
    // Vibration is not supported here.
  }
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
  try {
    const now = ctx.currentTime;
    const length = kind === "applied" ? 0.18 : 0.13;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    if (kind === "applied") {
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.06);
    } else {
      osc.frequency.setValueAtTime(523.25, now);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + length + 0.02);
  } catch {
    // Sound is a nice-to-have; never block the chat for it.
  }
}
