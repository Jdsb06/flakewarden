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
cd '/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-2/worktrees/tests-test_pdir_format-py-test_pdir_module' && PYTHONPATH='/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-2/worktrees/tests-test_pdir_format-py-test_pdir_module' '/tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_env_disable_color_even_config_set' 'tests/test_pdir_format.py::test_pdir_module'
```

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The test `test_pdir_module` is missing the `clean_cached_modules` fixture. When `test_env_disable_color_even_config_set` runs before it, that test sets the `PDIR2_NOCOLOR` environment variable to "true" and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain ','. Although the test deletes the environment variable at the end, the pdir module remains cached with these color-disabled settings. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_pdir_module` runs afterwards, it gets the cached pdir module with color-disabled settings instead of the default color-enabled settings, causing the assertion to fail because the output format doesn't contain the expected ANSI color codes.
- **Confidence**: low
- **Suggested fix**: Add the `clean_cached_modules` fixture to `test_pdir_module` by changing the function signature from: `def test_pdir_module(fake_tty):` to `def test_pdir_module(fake_tty, clean_cached_modules):`

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
