const SONAR_BASE_URLS = {
  eu: "https://sonarcloud.io",
  us: "https://sonarqube.cloud",
};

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
