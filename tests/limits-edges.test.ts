// =============================================================================
// HYDRA-UMC MQTT BROKER - tests/limits-edges.test.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
// =============================================================================
// Deterministic boundary and failure cases of the pure helpers: port parsing,
// the command-envelope time window and its option validation.

import { describe, expect, it } from "vitest";
import {
  commandEnvelopeProblem,
  DEFAULT_COMMAND_MAX_CLOCK_SKEW_MS,
  DEFAULT_COMMAND_MAX_EXPIRES_IN_MS,
  isCommandJobTopic,
  validateCommandEnvelopeOptions,
} from "../src/commands.js";
import { resolveServicePort } from "../src/portConfig.js";

const TOPIC = "hydra/bridges/printer/cmd/job";
const SIG = "a".repeat(64);
const NOW = 1_000_000;

function check(body: Record<string, unknown>, options = {}): string | null {
  return commandEnvelopeProblem(TOPIC, false, JSON.stringify(body), NOW, options);
}

describe("resolveServicePort limits", () => {
  const env = (value: string) => resolveServicePort({ X_PORT: value }, "X_PORT", 9);

  it("accepts the first and the last valid port", () => {
    expect(env("1")).toEqual({ port: 1, source: "specific" });
    expect(env("65535")).toEqual({ port: 65535, source: "specific" });
  });

  it("refuses ports just outside the range", () => {
    expect(env("0").source).toBe("default");
    expect(env("65536").source).toBe("default");
    expect(env("-1").source).toBe("default");
  });

  it("refuses fractions, non-numbers and infinities", () => {
    for (const bad of ["1.5", "NaN", "Infinity", "80 80", "8o"]) expect(env(bad).source, bad).toBe("default");
  });

  it("treats blank as unset and refuses surrounding spaces and line breaks", () => {
    for (const bad of ["", "   ", " 80", "80 ", " 8080 ", "80\n", "\n80", "80\r\n", "80\t"]) {
      expect(env(bad).source, JSON.stringify(bad)).toBe("default");
    }
  });

  it("refuses hexadecimal, octal, binary, exponent and signed forms", () => {
    for (const bad of ["0x50", "0X50", "0o120", "0b1010000", "1e2", "8e1", "+80", "-80", "+0", "80.", ".5", "8_0"]) {
      expect(env(bad).source, bad).toBe("default");
    }
  });

  it("refuses non-ASCII digits and spaces", () => {
    for (const bad of ["８０", "٨٠", "８０８０", "80\u00a0", "\u200b80", "80\u2028"]) {
      expect(env(bad).source, JSON.stringify(bad)).toBe("default");
    }
  });

  it("refuses over-long digit strings and takes plain decimal with leading zeros", () => {
    expect(env("000065536").source).toBe("default");
    expect(env("123456").source).toBe("default");
    expect(env("080").port).toBe(80);
    expect(env("00080").port).toBe(80);
  });

  it("applies the same strictness to the shared PORT", () => {
    for (const bad of ["0x50", "+80", " 80", "80\n"]) {
      expect(resolveServicePort({ PORT: bad }, "X_PORT", 9)).toEqual({ port: 9, source: "default" });
    }
  });

  it("names the variable in the warning when the shared PORT is used", () => {
    const r = resolveServicePort({ PORT: "4000" }, "X_PORT", 9);
    expect(r.warning).toContain("X_PORT");
    expect(r.warning).toContain("PORT=4000");
  });
});

