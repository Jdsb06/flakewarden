# Morning Report: pdir2-plug

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso/work/pdir2
- **Commit**: f14b57ff6efa72f2fd5ae5ac440cd97dca42efb0
- **Start**: 2026-12-22T21:13:32.914Z
- **Finish**: 2026-12-22T21:37:33.311Z
- **Rounds Run**: 30
- **Tests Seen**: 46
- **Night Branch**: flakewarden/night-pdir2-plug
- **Soak Runs**: 607 full suite runs
- **Pull request text**: [pull-request.md](./pdir2-plug/pull-request.md)

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_pdir_format.py::test_dir_without_argument` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 2 attempts, verification: 0/300 failures, full suite OK, 1 files (+4/-1), branch: flakewarden/tests-test_pdir_format-py-test_dir_without_argument, reviewer: approve |
| `tests/test_pdir_format.py::test_pdir_module` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_pdir_format-py-test_pdir_module, reviewer: approve |
| `tests/test_pdir_format.py::test_pdir_object` | accepted | 7/30 | [11.8%, 40.9%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+1/-1), branch: flakewarden/tests-test_pdir_format-py-test_pdir_object, reviewer: approve |
| `tests/test_pdir_format.py::test_slots` | confirmed | 7/30 | [11.8%, 40.9%] | - |
| `tests/test_search.py::test_search_with_argument` | confirmed | 2/30 | [1.8%, 21.3%] | - |
| `tests/test_search.py::test_search_without_argument` | confirmed | 2/30 | [1.8%, 21.3%] | - |

## Why they were flaky

### `tests/test_pdir_format.py::test_dir_without_argument`
- **Root cause**: The test `test_env_disable_color_even_config_set` (polluter) sets the `PDIR2_NOCOLOR` environment variable to disable colors and imports `pdir.format`, which causes global color formatting variables (doc_color, category_color, attribute_color, comma) to be initialized with color-disabled values. Even though the polluter test deletes the environment variable at the end, it does NOT use the `clean_cached_modules` fixture to clear the pdir module cache. This causes the color-disabled settings to persist in the module's global state.

When `test_dir_without_argument` (victim) runs afterwards, it imports `pdir` but does NOT use the `clean_cached_modules` fixture, so Python reuses the already-cached pdir modules with their color-disabled settings. The victim test expects colorful output (with ANSI escape codes like `\x1b[0;33m`), but gets plain color-disabled output instead, causing the assertion to fail.
- **Confidence**: low

### `tests/test_pdir_format.py::test_pdir_module`
- **Root cause**: The test `test_env_disable_color_even_config_set` (polluter) sets the `PDIR2_NOCOLOR` environment variable to "true" and imports `pdir.format`, which causes global color formatting variables (doc_color, category_color, attribute_color, comma) to be initialized with color-disabled values. Even though the polluter test deletes the `PDIR2_NOCOLOR` environment variable at the end (line 68), it does NOT use the `clean_cached_modules` fixture to clear the pdir module cache. This causes the color-disabled settings to persist in the module's global state.

When `test_pdir_module` (victim) runs afterwards, it imports `pdir` but does NOT use the `clean_cached_modules` fixture, so Python reuses the already-cached pdir modules with their color-disabled settings. The victim test expects colorful output (with ANSI escape codes like `\x1b[0;33m`), but gets plain color-disabled output instead, causing the assertion to fail.
- **Confidence**: low

### `tests/test_pdir_format.py::test_pdir_object`
- **Root cause**: The test `test_env_disable_color_even_config_set` (polluter) sets the `PDIR2_NOCOLOR` environment variable to "true" and imports `pdir.format`, which causes global color formatting variables (doc_color, category_color, attribute_color, comma) to be initialized with color-disabled values. Even though the polluter test deletes the `PDIR2_NOCOLOR` environment variable at the end (line 78), it does NOT use the `clean_cached_modules` fixture to clear the pdir module cache. This causes the color-disabled settings to persist in the module's global state.

When `test_pdir_object` (victim) runs afterwards, it imports `pdir` but does NOT use the `clean_cached_modules` fixture, so Python reuses the already-cached pdir modules with their color-disabled settings. The victim test expects colorful output (with ANSI escape codes like `\x1b[0;33m`), but gets plain color-disabled output instead, causing the assertion to fail.
- **Confidence**: high

## Soak until morning

Runs in which a fixed test failed: 0 of 607 (95% upper bound on the failure rate: 0.0049).

**Fixed tonight but seen failing**: none

**Known flaky, not fixed**: 
- `tests/test_search.py::test_search_with_argument`: 70 failures, first with seed 1
- `tests/test_search.py::test_search_without_argument`: 70 failures, first with seed 1
- `tests/test_pdir_format.py::test_slots`: 23 failures, first with seed 29

**New failures the Scout never saw**: none
