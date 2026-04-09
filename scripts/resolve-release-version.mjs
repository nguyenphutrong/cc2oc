import { execFileSync } from "node:child_process";

function parseArgs(argv) {
  const result = {};
  for (let index = 2; index < argv.length; index += 2) {
    const key = argv[index];
    const value = argv[index + 1];
    if (!key?.startsWith("--") || !value) {
      throw new Error(
        "Usage: node scripts/resolve-release-version.mjs --tag <tag> | --bump <patch|minor|major>",
      );
    }
    result[key.slice(2)] = value;
  }
  return result;
}

function parseVersion(input) {
  const match = input.match(/^(?:v)?(\d+)\.(\d+)\.(\d+)$/);
  if (!match) {
    throw new Error(`Invalid version input: ${input}`);
  }
  return match.slice(1).map((value) => Number(value));
}

function bumpVersion(version, releaseType) {
  const [major, minor, patch] = version;
  switch (releaseType) {
    case "major":
      return `${major + 1}.0.0`;
    case "minor":
      return `${major}.${minor + 1}.0`;
    case "patch":
      return `${major}.${minor}.${patch + 1}`;
    default:
      throw new Error(`Unsupported release type: ${releaseType}`);
  }
}

function getLatestTagVersion() {
  const output = execFileSync("git", ["tag", "--list", "v*", "--sort=-version:refname"], {
    encoding: "utf8",
  }).trim();
  const latestTag = output.split("\n").find(Boolean);
  return latestTag ? parseVersion(latestTag) : [0, 0, 0];
}

const args = parseArgs(process.argv);

if (args.tag) {
  const [major, minor, patch] = parseVersion(args.tag);
  process.stdout.write(`${major}.${minor}.${patch}`);
  process.exit(0);
}

if (args.bump) {
  process.stdout.write(bumpVersion(getLatestTagVersion(), args.bump));
  process.exit(0);
}

throw new Error("Either --tag or --bump is required");
