# Morning Report: night-20261223

- **Target**: /home/jdsb/Desktop/BiULding/Hackathons/nightshift-wemakedevs.org/work/knack
- **Commit**: 52f769a135a2c18326e025f510c031c99dfc5f69
- **Start**: 2026-12-22T19:45:27.350Z
- **Finish**: 2026-12-23T02:15:27.384Z
- **Rounds Run**: 60
- **Tests Seen**: 245
- **Night Branch**: flakewarden/night-night-20261223
- **Soak Runs**: 19520 full suite runs

## Flaky Tests

| Node ID | Status | Failures / Runs | Wilson 95% Interval | Fix Info |
|---|---|---|---|---|
| `tests/test_cli_scenarios.py::TestCLIScenarios::test_case_insensitive_command_path` | accepted | 30/60 | [37.7%, 62.3%] | ✅ already fixed by the change for `tests/test_help.py::TestHelp::test_help_extra_params`, verification: 0/300 failures |
| `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_no_configured_default_on_required_arg` | accepted | 35/60 | [45.7%, 69.9%] | ✅ already fixed by the change for `tests/test_help.py::TestHelp::test_help_extra_params`, verification: 0/300 failures |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_expired` | accepted | 32/60 | [40.9%, 65.4%] | ✅ already fixed by the change for `tests/test_help.py::TestHelp::test_help_extra_params`, verification: 0/300 failures |
| `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired` | accepted | 32/60 | [40.9%, 65.4%] | ✅ already fixed by the change for `tests/test_help.py::TestHelp::test_help_extra_params`, verification: 0/300 failures |
| `tests/test_help.py::TestHelp::test_help_extra_params` | accepted | 36/60 | [47.4%, 71.4%] | ✅ 1 attempts, verification: 0/300 failures, full suite OK, 1 files (+6/-0), branch: flakewarden/tests-test_help-py-TestHelp-test_help_extra_params-3, reviewer: approve, sonar: OK |
| `tests/test_help.py::TestHelp::test_help_missing_params` | accepted | 36/60 | [47.4%, 71.4%] | ✅ already fixed by the change for `tests/test_help.py::TestHelp::test_help_extra_params`, verification: 0/300 failures |

## Soak until morning

Runs in which a fixed test failed: 2 of 19520 (95% upper bound on the failure rate: N/A).

**Fixed tonight but seen failing**: 
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired`: 1 failures, first with seed 4564
- `tests/test_help.py::TestHelp::test_help_extra_params`: 1 failures, first with seed 4812

**Known flaky, not fixed**: none

