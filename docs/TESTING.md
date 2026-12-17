# Testing and verification

No tests exist yet. This file records only results that were actually run.

## Planned
- Unit: flake statistics, order-bisection, diff policy checker, checkpoint store.
- Integration: Scout against a fixture repo with known flaky tests; Tirion
  supervisor with a stubbed CLI; SonarQube gate client against the real API.
- End-to-end: one real flake from detection to merged fix on the target fork.
- Failure/recovery: kill -9 at each workflow step and resume (pull-the-plug);
  Tirion timeout; Tirion produces a cheating fix (must be rejected); Sonar gate
  fails (must not merge); model API errors and rate limits.

## Results
_None yet._
