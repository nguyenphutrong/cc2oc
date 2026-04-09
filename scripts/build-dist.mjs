import { rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const rootDirectory = process.cwd();
const distDirectory = join(rootDirectory, "dist");

await rm(distDirectory, { recursive: true, force: true });

execFileSync("tsc", ["-p", "tsconfig.build.json"], {
  cwd: rootDirectory,
  stdio: "inherit",
});
