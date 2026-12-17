# Roadmap (times IST)

| Day | Goal | Done when |
|---|---|---|
| Thu Dec 17 | Accounts, installs, repo, SonarQube project, spikes, target repo shortlist | Omega calls Gemini; Tirion headless returns JSON; Sonar API reachable |
| Fri Dec 18 | Scout + flake statistics + SQLite store + checkpointed workflow | kill -9 mid-scan, restart, resumes without redoing finished runs |
| Sat Dec 19 | Diagnostician + Tirion fixer in worktrees under SubagentSupervisor | one real flake diagnosed and a fix branch produced |
| Sun Dec 20 | Verifier gate, SonarQube gate check, PRs, morning report; 2h dry run at night | end-to-end on one flake with evidence |
| Mon Dec 21 | Failure/recovery tests, Sonar gate green on main; **official 6h+ run overnight** | runs/ log covers >= 6h unattended |
| Tue Dec 22 | Fixes from the run; backup 6h run overnight | second log as fallback |
| Wed Dec 23 | Demo video (<= 3 min), docs, submission by evening | submitted well before 23:59 IST |
