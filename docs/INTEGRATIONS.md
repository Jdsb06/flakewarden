# Sponsor integrations

Status per integration is only marked **verified** after it was exercised for real.

| Integration | Role | Status |
|---|---|---|
| Tirion (Sonar) | Builds this project; fixes flaky tests headless | not yet installed |
| Tirion Vortex | SonarQube checks inside each Tirion fix | not yet configured |
| SonarQube Cloud | Quality gate on main and on each fix branch | account pending |
| Omega (Future AGI) | Workflow, agents, checkpoints, Tirion supervision | CLI 1.4.2 installed, offline echo test passed |

## Configuration
All secrets come from `.env` (see `.env.example`); never commit it.

| Variable | Used by |
|---|---|
| `GEMINI_API_KEY`, `OMEGA_MODEL` | Omega agents (`google:` model prefix) |
| `SONAR_TOKEN`, `SONAR_ORGANIZATION`, `SONAR_PROJECT_KEY`, `SONAR_REGION` | Verifier's quality-gate check (SonarQube Web API) |
| `TIRION_VORTEX_TOKEN`, `TIRION_VORTEX_CLOUD`, `TIRION_VORTEX_ORGANIZATION`, `TIRION_VORTEX_PROJECT` | Tirion Vortex in headless runs |

## References
- Tirion headless: https://www.tirioncode.com/docs/automation/
- Tirion Vortex: https://www.tirioncode.com/docs/vortex/
- Omega docs: https://github.com/future-agi/omega/blob/main/docs/public-docs/index.md
- Omega crash resume: cookbook 39; nightly scheduling: cookbook 41; CLI subagents: cookbook 52
- SonarQube Cloud + GitHub: https://docs.sonarsource.com/sonarqube-cloud/getting-started/github/
