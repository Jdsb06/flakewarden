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
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/state/work/pdir2-plug/worktrees/tests-test_pdir_format-py-test_dir_without_argument' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/state/work/pdir2-plug/worktrees/tests-test_pdir_format-py-test_dir_without_argument' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_env_disable_color_even_config_set' 'tests/test_pdir_format.py::test_dir_without_argument'
```

## Previous attempt feedback
Review rejected: The fix clears module cache using exec() with hardcoded string manipulation, which is a workaround that hides the root cause rather than fixing it; The root cause is shared state (module-level color settings) leaking between tests, but the fix addresses it by forcing module re-import rather than isolating state; Using exec() to manipulate sys.modules is a code smell and fragile approach that doesn't follow Python testing best practices; Proper fix would be to use pytest fixtures with proper scope, module-level setup/teardown, or redesign the configuration handling to avoid module-level mutable state; The comment 'Clear pdir module cache before importing to get fresh color settings' indicates awareness of stale state but doesn't address why state persists across tests

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_env_disable_color_even_config_set` (polluter) sets the `PDIR2_NOCOLOR` environment variable to disable colors and imports `pdir.format`, which causes global color formatting variables (doc_color, category_color, attribute_color, comma) to be initialized with color-disabled values. Even though the polluter test deletes the environment variable at the end, it does NOT use the `clean_cached_modules` fixture to clear the pdir module cache. This causes the color-disabled settings to persist in the module's global state.

When `test_dir_without_argument` (victim) runs afterwards, it imports `pdir` but does NOT use the `clean_cached_modules` fixture, so Python reuses the already-cached pdir modules with their color-disabled settings. The victim test expects colorful output (with ANSI escape codes like `\x1b[0;33m`), but gets plain color-disabled output instead, causing the assertion to fail.
- **Confidence**: low
- **Suggested fix**: Add the `clean_cached_modules` fixture to `test_dir_without_argument`:

```python
def test_dir_without_argument(fake_tty, clean_cached_modules):
    import pdir
    a = 1
    b = 2
    # ... rest of the test
```

This ensures the pdir module cache is cleared before the test runs, forcing a fresh import that will initialize color settings based on the current (unpolluted) environment.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
