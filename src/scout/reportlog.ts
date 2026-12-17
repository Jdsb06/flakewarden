export interface TestOutcome {
  nodeId: string;
  outcome: "passed" | "failed" | "error" | "skipped";
  durationSec: number;
  message?: string;
}

interface TestReportItem {
  $report_type: string;
  nodeid: string;
  when: "setup" | "call" | "teardown";
  outcome: "passed" | "failed" | "skipped";
  duration: number;
  longrepr?: any;
  wasxfail?: any;
}

function extractMessage(longrepr: any): string | undefined {
  if (longrepr === null || longrepr === undefined) return undefined;
  let str: string;
  if (typeof longrepr === "string") {
    str = longrepr;
  } else if (typeof longrepr === "object") {
    if (typeof longrepr.reprcrash === "object" && longrepr.reprcrash !== null && typeof longrepr.reprcrash.message === "string") {
      str = longrepr.reprcrash.message;
    } else {
      str = JSON.stringify(longrepr);
    }
  } else {
    str = String(longrepr);
  }
  return str.slice(0, 500);
}

export function parseReportLog(jsonl: string): TestOutcome[] {
  const lines = jsonl.split(/\r?\n/);
  const reportsByNodeId = new Map<string, TestReportItem[]>();
  const firstSeen: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const trimmed = lines[i].trim();
    if (trimmed === "") continue;

    let obj: any;
    try {
      obj = JSON.parse(trimmed);
    } catch (err: any) {
      throw new Error(`Invalid JSON on line ${lineNum}: ${err.message}`);
    }

    if (obj && obj.$report_type === "TestReport") {
      const item = obj as TestReportItem;
      if (!reportsByNodeId.has(item.nodeid)) {
        reportsByNodeId.set(item.nodeid, []);
        firstSeen.push(item.nodeid);
      }
      reportsByNodeId.get(item.nodeid)!.push(item);
    }
  }

  const results: TestOutcome[] = [];

  for (const nodeId of firstSeen) {
    const reports = reportsByNodeId.get(nodeId)!;
    let totalDuration = 0;
    let finalOutcome: "passed" | "failed" | "error" | "skipped" = "passed";
    let message: string | undefined = undefined;

    let hasError = false;
    let errorReport: TestReportItem | undefined;
    let hasFailed = false;
    let failedReport: TestReportItem | undefined;
    let hasSkipped = false;

    for (const rep of reports) {
      totalDuration += rep.duration || 0;

      if (rep.wasxfail) {
        hasSkipped = true;
      } else if (rep.outcome === "failed") {
        if (rep.when === "setup" || rep.when === "teardown") {
          if (!hasError) {
            hasError = true;
            errorReport = rep;
          }
        } else if (rep.when === "call") {
          if (!hasFailed) {
            hasFailed = true;
            failedReport = rep;
          }
        }
      } else if (rep.outcome === "skipped") {
        hasSkipped = true;
      }
    }

    if (hasError) {
      finalOutcome = "error";
      message = extractMessage(errorReport?.longrepr);
    } else if (hasFailed) {
      finalOutcome = "failed";
      message = extractMessage(failedReport?.longrepr);
    } else if (hasSkipped) {
      finalOutcome = "skipped";
    } else {
      finalOutcome = "passed";
    }

    results.push({
      nodeId,
      outcome: finalOutcome,
      durationSec: totalDuration,
      ...(message !== undefined ? { message } : {}),
    });
  }

  return results;
}
