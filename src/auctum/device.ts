/** Keep the screen on during a walk, where the browser allows it. */
export async function acquireScreenWakeLock(): Promise<{ active: boolean; release: () => Promise<void> }> {
  type WakeLockNav = Navigator & { wakeLock: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> } };
  if (typeof navigator === "undefined" || !("wakeLock" in navigator)) {
    return { active: false, release: async () => {} };
  }
  try {
    const sentinel = await (navigator as WakeLockNav).wakeLock.request("screen");
    return {
      active: true,
      release: async () => {
        try {
          await sentinel.release();
        } catch {
          // already released
        }
      },
    };
  } catch {
    return { active: false, release: async () => {} };
  }
}
