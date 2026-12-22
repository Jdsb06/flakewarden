# Fix flaky test: tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path

## Failure
Test: `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_register_simple_commands`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso2/state/work/night-20261223-b/worktrees/tests-test_cli_scenarios-py-TestCLIScenarios-test_case_insensitive_command_path' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso2/state/work/night-20261223-b/worktrees/tests-test_cli_scenarios-py-TestCLIScenarios-test_case_insensitive_command_path' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso2/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_register_simple_commands' 'tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path'
```

## Previous attempt feedback
Verification failed: Shuffled run 44 (seed=44) failed

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: Class-level state mutation: tests/test_parser.py::TestParser::test_register_simple_commands modifies CLICommandParser.error at the class level (line 44: CLICommandParser.error = VerifyError(self)) without restoring it. This class attribute persists across tests, affecting subsequent tests that rely on CLICommandParser.error behavior.
- **Confidence**: low
- **Suggested fix**: Restore CLICommandParser.error to original in tearDown or use try/finally. Example fix for test_register_simple_commands:

def test_register_simple_commands(self):
    # ... existing code ...
    original_error = CLICommandParser.error
    try:
        CLICommandParser.error = VerifyError(self,)
        # ... test code ...
        parser.parse_args('sub-command'.split())
        self.assertTrue(CLICommandParser.error.called)
    finally:
        CLICommandParser.error = original_error

Better: Override setUp/tearDown in TestParser class:

def setUp(self):
    super().setUp()
    self._original_error = CLICommandParser.error

def tearDown(self):
    CLICommandParser.error = self._original_error
    super().tearDown()

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
