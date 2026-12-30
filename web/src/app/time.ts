// Times as text.

/// The browser's clock steps by 5 µs on an isolated page, by 0.1 ms on any other.
const FINE = globalThis.crossOriginIsolated === true;

/// 35 µs, 1.4 ms, 13 ms, 0.21 s, 12.3 s, 2:05; what the clock cannot tell from 0 is "<5 µs"
export function duration(ms: number, fine = FINE): string {
  if (ms < (fine ? 0.0025 : 0.05)) return fine ? "<5 µs" : "<0.1 ms";
  if (fine && ms < 0.9995) return `${Math.round(ms * 1000)} µs`;
  if (ms < 9.95) return `${ms.toFixed(1)} ms`;
  if (ms < 99.5) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 59.95) return `${s.toFixed(s < 9.995 ? 2 : 1)} s`;
  const whole = Math.round(s);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/// 0:07, for a time that is still running
export function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
