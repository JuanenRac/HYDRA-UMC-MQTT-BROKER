// =============================================================================
// HYDRA-UMC MQTT BROKER - tests/hash-password-cli.test.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
//
// The command that writes the hashed form of a password: it takes the password from the environment (the standard input is not touched here), refuses one that is too short
// with one line and exit code 1, and prints a value the broker can read back. The script runs in this process, with the exit and the output replaced.
// =============================================================================

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isHashedPassword, parseHashedPassword, passwordMatches } from "../src/auth.js";

class ExitSignal extends Error {
  constructor(readonly code: number | undefined) {
    super(`exit ${code}`);
  }
}

let saved: string | undefined;
let printed: string[];
let errors: string[];

beforeEach(() => {
  saved = process.env.MQTT_PASSWORD_TO_HASH;
  printed = [];
  errors = [];
  vi.resetModules();
  vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    printed.push(args.map(String).join(" "));
  });
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  });
  vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
    throw new ExitSignal(code);
  }) as never);
});

afterEach(() => {
  if (saved === undefined) delete process.env.MQTT_PASSWORD_TO_HASH;
  else process.env.MQTT_PASSWORD_TO_HASH = saved;
  vi.restoreAllMocks();
});

describe("hash-password", () => {
  it("prints a hashed form of the password from the environment that the broker accepts", async () => {
    process.env.MQTT_PASSWORD_TO_HASH = "a-long-enough-password";
    await import("../src/hash-password.js");
    expect(errors).toEqual([]);
    expect(printed).toHaveLength(1);
    const stored = printed[0];
    expect(isHashedPassword(stored)).toBe(true);
    expect(parseHashedPassword(stored)).not.toBeNull();
    expect(stored).not.toContain("a-long-enough-password");
    expect(await passwordMatches(stored, Buffer.from("a-long-enough-password"))).toBe(true);
    expect(await passwordMatches(stored, Buffer.from("another-long-password"))).toBe(false);
  });

  it("refuses a password shorter than twelve characters with one line and exit code 1, and prints nothing", async () => {
    process.env.MQTT_PASSWORD_TO_HASH = "short-11-ch";
    await expect(import("../src/hash-password.js")).rejects.toMatchObject({ code: 1 });
    expect(printed).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("at least 12 characters");
    expect(errors[0]).not.toContain("short-11-ch");
  });

  it("accepts a password of exactly twelve characters", async () => {
    process.env.MQTT_PASSWORD_TO_HASH = "exactly12chr";
    await import("../src/hash-password.js");
    expect(printed).toHaveLength(1);
    expect(printed[0].startsWith("scrypt$16384$8$1$")).toBe(true);
  });
});
