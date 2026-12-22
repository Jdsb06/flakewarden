# Fix flaky test: tests/test_pdir_format.py::test_pdir_module

## Failure
Test: `tests/test_pdir_format.py::test_pdir_module`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_user_config.py::test_env_disable_color_even_config_set`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/state/work/pdir2-plug/worktrees/tests-test_pdir_format-py-test_pdir_module' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/state/work/pdir2-plug/worktrees/tests-test_pdir_format-py-test_pdir_module' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_env_disable_color_even_config_set' 'tests/test_pdir_format.py::test_pdir_module'
```

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_env_disable_color_even_config_set` (polluter) sets the `PDIR2_NOCOLOR` environment variable to "true" and imports `pdir.format`, which causes global color formatting variables (doc_color, category_color, attribute_color, comma) to be initialized with color-disabled values. Even though the polluter test deletes the `PDIR2_NOCOLOR` environment variable at the end (line 68), it does NOT use the `clean_cached_modules` fixture to clear the pdir module cache. This causes the color-disabled settings to persist in the module's global state.

When `test_pdir_module` (victim) runs afterwards, it imports `pdir` but does NOT use the `clean_cached_modules` fixture, so Python reuses the already-cached pdir modules with their color-disabled settings. The victim test expects colorful output (with ANSI escape codes like `\x1b[0;33m`), but gets plain color-disabled output instead, causing the assertion to fail.
- **Confidence**: low
- **Suggested fix**: Add the `clean_cached_modules` fixture to `test_pdir_module` test function signature. Change line 13 from:

```python
def test_pdir_module(fake_tty):
```

to:

```python
def test_pdir_module(fake_tty, clean_cached_modules):
```

Alternatively (and better), fix the polluter test `test_env_disable_color_even_config_set` by adding the `clean_cached_modules` fixture (which it already has in its signature on line 61) to ensure it properly cleans up the module cache after modifying the environment. The fixture is already in the signature but may not be working correctly.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
