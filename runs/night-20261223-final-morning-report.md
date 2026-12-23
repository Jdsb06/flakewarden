# Morning Report: night-20261223-final

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/work/knack
- **Commit**: 52f769a135a2c18326e025f510c031c99dfc5f69
- **Start**: 2026-12-22T21:51:31.113Z
- **Finish**: 2026-12-23T04:21:32.184Z
- **Rounds Run**: 60
- **Tests Seen**: 245
- **Night Branch**: flakewarden/night-night-20261223-final
- **Soak Runs**: 19779 full suite runs
- **Pull request text**: [pull-request.md](./night-20261223-final/pull-request.md)

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path` | accepted | 31/60 | [39.3%, 63.8%] | ✅ already fixed by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`, verification: 0/300 failures |
| `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg` | accepted | 31/60 | [39.3%, 63.8%] | ✅ already fixed by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`, verification: 0/300 failures |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired` | accepted | 34/60 | [44.1%, 68.4%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+13/-9), branch: flakewarden/tests-test_deprecation-py-TestArgumentDeprecation-test_deprecate_arguments_execute_expired-2, reviewer: approve, sonar: OK |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired` | accepted | 34/60 | [44.1%, 68.4%] | ✅ already fixed by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`, verification: 0/300 failures |
| `tests/test_help.py::TestHelp::test_help_extra_params` | accepted | 29/60 | [36.2%, 60.7%] | ✅ already fixed by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`, verification: 0/300 failures |
| `tests/test_help.py::TestHelp::test_help_missing_params` | accepted | 29/60 | [36.2%, 60.7%] | ✅ already fixed by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`, verification: 0/300 failures |

## Why they were flaky

### `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`
- Cured by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`; not investigated separately.

### `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg`
- Cured by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`; not investigated separately.

### `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`
- **Root cause**: The VerifyError class in tests/test_parser.py is defined at module level (line 200-210) and is used by test_nargs_parameter to monkey-patch CLICommandParser.error. The test assigns `CLICommandParser.error = VerifyError(self)` at lines 73 and 79, but never restores the original error method in a tearDown or cleanup. This leaves CLICommandParser.error polluted with the VerifyError instance after the test completes. When test_deprecate_arguments_execute_expired runs afterward, it expects CLICommandParser.error to be the original method (or None), but instead encounters the leftover VerifyError mock from the polluter test, causing unexpected behavior and test failure.
- **Confidence**: low

### `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired`
- Cured by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`; not investigated separately.

### `tests/test_help.py::TestHelp::test_help_extra_params`
- Cured by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`; not investigated separately.

### `tests/test_help.py::TestHelp::test_help_missing_params`
- Cured by the change for `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`; not investigated separately.

## Soak until morning

Runs in which a fixed test failed: 0 of 19779 (95% upper bound on the failure rate: 0.0002).

**Fixed tonight but seen failing**: none

**Known flaky, not fixed**: none

**New failures the Scout never saw**: none
