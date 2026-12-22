# Morning Report: pdir2-2

- **Target**: /tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2
- **Commit**: f14b57ff6efa72f2fd5ae5ac440cd97dca42efb0
- **Start**: 2026-12-22T20:44:29.883Z
- **Finish**: 2026-12-22T21:05:15.153Z
- **Rounds Run**: 30
- **Tests Seen**: 46
- **Night Branch**: flakewarden/night-pdir2-2
- **Soak Runs**: 0 full suite runs

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_pdir_format.py::test_dir_without_argument` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+2/-1), branch: flakewarden/tests-test_pdir_format-py-test_dir_without_argument-2, reviewer: approve |
| `tests/test_pdir_format.py::test_pdir_module` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_pdir_format-py-test_pdir_module-2, reviewer: approve |
| `tests/test_pdir_format.py::test_pdir_object` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_pdir_format-py-test_pdir_object-2, reviewer: approve |
| `tests/test_pdir_format.py::test_slots` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_pdir_format-py-test_slots-2, reviewer: approve |
| `tests/test_search.py::test_search_with_argument` | accepted | 4/30 | [5.3%, 29.7%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_search-py-test_search_with_argument, reviewer: approve |
| `tests/test_search.py::test_search_without_argument` | accepted | 4/30 | [5.3%, 29.7%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_search-py-test_search_without_argument, reviewer: approve |

## Why they were flaky

### `tests/test_pdir_format.py::test_dir_without_argument`
- **Root cause**: The test `test_dir_without_argument` is missing the `clean_cached_modules` fixture. When `test_env_disable_color_even_config_set` runs before it, that test copies a config file that enables color, sets the PDIR2_NOCOLOR environment variable to "true", and imports pdir. This causes pdir to initialize with color-disabled settings (doc_color, category_color, attribute_color, comma all set to COLOR_DISABLED or plain ','). These globals remain cached in the pdir module even after the test deletes the environment variable. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_dir_without_argument` runs afterwards, it gets the cached pdir module with color-disabled settings instead of the default color-enabled settings, causing the assertion to fail because the output format doesn't contain the expected ANSI color codes.
- **Confidence**: high

### `tests/test_pdir_format.py::test_pdir_module`
- **Root cause**: The test `test_pdir_module` is missing the `clean_cached_modules` fixture. When `test_env_disable_color_even_config_set` runs before it, that test sets the `PDIR2_NOCOLOR` environment variable to "true" and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain ','. Although the test deletes the environment variable at the end, the pdir module remains cached with these color-disabled settings. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_pdir_module` runs afterwards, it gets the cached pdir module with color-disabled settings instead of the default color-enabled settings, causing the assertion to fail because the output format doesn't contain the expected ANSI color codes.
- **Confidence**: low

### `tests/test_pdir_format.py::test_pdir_object`
- **Root cause**: The test `test_pdir_object` is missing the `clean_cached_modules` fixture. When `test_env_disable_color_even_config_set` runs before it, that test sets the `PDIR2_NOCOLOR` environment variable to "true" and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain ','. Although the test deletes the environment variable at the end, the pdir module remains cached with these color-disabled settings. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_pdir_object` runs afterwards, it gets the cached pdir module with color-disabled settings instead of the default color-enabled settings, causing the assertion to fail because the output format doesn't contain the expected ANSI color codes.
- **Confidence**: high

### `tests/test_pdir_format.py::test_slots`
- **Root cause**: The test `test_slots` is missing the `clean_cached_modules` fixture. When `test_env_disable_color_even_config_set` runs before it, that test sets the `PDIR2_NOCOLOR` environment variable to "true" and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain ','. Although the test deletes the environment variable at the end, the pdir module remains cached with these color-disabled settings. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_slots` runs afterwards, it gets the cached pdir module with color-disabled settings instead of the default color-enabled settings, causing the assertion to fail because the output format doesn't contain the expected ANSI color codes.
- **Confidence**: high

### `tests/test_search.py::test_search_with_argument`
- **Root cause**: The test `test_search_with_argument` is missing the `clean_cached_modules` fixture. When `test_config_disable_color_tty` runs before it, that test copies a config file that disables color output and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain values. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_search_with_argument` runs afterwards, it gets the cached pdir module with color-disabled settings, causing assertions to fail because the output format doesn't contain the expected ANSI color codes (e.g., `\x1b[0;33m` for yellow, `\x1b[0;36m` for cyan).
- **Confidence**: high

### `tests/test_search.py::test_search_without_argument`
- **Root cause**: The test `test_search_without_argument` is missing the `clean_cached_modules` fixture. When `test_config_disable_color_tty` runs before it, that test copies a config file that disables color output and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) to COLOR_DISABLED or plain values. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_search_without_argument` runs afterwards, it gets the cached pdir module with color-disabled settings, causing assertions to fail because the output format doesn't contain the expected ANSI color codes (e.g., `\x1b[0;33m` for yellow, `\x1b[0;36m` for cyan).
- **Confidence**: low

## Soak until morning

No soak runs.
