import * as fs from "node:fs";

interface RawConfig {
  sonar: { organization: string; projectKey: string; region: string };
  omega: { model: string };
  paths: { runsDir: string; stateDir: string };
  fixer?: {
    tirionBin?: string;
    provider?: string;
    model?: string;
    timeoutSec?: number;
    maxAttempts?: number;
  };
  reviewer?: {
    baseUrl?: string;
    apiKeyEnv?: string;
    model?: string;
  };
  investigator?: {
    baseUrl?: string;
    apiKeyEnv?: string;
    model?: string;
  };
  targets?: Record<string, {
    repoDir: string;
    python?: string;
    pytestArgs?: string[];
    timeoutSec?: number;
    loadWorkers?: number;
    sonarProjectKey?: string;
  }>;
}

export interface FlakewardenConfig {
  sonar: { organization: string; projectKey: string; region: "eu" | "us" };
  omega: { model: string };
  paths: { runsDir: string; stateDir: string };
  fixer?: {
    tirionBin?: string;
    provider?: string;
    model?: string;
    timeoutSec?: number;
    maxAttempts?: number;
  };
  reviewer?: {
    baseUrl?: string;
    apiKeyEnv?: string;
    model?: string;
  };
  investigator?: {
    baseUrl?: string;
    apiKeyEnv?: string;
    model?: string;
  };
  targets?: Record<string, {
    repoDir: string;
    python?: string;
    pytestArgs?: string[];
    timeoutSec?: number;
    loadWorkers?: number;
    sonarProjectKey?: string;
  }>;
}

function isNonEmptyString(x: unknown): x is string {
  return typeof x === "string" && x.length > 0;
}

export function loadConfig(path = "flakewarden.config.json"): FlakewardenConfig {
  const rawJson = fs.readFileSync(path, "utf8");
  let parsed: RawConfig;
  try {
    parsed = JSON.parse(rawJson);
  } catch (e) {
    throw new Error("Invalid JSON in config file");
  }
  if (!parsed.sonar) throw new Error("Missing 'sonar' section");
  if (!isNonEmptyString(parsed.sonar.organization)) {
    throw new Error("sonar.organization must be a non-empty string");
  }
  if (!isNonEmptyString(parsed.sonar.projectKey)) {
    throw new Error("sonar.projectKey must be a non-empty string");
  }
  if (!isNonEmptyString(parsed.sonar.region) || !["eu", "us"].includes(parsed.sonar.region)) {
    throw new Error("sonar.region must be 'eu' or 'us'");
  }
  if (!parsed.omega) throw new Error("Missing 'omega' section");
  if (!isNonEmptyString(parsed.omega.model)) {
    throw new Error("omega.model must be a non-empty string");
  }
  if (!parsed.paths) throw new Error("Missing 'paths' section");
  if (!isNonEmptyString(parsed.paths.runsDir)) {
    throw new Error("paths.runsDir must be a non-empty string");
  }
  if (!isNonEmptyString(parsed.paths.stateDir)) {
    throw new Error("paths.stateDir must be a non-empty string");
  }
  return Object.freeze({
    sonar: {
      organization: parsed.sonar.organization,
      projectKey: parsed.sonar.projectKey,
      region: parsed.sonar.region as "eu" | "us",
    },
    omega: { model: parsed.omega.model },
    paths: {
      runsDir: parsed.paths.runsDir,
      stateDir: parsed.paths.stateDir,
    },
    fixer: parsed.fixer
      ? {
          tirionBin: parsed.fixer.tirionBin,
          provider: parsed.fixer.provider,
          model: parsed.fixer.model,
          timeoutSec: parsed.fixer.timeoutSec,
          maxAttempts: parsed.fixer.maxAttempts,
        }
      : undefined,
    reviewer: parsed.reviewer
      ? {
          baseUrl: parsed.reviewer.baseUrl,
          apiKeyEnv: parsed.reviewer.apiKeyEnv,
          model: parsed.reviewer.model,
        }
      : undefined,
    investigator: parsed.investigator
      ? {
          baseUrl: parsed.investigator.baseUrl,
          apiKeyEnv: parsed.investigator.apiKeyEnv,
          model: parsed.investigator.model,
        }
      : undefined,
    targets: parsed.targets || {},
  });
}
