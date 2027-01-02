// =============================================================================
// HYDRA-UMC MQTT BROKER - Pause after repeated failed logins: src/loginThrottle.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
// =============================================================================

/** Failed logins of one address and user name that are answered without a pause. */
export const DEFAULT_LOGIN_MAX_FAILURES = 10;
const FIRST_PAUSE_MS = 1000;
const LONGEST_PAUSE_MS = 60_000;
const FORGET_AFTER_MS = 10 * 60_000;
const MAX_ENTRIES = 4096;

/** Counts the failed logins per key; after `maxFailures` each further one doubles a pause during which the key is refused without looking at the password. */
export class LoginThrottle {
  private readonly entries = new Map<string, { failures: number; last: number; until: number }>();

  constructor(private readonly maxFailures: number = DEFAULT_LOGIN_MAX_FAILURES, private readonly now: () => number = Date.now) {}

  blocked(key: string): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && this.now() < entry.until;
  }

  failed(key: string): void {
    const now = this.now();
    let entry = this.entries.get(key);
    if (!entry || now - entry.last > FORGET_AFTER_MS) entry = { failures: 0, last: now, until: 0 };
    entry.failures += 1;
    entry.last = now;
    if (entry.failures >= this.maxFailures) entry.until = now + Math.min(FIRST_PAUSE_MS * 2 ** (entry.failures - this.maxFailures), LONGEST_PAUSE_MS);
    this.entries.delete(key);
    this.entries.set(key, entry);
    // the oldest goes first, so a flood of made-up names cannot fill the memory
    if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
  }

  succeeded(key: string): void {
    this.entries.delete(key);
  }
}
