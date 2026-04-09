import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const version = process.argv[2];

if (!version) {
  throw new Error("Usage: node scripts/create-release-manifest.mjs <version>");
}

if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`Invalid semver version: ${version}`);
}

const rootDirectory = process.cwd();
const distDirectory = join(rootDirectory, "dist");
const packageJsonPath = join(rootDirectory, "package.json");
const readmePath = join(rootDirectory, "README.md");
const licensePath = join(rootDirectory, "LICENSE");

const rootPackage = JSON.parse(await readFile(packageJsonPath, "utf8"));

const releasePackage = {
  name: rootPackage.name,
  version,
  description: rootPackage.description,
  author: rootPackage.author,
  license: rootPackage.license,
  type: rootPackage.type,
  main: "./index.js",
  types: "./index.d.ts",
  exports: {
    ".": {
      import: "./index.js",
      types: "./index.d.ts",
    },
  },
  sideEffects: rootPackage.sideEffects,
  keywords: rootPackage.keywords,
  engines: rootPackage.engines,
  repository: rootPackage.repository,
  bugs: rootPackage.bugs,
  homepage: rootPackage.homepage,
  publishConfig: {
    access: "public",
  },
  dependencies: rootPackage.dependencies,
};

await mkdir(distDirectory, { recursive: true });
await writeFile(
  join(distDirectory, "package.json"),
  `${JSON.stringify(releasePackage, null, 2)}\n`,
);
await copyFile(readmePath, join(distDirectory, "README.md"));
await copyFile(licensePath, join(distDirectory, "LICENSE"));
