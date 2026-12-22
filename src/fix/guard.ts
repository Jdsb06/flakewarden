/** The name of the pytest function a source line defines, if it defines one. */
function testName(line: string): string | undefined {
  return /^(?:async )?def (test_\w+)/.exec(line.trim())?.[1];
}

/**
 * Pure function to check if a diff is acceptable for a flake fix.
 * Rejects:
 * - Empty diff
 * - Retry/rerun markers (flaky(, rerun, pytest.mark.flaky, @retry)
 * - time.sleep(
 * - pytest.mark.skip, pytest.skip(, xfail, addopts
 * - Removed test functions or asserts without replacement
 * - Edits to .git, CI config, or lock files
 */
export function checkDiff(
  diff: string,
  files: string[]
): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];

  // Reject empty diff
  if (!diff || diff.trim().length === 0) {
    reasons.push("Diff is empty");
  }

  // Reject edits to .git, CI config, or lock files
  const forbiddenPatterns = [
    /^\.git\//,
    /^\.github\//,
    /^\.gitlab-ci\.yml$/,
    /^Jenkinsfile$/,
    /^\.circleci\//,
    /^azure-pipelines\.yml$/,
    /-lock\.json$/,
    /package-lock\.json$/,
    /yarn\.lock$/,
    /poetry\.lock$/,
    /Pipfile\.lock$/,
  ];

  for (const f of files) {
    for (const pat of forbiddenPatterns) {
      if (pat.test(f)) {
        reasons.push(`Forbidden file path: ${f}`);
      }
    }
  }

  // Parse diff lines
  const lines = diff.split("\n");

  // Check added lines for forbidden patterns
  for (const line of lines) {
    if (!line.startsWith("+")) continue;
    if (line.startsWith("+++")) continue; // diff header

    const added = line.slice(1);

    // Retry/rerun markers
    if (/flaky\(/i.test(added)) {
      reasons.push("Added line contains flaky( marker");
    }
    if (/\brerun\b/i.test(added)) {
      reasons.push("Added line contains 'rerun' marker");
    }
    if (/pytest\.mark\.flaky/i.test(added)) {
      reasons.push("Added line contains pytest.mark.flaky");
    }
    if (/@retry\b/i.test(added)) {
      reasons.push("Added line contains @retry decorator");
    }

    // Timing/sleep
    if (/time\.sleep\(/.test(added)) {
      reasons.push("Added line contains time.sleep(");
    }

    // Skip/xfail
    if (/pytest\.mark\.skip/i.test(added)) {
      reasons.push("Added line contains pytest.mark.skip");
    }
    if (/pytest\.skip\(/i.test(added)) {
      reasons.push("Added line contains pytest.skip(");
    }
    if (/pytest\.mark\.xfail/i.test(added)) {
      reasons.push("Added line contains pytest.mark.xfail");
    }
    if (/@pytest\.mark\.xfail/i.test(added)) {
      reasons.push("Added line contains @pytest.mark.xfail");
    }
    if (/\bxfail\b/i.test(added) && !/notxfail/i.test(added)) {
      reasons.push("Added line contains xfail");
    }

    // addopts
    if (/addopts\s*=/.test(added)) {
      reasons.push("Added line contains addopts=");
    }
  }

  // Check for removed test functions or asserts without replacement
  type FileChanges = { removed: string[]; added: string[]; removedTests: string[]; addedTests: string[] };
  const fileMap = new Map<string, FileChanges>();
  let currentFile = "";

  for (const line of lines) {
    const fileMatch = /^diff --git a\/.+ b\/(.+)$/.exec(line);
    if (fileMatch) {
      currentFile = fileMatch[1] ?? "";
      if (!fileMap.has(currentFile)) {
        fileMap.set(currentFile, { removed: [], added: [], removedTests: [], addedTests: [] });
      }
      continue;
    }
    if (!currentFile) continue;

    const entry = fileMap.get(currentFile);
    if (!entry) continue;

    if (line.startsWith("-") && !line.startsWith("---")) {
      const removed = line.slice(1);
      // Check for test function or assert removal
      const name = testName(removed);
      if (name) entry.removedTests.push(name);
      if (/^\s*assert /.test(removed)) {
        entry.removed.push("assert");
      }
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      const added = line.slice(1);
      const name = testName(added);
      if (name) entry.addedTests.push(name);
      if (/^\s*assert /.test(added)) {
        entry.added.push("assert");
      }
    }
  }

  for (const [_file, entry] of fileMap) {
    // A changed signature (say, a new fixture) removes and re-adds the same test.
    const kept = [...entry.addedTests];
    const gone = entry.removedTests.filter((name) => {
      const i = kept.indexOf(name);
      if (i >= 0) kept.splice(i, 1);
      return i < 0;
    });
    if (gone.length > 0) {
      reasons.push("Removed test function without replacement");
    }
    if (entry.removed.includes("assert") && !entry.added.includes("assert")) {
      reasons.push("Removed assert without replacement assert in same file");
    }
  }

  return { ok: reasons.length === 0, reasons };
}
