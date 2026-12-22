# Sponsor integrations

Status per integration is only marked **verified** after it was exercised for real.

| Integration | Role | Status |
|---|---|---|
| Tirion (Sonar) | Builds this project; fixes flaky tests headless | **verified**: 0.5.0.983, headless result-json runs; GLM-5 on Amazon Bedrock, earlier Copilot gpt-4.1 and Gemini |
| Tirion Vortex | SonarQube checks inside each Tirion fix | **not available**: org not entitled to Vortex (paid add-on) |
| SonarQube Cloud | Quality gate on main and on each fix | main: project `Jdsb06_flakewarden`, automatic analysis. Fixes: project `Jdsb06_flakewarden-knack`, analysed with `@sonar/scan` |
| Omega (Future AGI) | Night workflow, checkpoints, Investigator, review agent, memory | **verified**: 1.4.2 workflow runner, `runAgent` + `tool`, `ChatCompletionsCompatibleProvider` against Bedrock, `FileMemoryStore` from `omega-memory` |
| SonarQube MCP server (hosted) | Gives Tirion SonarQube tools | **verified**: added to Tirion as `sonarqube`; a headless run read the gate status and issues |

Notes
- Tirion masks values it finds in the workspace `.env` (including the
  non-secret project key) and refuses to pass masked values to MCP tools in
  headless runs. Non-secret identifiers therefore belong in a committed config
  file, not only in `.env`.
- Local analysis via the MCP server JAR (`analyze_code_snippet`,
  `SONARQUBE_FORCE_LOCAL_ANALYSIS=true`) returned 0 issues even for code with
  obvious smells (bare except, `== None`), so it is not used. Analysis comes
  from SonarQube Cloud: automatic analysis for this repository, the scanner for
  fix worktrees.

## Configuration
All secrets come from `.env` (see `.env.example`); never commit it.

| Variable | Used by |
|---|---|
| `AWS_BEARER_TOKEN_BEDROCK` | Tirion and the review agent (Amazon Bedrock) |
| `SONAR_TOKEN` | scanner and quality-gate checks |

Node and the shell read `.env` slightly differently. Keep each line as plain
`NAME=value`, without `export`.

### Amazon Bedrock on a free-plan AWS account
- Claude models and the `bedrock-runtime` Converse API were refused.
- The OpenAI-compatible endpoint
  `https://bedrock-mantle.us-east-1.api.aws/v1/chat/completions` works.
- In Tirion the profile needs `service = "vllm"`; `openai_compatible` calls
  `/v1/responses`, which these models do not support.
- Omega's `createBedrockProvider` was refused ("Operation not allowed");
  `ChatCompletionsCompatibleProvider` against the endpoint above works.

## References
- Tirion headless: https://www.tirioncode.com/docs/automation/
- Tirion Vortex: https://www.tirioncode.com/docs/vortex/
- Omega docs: https://github.com/future-agi/omega/blob/main/docs/public-docs/index.md
- Omega crash resume: cookbook 39; nightly scheduling: cookbook 41; CLI subagents: cookbook 52
- SonarQube Cloud + GitHub: https://docs.sonarsource.com/sonarqube-cloud/getting-started/github/
