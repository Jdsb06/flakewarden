# Sponsor integrations

Status per integration is only marked **verified** after it was exercised for real.

| Integration | Role | Status |
|---|---|---|
| Tirion (Sonar) | Builds this project; fixes flaky tests headless | **verified**: 0.5.0.983, headless result-json runs with Copilot gpt-4.1 and Gemini |
| Tirion Vortex | SonarQube checks inside each Tirion fix | **blocked**: org not entitled to Vortex (paid add-on); asked organisers |
| SonarQube Cloud | Quality gate on main and on each fix branch | **verified**: token valid, project `Jdsb06_flakewarden`, gate "Sonar way", automatic analysis ran |
| Omega (Future AGI) | Workflow, agents, checkpoints, Tirion supervision | **verified**: library 1.4.2 `runAgent` + `tool` on `google:gemini-3.5-flash` returned the correct tool result. `omega chat` with Gemini fails (sends `prompt_cache_key`, rejected by Gemini): feedback-form item |

| SonarQube MCP server (hosted) | Gives Tirion SonarQube tools (quality gate, issues, rules) | **verified**: added to Tirion as `sonarqube` (`https://api.sonarcloud.io/mcp`, token and org held as protected headers); headless Tirion run read gate status OK and 0 open issues |

Notes
- Tirion masks values it finds in the workspace `.env` (including the
  non-secret project key) and refuses to pass masked values to MCP tools in
  headless runs. Non-secret identifiers therefore belong in a committed config
  file, not only in `.env`.
- Local analysis via the MCP server JAR (`analyze_code_snippet`,
  `SONARQUBE_FORCE_LOCAL_ANALYSIS=true`) returned 0 issues even for code with
  obvious smells (bare except, `== None`), so it is not used. Analysis comes
  from SonarQube Cloud automatic analysis of pushed branches.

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
