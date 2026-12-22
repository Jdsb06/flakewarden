# Fix flaky test: tests/test_help.py::TestHelp::test_help_missing_params

## Failure
Test: `tests/test_help.py::TestHelp::test_help_missing_params`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_required_parameter`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack' && '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_required_parameter' 'tests/test_help.py::TestHelp::test_help_missing_params'
```

## Previous attempt feedback
Fix attempt 1 failed: Tirion exited with code 1

## Rules
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
