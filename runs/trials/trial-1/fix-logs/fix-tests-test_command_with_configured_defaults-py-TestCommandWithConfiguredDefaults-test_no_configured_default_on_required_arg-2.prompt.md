# Fix flaky test: tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg

## Failure
Test: `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_register_simple_commands`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack' && '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_register_simple_commands' 'tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg'
```

## Previous attempt feedback
Fix attempt 1 failed: Tirion exited with code 1

## Rules
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
