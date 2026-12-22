# Morning Report: trial-3

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack
- **Commit**: 52f769a135a2c18326e025f510c031c99dfc5f69
- **Start**: 2026-12-22T17:12:59.259Z
- **Finish**: 2026-12-22T17:13:10.398Z
- **Rounds Run**: 9
- **Tests Seen**: 245

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path` | confirmed | 2/9 | [6.3%, 54.7%] | - |
| `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg` | needs-human | 5/9 | [26.7%, 81.1%] | ❌ 2 attempts, needs review |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired` | confirmed | 4/9 | [18.9%, 73.3%] | - |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired` | confirmed | 4/9 | [18.9%, 73.3%] | - |
| `tests/test_help.py::TestHelp::test_help_extra_params` | confirmed | 3/9 | [12.1%, 64.6%] | - |
| `tests/test_help.py::TestHelp::test_help_missing_params` | confirmed | 3/9 | [12.1%, 64.6%] | - |
