// =============================================================================
// HYDRA-UMC MQTT BROKER - tests/command-topics-broker.test.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
//
// Reserved and command topics over a real broker and real clients, and what a
// production start lets expire.
// =============================================================================

import { afterEach, describe, expect, it } from "vitest";
import mqtt, { type MqttClient } from "mqtt";
import { type BuildBrokerOptions, buildBroker, closeBroker, loadBrokerOptionsFromEnv } from "../src/server.js";
import { commandEnvelopeProblem, isCommandTopic } from "../src/commands.js";

let built: Awaited<ReturnType<typeof buildBroker>> | undefined;
const clients: MqttClient[] = [];
const PORT = 21931;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(async () => {
  await Promise.all(clients.splice(0).map((c) => new Promise<void>((resolve) => c.end(true, {}, () => resolve()))));
  if (built) await closeBroker(built);
  built = undefined;
});

async function connect(clientId: string): Promise<MqttClient> {
  return new Promise((resolve, reject) => {
    const client = mqtt.connect(`mqtt://127.0.0.1:${PORT}`, { clientId, connectTimeout: 5000, reconnectPeriod: 0 });
    clients.push(client);
    client.once("connect", () => resolve(client));
    client.once("error", reject);
  });
}

async function start(options: BuildBrokerOptions = {}): Promise<void> {
  built = await buildBroker(PORT, options);
}

/** The retained payload a new subscriber gets on `topic`, or null. */
async function retained(topic: string): Promise<string | null> {
  const reader = await connect(`reader-${Math.random().toString(16).slice(2, 8)}`);
  let got: string | null = null;
  reader.on("message", (_t, payload) => (got = payload.toString()));
  await new Promise<void>((resolve) => reader.subscribe(topic, () => resolve()));
  await sleep(300);
  return got;
}

const closed = (client: MqttClient) => new Promise<boolean>((resolve) => {
  client.once("close", () => resolve(true));
  void sleep(1500).then(() => resolve(false));
});

describe("reserved topics", () => {
  it("a publish under $SYS/ cannot disconnect another client, even with the broker's own hook in place", async () => {
    await start({ maxPayloadBytes: 1000 });
    const victim = await connect("victim-client");
    const intruder = await connect("intruder-client");
    const intruderClosed = closed(intruder);
    const victimClosed = closed(victim);
    intruder.publish("$SYS/other-broker/new/clients", "victim-client", { qos: 1 });
    expect(await intruderClosed).toBe(true);
    expect(await victimClosed).toBe(false);
  });
});

describe("retained commands", () => {
  it("are refused, and nobody receives them later", async () => {
    await start();
    const publisher = await connect("publisher");
    const gone = closed(publisher);
    publisher.publish("hydra/bridges/cnc/cmd/cycle_start_resume", "x", { qos: 1, retain: true });
    expect(await gone).toBe(true);
    expect(await retained("hydra/bridges/cnc/cmd/cycle_start_resume")).toBeNull();
  });

  it("can be accepted on purpose, and a state is retained as always", async () => {
    await start({ allowRetainedCommands: true });
    const publisher = await connect("publisher");
    await publisher.publishAsync("hydra/bridges/cnc/cmd/start", "x", { qos: 1, retain: true });
    expect(await retained("hydra/bridges/cnc/cmd/start")).toBe("x");
  });

  it("does not take a result for a command", () => {
    expect(isCommandTopic("hydra/bridges/cnc/cmd/job")).toBe(true);
    expect(isCommandTopic("hydra/swarm/robot_1/cmd/stop")).toBe(true);
    expect(isCommandTopic("hydra/bridges/cnc/cmd/job/result")).toBe(false);
    expect(isCommandTopic("hydra/bridges/cnc/state")).toBe(false);
  });
});

describe("what expires", () => {
  it("keeps the state and drops the command when only commands expire", async () => {
    await start({ retainedTtlMs: 200, retainedTtlCommandsOnly: true, allowRetainedCommands: true });
    const publisher = await connect("publisher");
    await publisher.publishAsync("hydra/bridges/cnc/state", "idle", { qos: 1, retain: true });
    await publisher.publishAsync("hydra/bridges/cnc/cmd/start", "x", { qos: 1, retain: true });
    await sleep(900);
    expect(await retained("hydra/bridges/cnc/state")).toBe("idle");
    expect(await retained("hydra/bridges/cnc/cmd/start")).toBeNull();
  });

  it("a production start with no TTL of its own expires commands only; one that names what to keep does as before", () => {
    const load = (env: Record<string, string>) => {
      const before = { ...process.env };
      Object.assign(process.env, { NODE_ENV: "production", MQTT_ALLOW_ANONYMOUS: "1", MQTT_BIND_HOST: "127.0.0.1", ...env });
      try {
        return loadBrokerOptionsFromEnv();
      } finally {
        process.env = before;
      }
    };
    expect(load({}).retainedTtlCommandsOnly).toBe(true);
    expect(load({ MQTT_RETAINED_TTL_MS: "60000" }).retainedTtlCommandsOnly).toBeUndefined();
    expect(load({ MQTT_RETAINED_TTL_KEEP: "hydra/swarm/" }).retainedTtlCommandsOnly).toBeUndefined();
    expect(load({ MQTT_REQUIRE_COMMAND_ENVELOPE: "yes", MQTT_COMMAND_ENVELOPE_ALL: "yes" }).commandEnvelope?.allCommands).toBe(true);
    expect(load({ MQTT_ALLOW_RETAINED_COMMANDS: "1" }).allowRetainedCommands).toBe(true);
  });
});

describe("the envelope of every command", () => {
  const problem = (verb: string, allCommands: boolean) =>
    commandEnvelopeProblem(`hydra/bridges/cnc/cmd/${verb}`, false, "{}", Date.now(), { allCommands });

  it("asks it of the verbs that move or rearm, and never of a stop or a read", () => {
    for (const verb of ["reset_rearm", "cycle_start_resume", "resume", "start", "job"]) expect(problem(verb, true)).not.toBeNull();
    for (const verb of ["stop", "pause", "feed_hold", "emergency_stop", "safe_stop", "estop", "hold", "cancel", "soft_reset", "status"]) {
      expect(problem(verb, true)).toBeNull();
    }
    expect(problem("reset_rearm", false)).toBeNull();
    expect(problem("job", false)).not.toBeNull();
  });
});
