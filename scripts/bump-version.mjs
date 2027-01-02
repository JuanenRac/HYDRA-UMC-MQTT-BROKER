// =============================================================================
// HYDRA-UMC MQTT BROKER - Version bump: scripts/bump-version.mjs
// Copyright (C) 2026 JuanenRac (Electro Hobby 3D) <electrohobby3d@gmail.com>
// GPL-3.0-or-later - see LICENSE
// =============================================================================
// Runs bump_manifest_version.py, the one place of the versioning rule, so the package and the manifest cannot drift apart.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../bump_manifest_version.py", import.meta.url));
const python = process.platform === "win32" ? "python" : "python3";
const result = spawnSync(python, [script, ...process.argv.slice(2)], { stdio: "inherit" });
process.exit(result.status ?? 1);
