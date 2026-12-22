# Fix flaky test: tests/test_pdir_format.py::test_pdir_module

## Failure
Test: `tests/test_pdir_format.py::test_pdir_module`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_user_config.py::test_uniform_color`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-1/worktrees/tests-test_pdir_format-py-test_pdir_module' && PYTHONPATH='/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-1/worktrees/tests-test_pdir_format-py-test_pdir_module' '/tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_uniform_color' 'tests/test_pdir_format.py::test_pdir_module'
```

## Previous attempt feedback
Verification failed: Removed test function without replacement

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_pdir_module` is missing the `clean_cached_modules` fixture. When `test_uniform_color` runs before it, that test copies a custom config file (config_2.ini) that sets uniform-color to white and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) based on that config. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_pdir_module` runs, it gets the cached pdir module with the wrong color settings from the polluter test, causing the assertion to fail because the output format uses different color codes than expected (white instead of the default colors).
- **Confidence**: low
- **Suggested fix**: Add the `clean_cached_modules` fixture to `test_pdir_module` test function parameters. The fixtures should be: `def test_pdir_module(fake_tty, clean_cached_modules):`. This will ensure the module cache is cleared before each test run, preventing cached color settings from previous tests from affecting the test outcomes.

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
