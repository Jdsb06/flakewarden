# Morning Report: pdir2-1

- **Target**: /tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2
- **Commit**: f14b57ff6efa72f2fd5ae5ac440cd97dca42efb0
- **Start**: 2026-12-22T20:28:31.476Z
- **Finish**: 2026-12-22T20:43:31.435Z
- **Rounds Run**: 30
- **Tests Seen**: 46
- **Night Branch**: flakewarden/night-pdir2-1
- **Soak Runs**: 68 full suite runs

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_pdir_format.py::test_dir_without_argument` | accepted | 9/30 | [16.7%, 47.9%] | ✅ 2 attempts, verification: 0/300 failures, full suite OK, 1 files (+3/-0), branch: flakewarden/tests-test_pdir_format-py-test_dir_without_argument, reviewer: approve |
| `tests/test_pdir_format.py::test_pdir_module` | needs-human | 9/30 | [16.7%, 47.9%] | ❌ 2 attempts, needs review |
| `tests/test_pdir_format.py::test_pdir_object` | needs-human | 9/30 | [16.7%, 47.9%] | ❌ 2 attempts, needs review |
| `tests/test_pdir_format.py::test_slots` | needs-human | 9/30 | [16.7%, 47.9%] | ❌ 2 attempts, needs review |
| `tests/test_search.py::test_search_with_argument` | confirmed | 5/30 | [7.3%, 33.6%] | - |
| `tests/test_search.py::test_search_without_argument` | confirmed | 5/30 | [7.3%, 33.6%] | - |

## Why they were flaky

### `tests/test_pdir_format.py::test_dir_without_argument`
- **Root cause**: The test `test_dir_without_argument` is missing the `clean_cached_modules` fixture. When `test_uniform_color` runs before it, that test copies a custom config file and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) based on that config. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_dir_without_argument` runs, it gets the cached pdir module with the wrong color settings from the polluter test, causing the assertion to fail because the output format uses different color codes than expected.
- **Confidence**: high

### `tests/test_pdir_format.py::test_pdir_module`
- **Root cause**: The test `test_pdir_module` is missing the `clean_cached_modules` fixture. When `test_uniform_color` runs before it, that test copies a custom config file (config_2.ini) that sets uniform-color to white and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) based on that config. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_pdir_module` runs, it gets the cached pdir module with the wrong color settings from the polluter test, causing the assertion to fail because the output format uses different color codes than expected (white instead of the default colors).
- **Confidence**: low

### `tests/test_pdir_format.py::test_pdir_object`
- **Root cause**: The test `test_pdir_object` is missing the `clean_cached_modules` fixture. When `test_uniform_color` runs before it, that test copies a custom config file (config_2.ini with uniform-color = white) and imports pdir, which initializes global color settings (doc_color, category_color, attribute_color, comma) based on that config. These globals remain cached in the pdir module. The `fake_tty` fixture is session-scoped and only clears the module cache ONCE at session start, not before each test. So when `test_pdir_object` runs, it gets the cached pdir module with the wrong color settings from the polluter test, causing the assertion to fail because the output format uses different color codes than expected (white color codes from config_2.ini instead of the default expected values).
- **Confidence**: high

## Soak until morning

Runs in which a fixed test failed: 0 of 68 (95% upper bound on the failure rate: 0.0441).

**Fixed tonight but seen failing**: none

**Known flaky, not fixed**: 
- `tests/test_search.py::test_search_with_argument`: 9 failures, first with seed 1
- `tests/test_search.py::test_search_without_argument`: 9 failures, first with seed 1
- `tests/test_pdir_format.py::test_pdir_object`: 5 failures, first with seed 17
- `tests/test_pdir_format.py::test_slots`: 4 failures, first with seed 29
- `tests/test_pdir_format.py::test_pdir_module`: 2 failures, first with seed 33

**New failures the Scout never saw**: none
