import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.ts";
import { openStore } from ".//state/store.ts";
import { NightLog } from "./log/night-log.ts";
import { runNight } from "./workflow/night.ts";
import * as path from "node:path";
import { useNightTmpDir } from "./night-tmp.ts";

// Load .env file for provider keys (never print values)
try {
  process.loadEnvFile?.();
} catch {
  // .env may not exist; that's okay
}

function parseArgs(argv: string[]) {
  const args: any = { target: undefined, nightId: undefined, hours: 6, maxRounds: 30, maxFixes: 3 };
  for(let i = 0; i < argv.length; ++i) {
    if(argv[i] === "--target") args.target = argv[++i];
    else if(argv[i] === "--night-id") args.nightId = argv[++i];
    else if(argv[i] === "--hours") args.hours = Number(argv[++i]);
    else if(argv[i] === "--max-rounds") args.maxRounds = Number(argv[++i]);
    else if(argv[i] === "--max-fixes") args.maxFixes = Number(argv[++i]);
  }
  return args;
}

async function main() {
  const argv = process.argv.slice(2);
  if(argv[0] !== "night") {
    console.error("Only 'night' command is supported.");
    process.exit(1);
  }
  const { target, nightId, hours, maxRounds, maxFixes } = parseArgs(argv.slice(1));
  const config = loadConfig();
  const targets = config.targets ?? {};
  if(!target || !targets[target]) {
    console.error(`Unknown or missing target: ${target}`);
    process.exit(1);
  }
  const todayId = () => {
    const dt = new Date();
    return `night-${dt.getFullYear()}${(dt.getMonth()+1).toString().padStart(2,"0")}${dt.getDate().toString().padStart(2, "0")}`;
  };
  const resolvedNightId = nightId || todayId();
  const stateDir = config.paths.stateDir;
  const dbPath = path.join(stateDir, "flakewarden.db");
  const runsDir = path.resolve(config.paths.runsDir);
  // Absolute: pytest runs inside the target repo and writes its report here.
  const workDir = path.resolve(stateDir, "work", resolvedNightId);
  const selected = targets[target];
  const python = selected.python ?? "python3";
  useNightTmpDir(resolvedNightId);
  const store = openStore(dbPath);
  const log = new NightLog({ runsDir, nightId: resolvedNightId, store });
  // State is already durable, so a signal only needs to be recorded.
  process.on("SIGINT", () => { log.log("night", "stopping (SIGINT)"); process.exit(130); });
  process.on("SIGTERM", () => { log.log("night", "stopping (SIGTERM)"); process.exit(143); });
  try {
    const result = await runNight({
      store,
      log,
      target: {
        repoDir: path.resolve(selected.repoDir),
        // A bare command name is looked up on PATH; a path is resolved from here.
        python: python.includes(path.sep) ? path.resolve(python) : python,
        pytestArgs: selected.pytestArgs ?? [],
        timeoutSec: selected.timeoutSec ?? 600,
        loadWorkers: selected.loadWorkers ?? 0,
      },
      nightId: resolvedNightId,
      hours,
      maxRounds,
      maxFixes,
      workDir,
      runsDir,
      config,
    });
    console.log(`night finished: ${resolvedNightId} ${result.status}`);
    if (result.status !== "succeeded") process.exitCode = 1;
  } finally {
    store.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
