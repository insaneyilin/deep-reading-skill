import { defineConfig } from "@playwright/test";
import { mkdtemp } from "node:fs/promises";
import { seedWorkspace } from "./tests/workspace";
import { realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// Only the runner creates a workspace. Workers inherit its exact path.
const temp = realpathSync(tmpdir());
if (process.env.TEST_WORKER_INDEX === undefined) {
  const dir = await mkdtemp(join(temp, "deep-read-e2e-"));
  process.on("exit", () => {
    if (dirname(dir) === temp && realpathSync(dir) === dir)
      rmSync(dir, { recursive: true });
  });
  await seedWorkspace(dir);
  process.env.DEEP_READ_E2E_DIR = dir;
}

const baseURL = "http://127.0.0.1:5228";
export default defineConfig({
  testDir: "./tests",
  testMatch: "workbench.spec.ts",
  workers: 1,
  use: {
    baseURL,
    browserName: "chromium",
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: {
    command: 'uv run --locked server.py "$DEEP_READ_E2E_DIR" --port 5228',
    url: `${baseURL}/api/book`,
    reuseExistingServer: false,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 960 } } },
    {
      name: "mobile",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
});
