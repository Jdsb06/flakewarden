# Morning Report: rehearsal-1

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack
- **Commit**: 8a3f00f89417fa870180fdb35f60c43f6ca7f33b
- **Start**: 2026-12-22T18:53:43.105Z
- **Finish**: 2026-12-22T19:38:43.756Z
- **Rounds Run**: 30
- **Tests Seen**: 245
- **Night Branch**: flakewarden/night-rehearsal-1
- **Soak Runs**: 758 full suite runs

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path` | accepted | 20/30 | [48.8%, 80.8%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+12/-4), branch: flakewarden/tests-test_cli_scenarios-py-TestCLIScenarios-test_case_insensitive_command_path-2, reviewer: approve, sonar: OK |
| `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg` | accepted | 17/30 | [39.2%, 72.6%] | ✅ already fixed by the change for `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`, verification: 0/300 failures |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired` | accepted | 16/30 | [36.1%, 69.8%] | ✅ already fixed by the change for `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`, verification: 0/300 failures |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired` | accepted | 16/30 | [36.1%, 69.8%] | ✅ already fixed by the change for `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`, verification: 0/300 failures |
| `tests/test_help.py::TestHelp::test_help_extra_params` | accepted | 16/30 | [36.1%, 69.8%] | ✅ already fixed by the change for `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`, verification: 0/300 failures |
| `tests/test_help.py::TestHelp::test_help_missing_params` | accepted | 16/30 | [36.1%, 69.8%] | ✅ already fixed by the change for `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`, verification: 0/300 failures |

## Soak until morning

Runs in which a fixed test failed: 0 of 758 (95% upper bound on the failure rate: 0.0040).

**Fixed tonight but seen failing**: none

**Known flaky, not fixed**: none

**New failures the Scout never saw**: none
