export function wilsonInterval(failures: number, runs: number, z = 1.96): {low: number; high: number} {
  if (runs <= 0) throw new RangeError('runs must be > 0');
  if (failures < 0 || failures > runs) throw new RangeError('failures out of bounds');
  const p = failures / runs;
  const denom = 1 + (z**2)/runs;
  const center = (p + (z**2)/(2*runs)) / denom;
  const error = z * Math.sqrt((p*(1-p)+z**2/(4*runs))/runs)/denom;
  return { low: Math.max(0, center - error), high: Math.min(1, center + error)};
}

export function ruleOfThreeUpperBound(runs: number): number {
  if (runs <= 0) throw new RangeError('runs must be > 0');
  return 3 / runs;
}

export function runsNeededForBound(maxFailureRate: number): number {
  if (!(maxFailureRate > 0 && maxFailureRate < 1)) throw new RangeError('rate must be in (0,1)');
  return Math.ceil(3 / maxFailureRate);
}

export function classify(history: Array<"passed"|"failed"|"error"|"skipped">):
  "stable-pass"|"stable-fail"|"flaky"|"insufficient" {
  const filtered = history.filter(r => r !== 'skipped');
  if (filtered.length < 2) return "insufficient";
  const hasPass = filtered.includes("passed");
  const hasFail = filtered.includes("failed") || filtered.includes("error");
  if (hasPass && hasFail) return "flaky";
  if (hasPass) return "stable-pass";
  return "stable-fail";
}
