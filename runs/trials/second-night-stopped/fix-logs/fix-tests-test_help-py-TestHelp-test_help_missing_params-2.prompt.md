# Fix flaky test: tests/test_help.py::TestHelp::test_help_missing_params

## Failure
Test: `tests/test_help.py::TestHelp::test_help_missing_params`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_register_simple_commands`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso2/state/work/night-20261223-b/worktrees/tests-test_help-py-TestHelp-test_help_missing_params' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso2/state/work/night-20261223-b/worktrees/tests-test_help-py-TestHelp-test_help_missing_params' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso2/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_register_simple_commands' 'tests/test_help.py::TestHelp::test_help_missing_params'
```

## Previous attempt feedback
Verification failed: Run 48 (reproducing order) failed

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The polluter test `test_register_simple_commands` modifies a class-level attribute `CLICommandParser.error` by assigning it to a `VerifyError` mock object (line 44: `CLICommandParser.error = VerifyError(self,)`). This modifies global state at the class level, not at the instance level. The test's tearDown only closes the IO stream and doesn't restore the `CLICommandParser.error` attribute to its original value. When the victim test `test_help_missing_params` runs afterward, it expects the normal argparse error handling behavior (which raises SystemExit), but instead gets the mocked VerifyError object which doesn't properly raise exceptions, causing the test to fail.
- **Confidence**: high
- **Suggested fix**: Add tearDown or cleanup in test_parser.py to restore CLICommandParser.error to its original value. The test should save the original error handler before modifying it and restore it in tearDown:

```python
def setUp(self):
    self.io = StringIO()
    self.mock_ctx = MockContext()
    self._original_error = CLICommandParser.error

def tearDown(self):
    self.io.close()
    CLICommandParser.error = self._original_error
```

Alternatively, restore it immediately after the assertion in each test that modifies it.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