**New failures the Scout never saw**: 
- `tests/test_preview.py::TestCommandPreview::test_preview_command_plain_execute_only_show_error`: 3 failures, first with seed 4268
- `tests/test_output.py::TestOutput::test_out_json_from_ordered_dict`: 1 failures, first with seed 4269
- `tests/test_config.py::TestCLIConfig::test_get_local`: 4 failures, first with seed 4271
- `tests/test_config.py::TestCLIConfig::test_set_config_value`: 4 failures, first with seed 4272
- `tests/test_output.py::TestOutput::test_out_json_valid`: 1 failures, first with seed 4273
- `tests/test_command_registration.py::TestCommandRegistration::test_dont_override_existing_option_string`: 2 failures, first with seed 4274
- `tests/test_cli_scenarios.py::TestCLIScenarios::test_init_log`: 1 failures, first with seed 4276
- `tests/test_command_registration.py::TestCommandRegistration::test_override_existing_option_string`: 3 failures, first with seed 4277
- `tests/test_preview.py::TestArgumentPreview::test_preview_arguments_execute_only_show_error`: 3 failures, first with seed 4277
- `tests/test_parser.py::TestParser::test_case_insensitive_enum_choices`: 2 failures, first with seed 4277
- `tests/test_output.py::TestOutput::test_remove_color_no_tty`: 2 failures, first with seed 4277
- `tests/test_config.py::TestCLIConfig::test_getboolean_local`: 2 failures, first with seed 4277
- `tests/test_log.py::TestCLILogging::test_determine_log_level_only_show_errors`: 2 failures, first with seed 4278
- `tests/test_log.py::TestCLILogging::test_determine_log_level_other_args_debug`: 1 failures, first with seed 4279
- `tests/test_completion.py::TestCompletion::test_completer_active`: 1 failures, first with seed 4279
- `tests/test_completion.py::TestCompletion::test_case_insensitive_choices_empty_with_prefix`: 1 failures, first with seed 4279
- `tests/test_output.py::TestOutput::test_cli_ctx_type_error`: 1 failures, first with seed 4281
- `tests/test_help.py::TestHelp::test_help_param`: 1 failures, first with seed 4281
- `tests/test_config.py::TestCLIConfig::test_items`: 7 failures, first with seed 4282
- `tests/test_config.py::TestCLIConfig::test_set_config_value_duplicate_section_ok_local`: 1 failures, first with seed 4283
- `tests/test_config.py::TestCLIConfig::test_getint_error`: 4 failures, first with seed 4284
- `tests/test_config.py::TestCLIConfig::test_set_config_value_duplicate_section_ok`: 2 failures, first with seed 4284
- `tests/test_output.py::TestOutput::test_out_table_list_of_lists`: 2 failures, first with seed 4285
- `tests/test_config.py::TestCLIConfig::test_getfloat_error`: 3 failures, first with seed 4285
- `tests/test_experimental.py::TestCommandExperimental::test_experimental_command_implicitly_execute`: 1 failures, first with seed 4291
- `tests/test_log.py::TestCLILogging::test_determine_log_level_other_args_verbose`: 2 failures, first with seed 4292
- `tests/test_parser.py::TestParser::test_register_simple_commands`: 1 failures, first with seed 4295
- `tests/test_config.py::TestCLIConfig::test_set_config_value_not_string`: 1 failures, first with seed 4295
- `tests/test_config.py::TestCLIConfig::test_get_env`: 2 failures, first with seed 4295
- `tests/test_config.py::TestCLIConfig::test_getboolean_error`: 1 failures, first with seed 4295
- `tests/test_output.py::TestOutput::test_out_table_with_number`: 2 failures, first with seed 4295
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expired_non_deprecated`: 2 failures, first with seed 4296
- `tests/test_config.py::TestCLIConfig::test_getboolean`: 2 failures, first with seed 4296
- `tests/test_log.py::TestCLILogging::test_determine_log_level_all_flags`: 1 failures, first with seed 4296
- `tests/test_config.py::TestCLIConfig::test_set_config_value_file_permissions`: 3 failures, first with seed 4297
- `tests/test_log.py::TestCLILogging::test_determine_log_level_v_v_v_default`: 1 failures, first with seed 4302
- `tests/test_experimental.py::TestCommandGroupExperimental::test_experimental_command_group_help_plain`: 1 failures, first with seed 4303
- `tests/test_config.py::TestCLIConfig::test_get_fallback`: 2 failures, first with seed 4303
- `tests/test_output.py::TestOutput::test_out_table_no_query_yes_jmespath_table_transformer`: 1 failures, first with seed 4303
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute`: 1 failures, first with seed 4304
- `tests/test_output.py::TestOutput::test_output_format_dict_sort`: 1 failures, first with seed 4304
- `tests/test_help.py::TestHelp::test_help_argparse_default_and_prog_placeholders`: 1 failures, first with seed 4304
- `tests/test_deprecation.py::TestCommandDeprecation::test_deprecate_command_expiring_execute_no_color`: 1 failures, first with seed 4308
- `tests/test_command_registration.py::TestCommandRegistration::test_register_command`: 1 failures, first with seed 4308
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expiring`: 1 failures, first with seed 4309
- `tests/test_command_registration.py::TestCommandRegistration::test_register_cli_argument`: 1 failures, first with seed 4310
- `tests/test_preview.py::TestCommandPreview::test_preview_command_plain_execute_no_color`: 1 failures, first with seed 4310
- `tests/test_help.py::TestHelp::test_help_long_description_multi_line`: 2 failures, first with seed 4312
- `tests/test_config.py::TestCLIConfig::test_getfloat`: 1 failures, first with seed 4314
- `tests/test_parser.py::TestParser::test_nargs_parameter`: 2 failures, first with seed 4317
- `tests/test_preview.py::TestCommandGroupPreview::test_preview_command_implicitly`: 1 failures, first with seed 4317
- `tests/test_log.py::TestCLILogging::test_get_cli_logger`: 1 failures, first with seed 4321
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_expiring_non_deprecated`: 2 failures, first with seed 4322
- `tests/test_output.py::TestOutput::test_out_json_byte_empty`: 1 failures, first with seed 4325
- `tests/test_preview.py::TestCommandPreview::test_preview_command_group_help`: 1 failures, first with seed 4544
- `tests/test_output.py::TestOutput::test_out_yaml_from_ordered_dict`: 2 failures, first with seed 4545
- `tests/test_experimental.py::TestArgumentExperimental::test_experimental_arguments_execute`: 2 failures, first with seed 4545
- `tests/test_deprecation.py::TestCommandGroupDeprecation::test_deprecate_command_group_expired`: 3 failures, first with seed 4547
- `tests/test_preview.py::TestCommandPreview::test_preview_command_plain_execute`: 1 failures, first with seed 4548
- `tests/test_help.py::TestHelp::test_help_global_params`: 1 failures, first with seed 4548
- `tests/test_help.py::TestHelp::test_help_group_help`: 1 failures, first with seed 4550
- `tests/test_command_registration.py::TestCommandRegistration::test_register_command_confirmation_callable`: 1 failures, first with seed 4550
- `tests/test_cli_scenarios.py::TestCLIScenarios::test_should_enable_color`: 1 failures, first with seed 4552
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute`: 1 failures, first with seed 4553
- `tests/test_command_with_configured_defaults.py::TestCommandWithConfiguredDefaults::test_apply_configured_defaults_on_required_arg`: 1 failures, first with seed 4559
- `tests/test_help.py::TestHelp::test_help_long_and_short_description_from_yaml`: 1 failures, first with seed 4560
- `tests/test_parser.py::TestParser::test_help_string_with_literal_percent_does_not_crash`: 1 failures, first with seed 4563
- `tests/test_help.py::TestHelp::test_help_argparse_bad_percent_falls_back`: 1 failures, first with seed 4564
- `tests/test_config.py::TestCLIConfig::test_getint_local`: 1 failures, first with seed 4565
- `tests/test_config.py::TestCLIConfig::test_get_not_found_option`: 1 failures, first with seed 4566
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_options_execute_non_deprecated`: 2 failures, first with seed 4566
- `tests/test_deprecation.py::TestCommandGroupDeprecation::test_deprecate_command_implicitly`: 1 failures, first with seed 4569
- `tests/test_cli_scenarios.py::TestCLIScenarios::test_list_value_parameter`: 2 failures, first with seed 4569
- `tests/test_deprecation.py::TestCommandGroupDeprecation::test_deprecate_command_group_help_plain`: 2 failures, first with seed 4570
- `tests/test_log.py::TestCLILogging::test_get_console_log_formats`: 2 failures, first with seed 4571
- `tests/test_preview.py::TestArgumentPreview::test_preview_arguments_execute`: 1 failures, first with seed 4572
- `tests/test_deprecation.py::TestCommandGroupDeprecation::test_deprecate_command_group_help_expiring_no_color`: 1 failures, first with seed 4573
- `tests/test_config.py::TestCLIConfig::test_has_option_env_no`: 1 failures, first with seed 4575
- `tests/test_experimental.py::TestCommandExperimental::test_experimental_command_plain_execute`: 1 failures, first with seed 4581
- `tests/test_config.py::TestCLIConfig::test_has_option_env`: 1 failures, first with seed 4784
- `tests/test_output.py::TestOutput::test_out_table`: 2 failures, first with seed 4801
- `tests/test_preview.py::TestArgumentPreview::test_preview_arguments_execute_no_color`: 3 failures, first with seed 4802
- `tests/test_output.py::TestOutput::test_out_table_no_query_no_transformer_order`: 1 failures, first with seed 4807
- `tests/test_log.py::TestCLILogging::test_determine_log_level_only_show_errors_config`: 1 failures, first with seed 4807
- `tests/test_log.py::TestCLILogging::test_determine_log_level_default`: 2 failures, first with seed 4810
- `tests/test_output.py::TestOutput::test_out_yaml_byte_empty`: 1 failures, first with seed 4811
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_execute_hidden`: 1 failures, first with seed 4814
- `tests/test_experimental.py::TestArgumentExperimental::test_experimental_arguments_command_help`: 1 failures, first with seed 4817
- `tests/test_deprecation.py::TestArgumentDeprecation::test_deprecate_arguments_command_help`: 1 failures, first with seed 4824
- `tests/test_config.py::TestCLIConfig::test_has_option_local`: 1 failures, first with seed 4831
