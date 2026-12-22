# Fix flaky test: tests/test_pdir_format.py::test_slots

## Failure
Test: `tests/test_pdir_format.py::test_slots`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_user_config.py::test_uniform_color`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-1/worktrees/tests-test_pdir_format-py-test_slots' && PYTHONPATH='/tmp/claude-1000/s/477121624682/scratchpad/iso/state/work/pdir2-1/worktrees/tests-test_pdir_format-py-test_slots' '/tmp/claude-1000/s/477121624682/scratchpad/iso/work/pdir2/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_user_config.py::test_uniform_color' 'tests/test_pdir_format.py::test_slots'
```

## Previous attempt feedback
Verification failed: Removed test function without replacement

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