describe("command envelope time window limits", () => {
  const base = { signature: SIG, expires_in_ms: 1000 };

  it("accepts a command issued exactly at the clock skew limit", () => {
    expect(check({ ...base, issued_at_ms: NOW + DEFAULT_COMMAND_MAX_CLOCK_SKEW_MS })).toBeNull();
  });

  it("refuses a command one millisecond past the clock skew limit", () => {
    expect(check({ ...base, issued_at_ms: NOW + DEFAULT_COMMAND_MAX_CLOCK_SKEW_MS + 1 })).toContain("future");
  });

  it("accepts a command on the last millisecond of its life and refuses the next one", () => {
    expect(check({ ...base, issued_at_ms: NOW - 1000 })).toBeNull();
    expect(check({ ...base, issued_at_ms: NOW - 1001 })).toContain("expired");
  });

  it("accepts the longest validity and refuses one millisecond more", () => {
    expect(check({ signature: SIG, issued_at_ms: NOW, expires_in_ms: DEFAULT_COMMAND_MAX_EXPIRES_IN_MS })).toBeNull();
    expect(check({ signature: SIG, issued_at_ms: NOW, expires_in_ms: DEFAULT_COMMAND_MAX_EXPIRES_IN_MS + 1 })).toContain("at most");
  });

  it("honours custom limits", () => {
    const options = { maxClockSkewMs: 0, maxExpiresInMs: 10 };
    expect(check({ signature: SIG, issued_at_ms: NOW, expires_in_ms: 10 }, options)).toBeNull();
    expect(check({ signature: SIG, issued_at_ms: NOW, expires_in_ms: 11 }, options)).toContain("at most 10");
    expect(check({ signature: SIG, issued_at_ms: NOW + 1, expires_in_ms: 10 }, options)).toContain("future");
  });

  it("refuses zero, negative, fractional and unsafe numbers", () => {
    for (const [issued, expires] of [
      [NOW, 0],
      [NOW, -5],
      [NOW, 1.5],
      [-1, 1000],
      [0.5, 1000],
      [Number.MAX_SAFE_INTEGER + 1, 1000],
    ]) {
      expect(check({ signature: SIG, issued_at_ms: issued, expires_in_ms: expires }), `${issued}/${expires}`).toContain("whole numbers");
    }
  });

  it("refuses numbers sent as strings", () => {
    expect(check({ signature: SIG, issued_at_ms: String(NOW), expires_in_ms: "1000" })).toContain("whole numbers");
  });
});

describe("command envelope shape limits", () => {
  const good = { signature: SIG, issued_at_ms: NOW, expires_in_ms: 1000 };

  it("refuses signatures of the wrong length, case or alphabet", () => {
    for (const signature of ["a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64), "", 7]) {
      expect(check({ ...good, signature }), String(signature)).toContain("not signed");
    }
  });

  it("refuses JSON that is not an object", () => {
    for (const raw of ["null", "[]", "42", '"text"', "true", "{broken", ""]) {
      expect(commandEnvelopeProblem(TOPIC, false, raw, NOW, {}), raw).not.toBeNull();
    }
  });

  it("reads a Buffer payload the same way as a string", () => {
    expect(commandEnvelopeProblem(TOPIC, false, Buffer.from(JSON.stringify(good)), NOW, {})).toBeNull();
    expect(commandEnvelopeProblem(TOPIC, false, Buffer.from("{"), NOW, {})).toContain("not JSON");
  });

  it("checks the retained flag before reading the payload", () => {
    expect(commandEnvelopeProblem(TOPIC, true, "{broken", NOW, {})).toContain("retained");
  });

  it("matches only well-formed job topics", () => {
    for (const topic of [
      "hydra/bridges//cmd/job",
      "hydra/bridges/a/b/cmd/job",
      "hydra/bridges/+/cmd/job",
      "hydra/bridges/#/cmd/job",
      "hydra/bridges/x/cmd/job/",
      "/hydra/bridges/x/cmd/job",
      "hydra/bridges/x/cmd/Job",
    ]) {
      expect(isCommandJobTopic(topic), topic).toBe(false);
    }
    expect(isCommandJobTopic("hydra/bridges/x/cmd/job")).toBe(true);
  });

  it("does not judge other topics, even with broken payloads", () => {
    expect(commandEnvelopeProblem("hydra/bridges/x/cmd/other", true, "{", NOW, {})).toBeNull();
  });
});

describe("validateCommandEnvelopeOptions limits", () => {
  it("accepts empty options, zero skew and the smallest expiry", () => {
    expect(() => validateCommandEnvelopeOptions({})).not.toThrow();
    expect(() => validateCommandEnvelopeOptions({ maxClockSkewMs: 0, maxExpiresInMs: 1 })).not.toThrow();
  });

  it("refuses a zero expiry, negatives, fractions and non-finite values", () => {
    expect(() => validateCommandEnvelopeOptions({ maxExpiresInMs: 0 })).toThrow(RangeError);
    expect(() => validateCommandEnvelopeOptions({ maxClockSkewMs: -1 })).toThrow(/maxClockSkewMs/);
    expect(() => validateCommandEnvelopeOptions({ maxExpiresInMs: 1.5 })).toThrow(/maxExpiresInMs/);
    expect(() => validateCommandEnvelopeOptions({ maxClockSkewMs: Number.NaN })).toThrow(RangeError);
    expect(() => validateCommandEnvelopeOptions({ maxExpiresInMs: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });
});
