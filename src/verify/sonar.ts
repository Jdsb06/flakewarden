import { spawn } from "node:child_process";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const SONAR_BASE_URLS = {
  eu: "https://sonarcloud.io",
  us: "https://sonarqube.cloud",
};

// Resolved from the directory the night is started in, like the config paths.
const DEFAULT_SCANNER_BIN = resolve("work/tools/node_modules/.bin/sonar-scanner-npm");

export interface QualityGateResult {
  status: string;
  conditions?: Array<{
    status: string;
    metricKey: string;
    actualValue?: string;
    symbol?: string;
  }>;
}

export interface FetchQualityGateDeps {
  projectKey: string;
  token: string;
  baseUrl?: string;
  region?: "eu" | "us";
  fetchFn?: (url: string, opts?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
}

/**
 * Fetch SonarQube quality gate status for a project.
 * Uses the /api/qualitygates/project_status endpoint.
 * Never logs the token.
 */
export async function fetchQualityGate(deps: FetchQualityGateDeps): Promise<QualityGateResult> {
  const { projectKey, token, baseUrl, region = "eu", fetchFn } = deps;

  const url = baseUrl ?? SONAR_BASE_URLS[region];
  const endpoint = `${url}/api/qualitygates/project_status?projectKey=${encodeURIComponent(projectKey)}`;

  const fetchImpl =
    fetchFn ??
    (async (u: string, opts?: { headers?: Record<string, string> }) => {
      return fetch(u, { headers: opts?.headers });
    });

  const response = await fetchImpl(endpoint, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!response.ok) {
    return {
      status: "ERROR",
      conditions: [],
    };
  }

  const data = (await response.json()) as {
    projectStatus?: {
      status: string;
      conditions?: Array<{
        status: string;
        metricKey: string;
        actualValue?: string;
        symbol?: string;
      }>;
    };
  };

  return {
    status: data.projectStatus?.status ?? "UNKNOWN",
    conditions: data.projectStatus?.conditions ?? [],
  };
}

export interface AnalyzeFixResult {
  status: "OK" | "ERROR" | "FAILED" | "CANCELED" | "NONE";
  conditions?: QualityGateResult["conditions"];
  issues: Array<{ key: string; message: string; severity: string }>;
}

export interface AnalyzeFixDeps {
  worktreeDir: string;
  projectKey: string;
  organization: string;
  token: string;
  scannerBin?: string;
  version?: string;
  workDir?: string;
  fetchFn?: (url: string, opts?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
  spawnFn?: typeof spawn;
}

/**
 * Run SonarQube scanner on a fix worktree and return quality gate + issues.
 * 1. Run sonar-scanner with the project configuration
 * 2. Wait for the server task to complete
 * 3. Fetch quality gate status and new issues
 *
 * The project must have a baseline analysis of the unfixed code, so "new code" is exactly the fix.
 * A gate that is not OK rejects the attempt.
 */
export async function analyzeFix(deps: AnalyzeFixDeps): Promise<AnalyzeFixResult> {
  const {
    worktreeDir,
    projectKey,
    organization,
    token,
    scannerBin = DEFAULT_SCANNER_BIN,
    version = "fix",
    workDir,
    fetchFn,
    spawnFn = spawn,
  } = deps;

  const effectiveWorkDir = workDir ?? join(worktreeDir, ".scannerwork");

  // Step 1: Run sonar-scanner
  // SONAR_TOKEN is passed via environment (never on command line, never logged)
  const scannerArgs = [
    `-Dsonar.host.url=https://sonarcloud.io`,
    `-Dsonar.organization=${organization}`,
    `-Dsonar.projectKey=${projectKey}`,
    `-Dsonar.sources=.`,
    `-Dsonar.exclusions=.venv/**,.scannerwork/**`,
    `-Dsonar.coverage.exclusions=**/*`,
    `-Dsonar.projectVersion=${version}`,
    `-Dsonar.working.directory=${effectiveWorkDir}`,
  ];

  const scannerResult = await new Promise<{ exitCode: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    const proc = spawnFn(scannerBin, scannerArgs, {
      cwd: worktreeDir,
      env: { ...process.env, SONAR_TOKEN: token },
      stdio: "ignore",
    });
    proc.on("exit", (code, signal) => resolve({ exitCode: code, signal }));
    proc.on("error", () => resolve({ exitCode: 1, signal: null }));
  });

