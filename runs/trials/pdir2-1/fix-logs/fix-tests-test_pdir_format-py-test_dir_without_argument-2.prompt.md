# Fix flaky test: tests/test_pdir_format.py::test_dir_without_argument

## Failure
Test: `tests/test_pdir_format.py::test_dir_without_argument`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_user_config.py::test_uniform_color`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-1/worktrees/tests-test_pdir_format-py-test_dir_without_argument' && PYTHONPATH='/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-1/worktrees/tests-test_pdir_format-py-test_dir_without_argument' '/tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_uniform_color' 'tests/test_pdir_format.py::test_dir_without_argument'
```

## Previous attempt feedback
Verification failed: Removed test function without replacement

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_dir_without_argument` is missing the `clean_cached_modules` fixture. When `test_uniform_color` runs before it, that test copies a custom config file and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) based on that config. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_dir_without_argument` runs, it gets the cached pdir module with the wrong color settings from the polluter test, causing the assertion to fail because the output format uses different color codes than expected.
- **Confidence**: high
- **Suggested fix**: Add the `clean_cached_modules` fixture to `test_dir_without_argument` (and potentially other tests in test_pdir_format.py that don't have it). Change the function signature from:\n\n```python\ndef test_dir_without_argument(fake_tty):\n```\n\nto:\n\n```python\ndef test_dir_without_argument(fake_tty, clean_cached_modules):\n```\n\nThis ensures the pdir module cache is cleared and the default config is used before each test runs.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
