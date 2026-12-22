import { readFileSync, existsSync } from 'node:fs';

interface TestReportLine {
  $report_type: string;
  nodeid: string;
  when: 'setup' | 'call' | 'teardown';
  outcome: 'passed' | 'failed' | 'skipped';
}

/**
 * Extract unique node ids of TestReport lines with `when == "call"` or a setup failure,
 * in first-seen order.
 */
export function executionOrder(reportLogJsonl: string): string[] {
  const lines = reportLogJsonl.split(/\r?\n/);
  const seen = new Set<string>();
  const order: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '') continue;

    let obj: unknown;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }

    if (obj && typeof obj === 'object' && (obj as Record<string, unknown>).$report_type === 'TestReport') {
      const item = obj as TestReportLine;
      // Include if call phase or setup failure
      if (item.when === 'call' || (item.when === 'setup' && item.outcome === 'failed')) {
        if (!seen.has(item.nodeid)) {
          seen.add(item.nodeid);
          order.push(item.nodeid);
        }
      }
    }
  }

  return order;
}

/**
 * Delta Debugging Minimizer (Zeller's ddmin algorithm).
 * Returns a 1-minimal subset for which stillFails is true.
 * Maintains original relative order of elements.
 * Budget limits total predicate calls; returns smallest found so far when exceeded.
 */
export async function ddmin(
  candidates: string[],
  stillFails: (subset: string[]) => Promise<boolean>,
  maxTests: number = 60
): Promise<string[]> {
  if (candidates.length === 0) {
    return [];
  }

  // Assert precondition: full set fails
  if (!(await stillFails(candidates))) {
    // Precondition violated; return empty
    return [];
  }

  let best = candidates;
  let n = 2;
  let testsUsed = 1; // one call above

  while (n <= best.length) {
    const subsetSize = Math.floor(best.length / n);
    if (subsetSize === 0) break;

    let found = false;

    // Try complement subsets first (reduce from start/end)
    for (let i = 0; i < n && !found; i++) {
      const start = i * subsetSize;
      const end = start + subsetSize;
      const complement = best.slice(0, start).concat(best.slice(end));

      if (complement.length === 0) continue;

      testsUsed++;
      if (testsUsed > maxTests) {
        return best;
      }

      if (await stillFails(complement)) {
        best = complement;
        n = 2;
        found = true;
        break;
      }
    }

    if (!found) {
      // Try subsets
      for (let i = 0; i < n && !found; i++) {
        const start = i * subsetSize;
        const end = Math.min(start + subsetSize, best.length);
        const subset = best.slice(start, end);

        if (subset.length === 0) continue;

        testsUsed++;
        if (testsUsed > maxTests) {
          return best;
        }

        if (await stillFails(subset)) {
          best = subset;
          n = 2;
          found = true;
          break;
        }
      }
    }

    if (!found) {
      n = Math.min(n * 2, best.length);
    }
  }

  return best;
}
