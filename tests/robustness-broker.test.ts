// =============================================================================
// HYDRA-UMC MQTT BROKER - tests/robustness-broker.test.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
//
// The packet limit before the login, the pause after failed logins and the retained safety topics kept across a restart, against a real broker.
// =============================================================================

import { connect, type AddressInfo, type Socket } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import mqtt, { type MqttClient } from "mqtt";
import { buildBroker, closeBroker } from "../src/server.js";
import { packetSizeGuard } from "../src/packetLimit.js";
import { LoginThrottle } from "../src/loginThrottle.js";
import { RetainedStore } from "../src/retainedStore.js";

let port = 0;
let built: Awaited<ReturnType<typeof buildBroker>> | undefined;
const clients: MqttClient[] = [];
const sockets: Socket[] = [];
const folders: string[] = [];

afterEach(async () => {
  sockets.splice(0).forEach((s) => s.destroy());
  await Promise.all(clients.splice(0).map((c) => new Promise<void>((resolve) => c.end(true, {}, () => resolve()))));
  if (built) await closeBroker(built);
  built = undefined;
  folders.splice(0).forEach((f) => rmSync(f, { recursive: true, force: true }));
});

/** A broker on a port the system chooses, once it listens. */
async function start(options: Parameters<typeof buildBroker>[1] = {}) {
  const broker = await buildBroker(0, options);
  if (!broker.server.listening) await new Promise<void>((resolve) => broker.server.once("listening", () => resolve()));
  port = (broker.server.address() as AddressInfo).port;
  return broker;
}

function client(options: mqtt.IClientOptions = {}): Promise<MqttClient> {
  return new Promise((resolve, reject) => {
    const c = mqtt.connect(`mqtt://127.0.0.1:${port}`, { connectTimeout: 5000, reconnectPeriod: 0, ...options });
    clients.push(c);
    c.once("connect", () => resolve(c));
    c.once("error", reject);
  });
}

describe("packet size limit", () => {
  it("reads headers split across chunks and refuses the length before the body arrives", () => {
    const accept = packetSizeGuard(200);
    expect(accept(Uint8Array.from([0x30, 0x02, 1, 2, 0x30]))).toBe(true);
    expect(accept(Uint8Array.from([0x80]))).toBe(true);
    expect(accept(Uint8Array.from([0x02]))).toBe(false); // 256 bytes announced
    expect(packetSizeGuard(10 ** 9)(Uint8Array.from([0x30, 0xff, 0xff, 0xff, 0xff]))).toBe(false);
  });

  it("closes a connection that announces a huge packet without logging in", async () => {
    built = await start();
    const socket = connect(port, "127.0.0.1");
    sockets.push(socket);
    const closed = new Promise<boolean>((resolve) => {
      socket.once("close", () => resolve(true));
      setTimeout(() => resolve(false), 3000);
    });
    socket.on("error", () => undefined);
    socket.write(Uint8Array.from([0x10, 0xff, 0xff, 0x7f])); // CONNECT of 2 MiB
    expect(await closed).toBe(true);
    const ordinary = await client(); // a normal client is not affected
    expect(ordinary.connected).toBe(true);
  });
});

describe("failed logins", () => {
  it("pauses a key after the allowed failures and doubles the pause", () => {
    let now = 0;
    const throttle = new LoginThrottle(2, () => now);
    throttle.failed("a");
    expect(throttle.blocked("a")).toBe(false);
    throttle.failed("a");
    expect(throttle.blocked("a")).toBe(true);
    now = 1000;
    expect(throttle.blocked("a")).toBe(false);
    throttle.failed("a");
    now = 2999;
    expect(throttle.blocked("a")).toBe(true);
    expect(throttle.blocked("b")).toBe(false);
    throttle.succeeded("a");
    expect(throttle.blocked("a")).toBe(false);
  });

  it("refuses even the right password during the pause, and counts the failures", async () => {
    built = await start({ credentials: [{ username: "u", password: "right-password-of-some-length", clientIdPrefix: "c" }], loginMaxFailures: 2 });
    for (let i = 0; i < 2; i += 1) await expect(client({ clientId: "c1", username: "u", password: "wrong" })).rejects.toThrow();
    await expect(client({ clientId: "c1", username: "u", password: "right-password-of-some-length" })).rejects.toThrow();
    expect(built.metrics.snapshot().authFailuresTotal).toBe(3);
  });
});

describe("retained safety topics on disk", () => {
  it("hands the retained stop to a subscriber after a restart, and forgets it once cleared", async () => {
    const folder = mkdtempSync(join(tmpdir(), "mqtt-retained-"));
    folders.push(folder);
    const file = join(folder, "retained.json");
    built = await start({ retainedStateFile: file });
    const first = await client();
    await first.publishAsync("hydra/swarm/safety/stop", "on", { qos: 1, retain: true });
    await first.publishAsync("hydra/robots/a/status", "x", { qos: 1, retain: true });
    await first.endAsync(true);
    await closeBroker(built);

    built = await start({ retainedStateFile: file });
    const second = await client();
    const seen: string[] = [];
    second.on("message", (topic, payload) => seen.push(`${topic}=${payload.toString()}`));
    await second.subscribeAsync("hydra/#");
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(seen).toEqual(["hydra/swarm/safety/stop=on"]);
    await second.publishAsync("hydra/swarm/safety/stop", "", { qos: 1, retain: true });
    await expect.poll(() => new RetainedStore(file).entries()).toEqual([]);
  });

  it("starts empty, and says so, when the file is damaged", () => {
    const folder = mkdtempSync(join(tmpdir(), "mqtt-retained-"));
    folders.push(folder);
    const file = join(folder, "retained.json");
    writeFileSync(file, "{broken");
    const messages: string[] = [];
    expect(new RetainedStore(file, (m) => messages.push(m)).entries()).toEqual([]);
    expect(messages[0]).toContain("cannot be read");
  });
});
