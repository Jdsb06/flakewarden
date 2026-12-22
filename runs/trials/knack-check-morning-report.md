# Morning Report: knack-check

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack
- **Commit**: 52f769a135a2c18326e025f510c031c99dfc5f69
- **Start**: 2026-12-22T14:28:58.126Z
- **Finish**: 2026-12-22T14:29:07.244Z
- **Rounds Run**: 9
- **Tests Seen**: 245

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval |
|---|---|---|---|
| `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path` | confirmed | 3/9 | [12.1%, 64.6%] |
| `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg` | confirmed | 7/9 | [45.3%, 93.7%] |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired` | confirmed | 4/9 | [18.9%, 73.3%] |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired` | confirmed | 4/9 | [18.9%, 73.3%] |
| `tests/test_help.py::TestHelp::test_help_extra_params` | confirmed | 6/9 | [35.4%, 87.9%] |
| `tests/test_help.py::TestHelp::test_help_missing_params` | confirmed | 6/9 | [35.4%, 87.9%] |
