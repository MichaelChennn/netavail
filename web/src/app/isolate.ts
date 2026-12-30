// The page is isolated by a Service Worker (public/sw.js), for a clock that steps by 5 µs.
// It takes effect from the next load on, so the first visit loads the page twice.

/// When the page last loaded itself again, so that one that did not help is not tried at once again.
/// Removing it is not enough: an isolated page may have another session storage.
const TRIED = "netavail.isolating";
const TRIED_MS = 10_000;
/// A browser that takes longer than this goes on with the coarse clock
const WAIT_MS = 3000;

export type Env = {
  isolated: boolean;
  /// None on http, or when the browser has them turned off
  workers?: { register(url: string): Promise<unknown>; ready: Promise<unknown> };
  session: () => Pick<Storage, "getItem" | "setItem" | "removeItem">;
  reload(): void;
};

const browser = (): Env => ({
  isolated: globalThis.crossOriginIsolated === true,
  workers: navigator.serviceWorker,
  session: () => sessionStorage,
  reload: () => location.reload(),
});

/// Whether the page is about to load again; if not, it goes on as it is, isolated or not
export async function isolate(env = browser()): Promise<boolean> {
  try {
    const session = env.session();
    if (env.isolated) session.removeItem(TRIED);
    if (env.isolated || !env.workers || Date.now() - Number(session.getItem(TRIED)) < TRIED_MS) return false;
    await env.workers.register(`${import.meta.env.BASE_URL}sw.js`);
    const late = new Promise((_, reject) => setTimeout(() => reject(new Error("The Service Worker did not start")), WAIT_MS));
    await Promise.race([env.workers.ready, late]);
    session.setItem(TRIED, String(Date.now()));
    env.reload();
    return true;
  } catch (e) {
    console.warn("Times are only exact to 0.1 ms:", e);
    return false;
  }
}
