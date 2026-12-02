// =============================================================================
// HYDRA-UMC MQTT BROKER - tests/bonjour-publisher.test.ts
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
//
// The adapter between the broker and the `bonjour-service` package: what it passes on to the package for each service, how it waits for the withdrawal and how it destroys the
// instance. The package is replaced by a recorder, so nothing is sent on the network.
// =============================================================================

import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { published: unknown[]; unpublished: number; destroyed: number } = { published: [], unpublished: 0, destroyed: 0 };

vi.mock("bonjour-service", () => {
  class Bonjour {
    publish(service: unknown): void {
      calls.published.push(service);
    }
    unpublishAll(done: () => void): void {
      calls.unpublished += 1;
      done();
    }
    destroy(): void {
      calls.destroyed += 1;
    }
  }
  return { default: Bonjour };
});

import { loadBonjourPublisher } from "../src/discovery.js";

beforeEach(() => {
  calls.published = [];
  calls.unpublished = 0;
  calls.destroyed = 0;
});

describe("the real publisher", () => {
  it("passes each service to the package as a tcp service with its port and text records", async () => {
    const publisher = await loadBonjourPublisher();
    publisher.publish({ name: "cell-2", type: "mqtt", port: 1883, txt: { version: "1.2.3" } });
    expect(calls.published).toEqual([{ name: "cell-2", type: "mqtt", protocol: "tcp", port: 1883, txt: { version: "1.2.3" } }]);
  });

  it("waits for the package to withdraw everything and then resolves", async () => {
    const publisher = await loadBonjourPublisher();
    await publisher.unpublishAll();
    expect(calls.unpublished).toBe(1);
  });

  it("destroys the instance once", async () => {
    const publisher = await loadBonjourPublisher();
    publisher.destroy();
    expect(calls.destroyed).toBe(1);
  });
});
