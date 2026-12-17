# Flakewarden

An overnight crew of AI agents that hunts flaky tests while you sleep.

Flakewarden reruns a project's test suite all night under shuffled order, seeds
and CPU pressure, finds tests that both pass and fail on the same commit,
diagnoses why they flake (order dependence, timing, shared state), hands each
fix to the [Tirion](https://www.tirioncode.com/docs/) coding agent, and only
accepts a fix when hundreds of reruns and the SonarQube quality gate agree.

Built for the [Night Shift hackathon](https://wemakedevs.org/hackathons/nightshift)
with Tirion (Sonar), SonarQube Cloud and Omega (Future AGI).

> Status: day 1, under construction. Setup and usage instructions will land here
> as the pieces work. See `docs/` for architecture and progress.

## Tools used

- **Tirion** — main coding agent that writes the project and fixes flaky tests.
- **Omega** — agent runtime: durable workflow, agents, supervision of Tirion.
- **SonarQube Cloud** — quality gate on main and on every fix.
- **Claude Code** — architecture, review and test running (secondary tool, as
  allowed by the rules).

## License

MIT
