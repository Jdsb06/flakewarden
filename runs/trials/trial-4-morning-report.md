# Morning Report: trial-4

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack
- **Commit**: 52f769a135a2c18326e025f510c031c99dfc5f69
- **Start**: 2026-12-22T17:17:08.122Z
- **Finish**: 2026-12-22T17:34:23.136Z
- **Rounds Run**: 9
- **Tests Seen**: 245

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path` | confirmed | 5/9 | [26.7%, 81.1%] | - |
| `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg` | confirmed | 3/9 | [12.1%, 64.6%] | - |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired` | accepted | 6/9 | [35.4%, 87.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+9/-2), branch: flakewarden/tests-test_deprecation-py-TestArgumentDeprecation-test_deprecate_arguments_execute_expired |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired` | confirmed | 6/9 | [35.4%, 87.9%] | - |
| `tests/test_help.py::TestHelp::test_help_extra_params` | confirmed | 4/9 | [18.9%, 73.3%] | - |
| `tests/test_help.py::TestHelp::test_help_missing_params` | confirmed | 4/9 | [18.9%, 73.3%] | - |
