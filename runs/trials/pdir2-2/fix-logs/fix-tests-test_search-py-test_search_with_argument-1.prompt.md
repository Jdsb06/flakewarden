# Fix flaky test: tests/test_search.py::test_search_with_argument

## Failure
Test: `tests/test_search.py::test_search_with_argument`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_user_config.py::test_config_disable_color_tty`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-2/worktrees/tests-test_search-py-test_search_with_argument' && PYTHONPATH='/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-2/worktrees/tests-test_search-py-test_search_with_argument' '/tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_config_disable_color_tty' 'tests/test_search.py::test_search_with_argument'
```

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_search_with_argument` is missing the `clean_cached_modules` fixture. When `test_config_disable_color_tty` runs before it, that test copies a config file that disables color output and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain values. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_search_with_argument` runs afterwards, it gets the cached pdir module with color-disabled settings, causing assertions to fail because the output format doesn't contain the expected ANSI color codes (e.g., `\x1b[0;33m` for yellow, `\x1b[0;36m` for cyan).
- **Confidence**: high
- **Suggested fix**: Add the `clean_cached_modules` fixture to `test_search_with_argument` test. Change the function signature from:\n\n```python\ndef test_search_with_argument(fake_tty):\n```\n\nto:\n\n```python\ndef test_search_with_argument(fake_tty, clean_cached_modules):\n```\n\nThis ensures the pdir module cache is cleared before each test run, preventing color settings from leaking between tests.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
