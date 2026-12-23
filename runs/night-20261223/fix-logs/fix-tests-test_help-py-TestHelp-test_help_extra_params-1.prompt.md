# Fix flaky test: tests/test_help.py::TestHelp::test_help_extra_params

## Failure
Test: `tests/test_help.py::TestHelp::test_help_extra_params`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_register_simple_commands`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/work/night-20261223/worktrees/tests-test_help-py-TestHelp-test_help_extra_params' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/work/night-20261223/worktrees/tests-test_help-py-TestHelp-test_help_extra_params' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_register_simple_commands' 'tests/test_help.py::TestHelp::test_help_extra_params'
```

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
