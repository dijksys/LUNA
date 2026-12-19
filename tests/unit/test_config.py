import os
import unittest
from unittest.mock import patch

from backend.core.config import (
    AppConfig,
    DEFAULT_DNI_ALIASES,
    DEFAULT_RUC_ALIASES,
)


BASE_ENV = {
    "SERVER_HOST": "127.0.0.1",
    "SERVER_PORT": "8000",
    "PROVIDER_NAME": "demo",
    "PROVIDER_BASE_URL": "https://api.example.com/v1",
    "PROVIDER_DNI_PATH": "/dni/{numero}",
    "PROVIDER_RUC_PATH": "/ruc/{numero}",
    "PROVIDER_TIMEOUT": "10",
    "PROVIDER_AUTH_TYPE": "bearer",
    "PROVIDER_AUTH_KEY": "Authorization",
    "PROVIDER_AUTH_PREFIX": "Bearer",
    "PROVIDER_TOKEN": "token-demo",
}


def config_from(**overrides):
    env = dict(BASE_ENV)
    env.update(overrides)
    with patch.dict(os.environ, env, clear=True):
        return AppConfig.from_env()


class ConfigValidationTests(unittest.TestCase):
    def test_valid_config_has_no_errors_or_warnings(self):
        config = config_from()
        errors, warnings = config.validate()
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        self.assertEqual(config.server_port, 8000)
        self.assertEqual(config.provider_timeout, 10.0)

    def test_invalid_port_numeric_string(self):
        config = config_from(SERVER_PORT="abc")
        errors, _ = config.validate()
        self.assertTrue(any("SERVER_PORT" in e for e in errors))

    def test_invalid_port_range(self):
        for value in ("0", "65536"):
            config = config_from(SERVER_PORT=value)
            errors, _ = config.validate()
            self.assertTrue(any("SERVER_PORT" in e for e in errors))

    def test_invalid_timeouts(self):
        for value in ("abc", "0", "-1", "121", "nan", "inf"):
            config = config_from(PROVIDER_TIMEOUT=value)
            errors, _ = config.validate()
            self.assertTrue(any("PROVIDER_TIMEOUT" in e for e in errors), value)

    def test_invalid_base_url(self):
        for value in ("ftp://example.com", "/relative", "https://user:pass@example.com"):
            config = config_from(PROVIDER_BASE_URL=value)
            errors, _ = config.validate()
            self.assertTrue(any("PROVIDER_BASE_URL" in e for e in errors), value)

    def test_unknown_auth_type(self):
        config = config_from(PROVIDER_AUTH_TYPE="magic")
        errors, _ = config.validate()
        self.assertTrue(any("PROVIDER_AUTH_TYPE" in e for e in errors))

    def test_empty_auth_key_is_error(self):
        config = config_from(PROVIDER_AUTH_KEY="")
        errors, _ = config.validate()
        self.assertTrue(any("PROVIDER_AUTH_KEY" in e for e in errors))

    def test_missing_token_is_warning_not_error(self):
        config = config_from(PROVIDER_TOKEN="")
        errors, warnings = config.validate()
        self.assertEqual(errors, [])
        self.assertTrue(any("PROVIDER_TOKEN" in w for w in warnings))

    def test_missing_base_url_is_warning_not_error(self):
        config = config_from(PROVIDER_BASE_URL="")
        errors, warnings = config.validate()
        self.assertEqual(errors, [])
        self.assertTrue(any("PROVIDER_BASE_URL" in w for w in warnings))

    def test_public_host_warning(self):
        config = config_from(SERVER_HOST="0.0.0.0")
        errors, warnings = config.validate()
        self.assertEqual(errors, [])
        self.assertTrue(any("interfaz pública" in w for w in warnings))

    def test_paths_require_marker(self):
        for var in ("PROVIDER_DNI_PATH", "PROVIDER_RUC_PATH"):
            config = config_from(**{var: "/dni/sin-marcador"})
            errors, _ = config.validate()
            self.assertTrue(any(var in e for e in errors), var)

    def test_aliases_trimmed_and_deduplicated(self):
        config = config_from(MAP_DNI_NOMBRES=" nombres , first_name ,, nombres ")
        self.assertEqual(config.dni_map["nombres"], ["nombres", "first_name"])
        self.assertEqual(config.dni_map["apellidoPaterno"], DEFAULT_DNI_ALIASES["apellidoPaterno"])
        self.assertEqual(config.ruc_map["razonSocial"], DEFAULT_RUC_ALIASES["razonSocial"])

    def test_optional_credit_variables_default_empty(self):
        config = config_from()
        self.assertEqual(config.app_author_name, "")
        self.assertEqual(config.app_author_url, "")
        self.assertEqual(config.app_repo_name, "")
        self.assertEqual(config.app_repo_url, "")

    def test_max_concurrent_requests_default_and_validation(self):
        config = config_from()
        self.assertEqual(config.provider_max_concurrent_requests, 4)
        self.assertEqual(config.validate()[0], [])

        config = config_from(PROVIDER_MAX_CONCURRENT_REQUESTS="")
        self.assertEqual(config.provider_max_concurrent_requests, 4)

        for value in ("0", "17", "abc", "-1"):
            config = config_from(PROVIDER_MAX_CONCURRENT_REQUESTS=value)
            errors, _ = config.validate()
            self.assertTrue(any("PROVIDER_MAX_CONCURRENT_REQUESTS" in e for e in errors), value)

    def test_provider_health_path_validation(self):
        config = config_from(PROVIDER_HEALTH_PATH="/health")
        self.assertEqual(config.validate()[0], [])
        for value in ("health", "//evil.com/health", "https://example.com/health", "/health?token=x", "/dni/{numero}"):
            config = config_from(PROVIDER_HEALTH_PATH=value)
            errors, _ = config.validate()
            self.assertTrue(any("PROVIDER_HEALTH_PATH" in e for e in errors), value)

    def test_provider_health_auth_required_boolean_validation(self):
        self.assertFalse(config_from().provider_health_auth_required)
        self.assertFalse(config_from(PROVIDER_HEALTH_AUTH_REQUIRED="").provider_health_auth_required)
        for value in ("true", "TRUE", "1", "yes", "on"):
            config = config_from(PROVIDER_HEALTH_AUTH_REQUIRED=value)
            self.assertTrue(config.provider_health_auth_required, value)
            self.assertEqual(config.validate()[0], [])
        for value in ("false", "FALSE", "0", "no", "off"):
            config = config_from(PROVIDER_HEALTH_AUTH_REQUIRED=value)
            self.assertFalse(config.provider_health_auth_required, value)
            self.assertEqual(config.validate()[0], [])
        for value in ("quizas", "2", "truee"):
            config = config_from(PROVIDER_HEALTH_AUTH_REQUIRED=value)
            self.assertFalse(config.provider_health_auth_required)
            errors, _ = config.validate()
            self.assertTrue(any("PROVIDER_HEALTH_AUTH_REQUIRED" in e for e in errors), value)

    def test_default_host_is_localhost(self):
        env = dict(BASE_ENV)
        env.pop("SERVER_HOST")
        with patch.dict(os.environ, env, clear=True):
            config = AppConfig.from_env()
        self.assertEqual(config.server_host, "127.0.0.1")