  // Scanner failed
  if (scannerResult.exitCode !== 0) {
    return {
      status: "ERROR",
      issues: [],
    };
  }

  // Step 2: Wait for server task
  const reportTaskPath = join(effectiveWorkDir, "report-task.txt");
  if (!existsSync(reportTaskPath)) {
    return {
      status: "ERROR",
      issues: [],
    };
  }

  let ceTaskUrl: string | undefined;
  try {
    const reportContent = readFileSync(reportTaskPath, "utf-8");
    const match = reportContent.match(/ceTaskUrl=(.+)/);
    if (match) {
      ceTaskUrl = match[1].trim();
    }
  } catch {
    return {
      status: "ERROR",
      issues: [],
    };
  }

  if (!ceTaskUrl) {
    return {
      status: "ERROR",
      issues: [],
    };
  }

  // Poll the task until completion
  const fetchImpl = fetchFn ?? fetch;
  const baseUrl = SONAR_BASE_URLS.eu; // Default to eu for sonarcloud
  const headers = { Authorization: `Bearer ${token}` };

  let taskStatus = "PENDING";
  let analysisId: string | undefined;
  const maxPolls = 300; // ~5 minutes max wait
  for (let i = 0; i < maxPolls; i++) {
    try {
      const taskResp = await fetchImpl(ceTaskUrl, { headers });
      if (taskResp.ok) {
        const taskData = (await taskResp.json()) as { task?: { status?: string; analysisId?: string } };
        taskStatus = taskData.task?.status ?? "PENDING";
        analysisId = taskData.task?.analysisId;
        if (["SUCCESS", "FAILED", "CANCELED"].includes(taskStatus)) {
          break;
        }
      }
    } catch {
      // Continue polling on error
    }
    await new Promise((r) => setTimeout(r, 1000));
  }

  // An unfinished or failed analysis must not read the previous gate result.
  if (taskStatus !== "SUCCESS") {
    return { status: "ERROR", issues: [] };
  }

  // Step 3: Fetch the quality gate status of this analysis
  const gateQuery = analysisId
    ? `analysisId=${encodeURIComponent(analysisId)}`
    : `projectKey=${encodeURIComponent(projectKey)}`;
  const gateEndpoint = `${baseUrl}/api/qualitygates/project_status?${gateQuery}`;
  let gateResult: QualityGateResult = { status: "NONE" };
  try {
    const gateResp = await fetchImpl(gateEndpoint, { headers });
    if (gateResp.ok) {
      const gateData = (await gateResp.json()) as {
        projectStatus?: { status: string; conditions?: QualityGateResult["conditions"] };
      };
      gateResult = {
        status: gateData.projectStatus?.status ?? "NONE",
        conditions: gateData.projectStatus?.conditions,
      };
    }
  } catch {
    return {
      status: "ERROR",
      issues: [],
    };
  }

  // Step 4: Fetch new issues
  const issuesEndpoint = `${baseUrl}/api/issues/search?componentKeys=${encodeURIComponent(projectKey)}&resolved=false&sinceLeakPeriod=true&organization=${encodeURIComponent(organization)}`;
  const issues: Array<{ key: string; message: string; severity: string }> = [];
  try {
    const issuesResp = await fetchImpl(issuesEndpoint, { headers });
    if (issuesResp.ok) {
      const issuesData = (await issuesResp.json()) as {
        issues?: Array<{ key: string; message: string; severity: string }>;
      };
      issues.push(...(issuesData.issues ?? []));
    }
  } catch {
    // Continue without issues on error
  }

  // Map task status to gate status if needed
  let finalStatus: AnalyzeFixResult["status"] = gateResult.status as any;
  return {
    status: finalStatus,
    conditions: gateResult.conditions,
    issues,
  };
}
