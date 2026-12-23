# Fix flaky test: tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired

## Failure
Test: `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired`

## Diagnosis
- **Cause**: order-dependent
- **Polluter(s)**: `tests/test_parser.py::TestParser::test_nargs_parameter`
- **Summary**: Test is order-dependent: fails after running 1 polluter(s) before it.

## Reproduction
Run this command to reproduce the failure:
```bash
cd '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/state/work/night-20261223-final/worktrees/tests-test_deprecation-py-TestArgumentDeprecation-test_deprecate_arguments_execute_expired' && PYTHONPATH='/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/state/work/night-20261223-final/worktrees/tests-test_deprecation-py-TestArgumentDeprecation-test_deprecate_arguments_execute_expired' '/home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/state/iso3/work/knack/.venv/bin/python' -m pytest -p no:randomly -o addopts= 'tests/test_parser.py::TestParser::test_nargs_parameter' 'tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired'
```

## Investigator's hypothesis (check it before relying on it)
- **Root cause**: The VerifyError class in tests/test_parser.py is defined at module level (line 200-210) and is used by test_nargs_parameter to monkey-patch CLICommandParser.error. The test assigns `CLICommandParser.error = VerifyError(self)` at lines 73 and 79, but never restores the original error method in a tearDown or cleanup. This leaves CLICommandParser.error polluted with the VerifyError instance after the test completes. When test_deprecate_arguments_execute_expired runs afterward, it expects CLICommandParser.error to be the original method (or None), but instead encounters the leftover VerifyError mock from the polluter test, causing unexpected behavior and test failure.
- **Confidence**: low
- **Suggested fix**: The VerifyError monkey-patching should be cleaned up after each test. Either: (1) Add try/finally blocks in test_nargs_parameter and other affected tests to restore CLICommandParser.error to its original value, or (2) use unittest.mock.patch.object to temporarily replace CLICommandParser.error which automatically restores it after the test. Example fix:\n\n    def test_nargs_parameter(self):\n        def test_handler():\n            pass\n\n        command = CLICommand(self.mock_ctx, 'test command', test_handler)\n        command.add_argument('req', '--req', required=True, nargs=2)\n        cmd_table = {'test command': command}\n        self.mock_ctx.commands_loader.command_table = cmd_table\n\n        parser = CLICommandParser()\n        parser.load_command_table(self.mock_ctx.commands_loader)\n\n        args = parser.parse_args('test command --req yep nope'.split())\n        self.assertIs(args.func, command)\n\n        original_error = CLICommandParser.error\n        try:\n            CLICommandParser.error = VerifyError(self)\n            parser.parse_args('test command -req yep'.split())\n            self.assertTrue(CLICommandParser.error.called)\n        finally:\n            CLICommandParser.error = original_error

## Rules
- Your current directory is a private copy of the repository. Edit and run only there.
- Do not commit, switch branches or reset. Leave your change uncommitted.
- Fix the root cause in the test or product code
- Do NOT add retries, sleeps, skips, or xfail markers
- Keep the diff small and focused
- Run the reproduction command before finishing to verify the fix works
