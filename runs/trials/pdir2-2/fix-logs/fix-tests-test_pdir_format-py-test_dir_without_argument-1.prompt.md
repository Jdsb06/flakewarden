# Fix flaky test: tests/test_pdir_format.py::test_dir_without_argument

## Failure
Test: `tests/test_pdir_format.py::test_dir_without_argument`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_user_config.py::test_env_disable_color_even_config_set`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-2/worktrees/tests-test_pdir_format-py-test_dir_without_argument' && PYTHONPATH='/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-2/worktrees/tests-test_pdir_format-py-test_dir_without_argument' '/tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_env_disable_color_even_config_set' 'tests/test_pdir_format.py::test_dir_without_argument'
```

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_dir_without_argument` is missing the `clean_cached_modules` fixture. When `test_env_disable_color_even_config_set` runs before it, that test copies a config file that enables color, sets the PDIR2_NOCOLOR environment variable to "true", and imports pdir. This causes pdir to initialize with color-disabled settings (doc_color, category_color, attribute_color, comma all set to COLOR_DISABLED or plain ','). These globals remain cached in the pdir module even after the test deletes the environment variable. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_dir_without_argument` runs afterwards, it gets the cached pdir module with color-disabled settings instead of the default color-enabled settings, causing the assertion to fail because the output format doesn't contain the expected ANSI color codes.
- **Confidence**: high
- **Suggested fix**: Add the `clean_cached_modules` fixture to the `test_dir_without_argument` test function signature:

```python
def test_dir_without_argument(fake_tty, clean_cached_modules):
    import pdir
    # ... rest of the test
```

This will ensure the pdir module cache is cleared before the test runs, forcing fresh imports with default settings.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
