# Fix flaky test: tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired

## Failure
Test: `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_nargs_parameter`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/state/work/night-20261223-full/worktrees/tests-test_deprecation-py-TestArgumentDeprecation-test_deprecate_arguments_execute_expired' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/state/work/night-20261223-full/worktrees/tests-test_deprecation-py-TestArgumentDeprecation-test_deprecate_arguments_execute_expired' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_nargs_parameter' 'tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired'
```

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
