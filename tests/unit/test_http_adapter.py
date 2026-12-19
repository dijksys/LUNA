import io
import json
import socket
import urllib.error
import unittest
from unittest.mock import patch

from backend.core.config import AppConfig
from backend.modules.providers.http_adapter import ConfigurableHttpProvider, MAX_RESPONSE_BYTES


class DummyHeaders(dict):
    def get(self, key, default=None):
        return super().get(key, default)


class DummyResponse:
    def __init__(self, status, body, headers=None):
        self.status = status
        self._body = body
        self.headers = DummyHeaders(headers or {})

    def read(self, size=-1):
        if size is None or size < 0:
            return self._body
        return self._body[:size]

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def make_provider(**overrides):
    config = AppConfig(
        provider_name="demo",
        provider_base_url="https://api.example.com/v1",
        provider_dni_path="/dni/{numero}",
        provider_ruc_path="/ruc/{numero}",
        provider_timeout=5,
        provider_auth_type="bearer",
        provider_auth_key="Authorization",
        provider_auth_prefix="Bearer",
        provider_token="secret-token",
    )
    for key, value in overrides.items():
        setattr(config, key, value)
    return ConfigurableHttpProvider(config)


class HttpAdapterRequestTests(unittest.TestCase):
    def test_bearer_auth(self):
        provider = make_provider()
        req, endpoint = provider._build_request("dni", "61298912")
        self.assertEqual(req.full_url, "https://api.example.com/v1/dni/61298912")
        self.assertEqual(req.get_header("Authorization"), "Bearer secret-token")
        self.assertEqual(endpoint, "/dni/61298912")

    def test_header_auth(self):
        provider = make_provider(provider_auth_type="header", provider_auth_key="X-API-Key", provider_auth_prefix="")
        req, _ = provider._build_request("ruc", "20123456789")
        self.assertEqual(req.get_header("X-api-key"), "secret-token")

    def test_query_auth_not_in_endpoint(self):
        provider = make_provider(provider_auth_type="query", provider_auth_key="token", provider_auth_prefix="")
        req, endpoint = provider._build_request("dni", "61298912")
        self.assertIn("token=secret-token", req.full_url)
        self.assertEqual(endpoint, "/dni/61298912")

    def test_none_auth(self):
        provider = make_provider(provider_auth_type="none")
        req, _ = provider._build_request("dni", "61298912")
        self.assertIsNone(req.get_header("Authorization"))


class HttpAdapterFetchTests(unittest.TestCase):
    def test_successful_json_response(self):
        provider = make_provider()
        body = json.dumps({"dni": "61298912", "nombres": "TEST"}).encode("utf-8")
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200, body),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.status, 200)
        self.assertEqual(result.raw["nombres"], "TEST")
        self.assertIsNone(result.error_code)
        self.assertGreaterEqual(result.provider_ms, 0)

    def test_http_error_preserves_status_and_raw(self):
        provider = make_provider()
        error = urllib.error.HTTPError(
            "https://api.example.com/v1/dni/1",
            404,
            "Not Found",
            {},
            io.BytesIO(json.dumps({"message": "no encontrado"}).encode("utf-8")),
        )
        with patch("backend.modules.providers.http_adapter.urllib.request.urlopen", side_effect=error):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.status, 404)
        self.assertEqual(result.raw["message"], "no encontrado")

    def test_timeout_classified(self):
        provider = make_provider()
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            side_effect=urllib.error.URLError(socket.timeout("timed out")),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.status, 502)
        self.assertEqual(result.error_code, "provider_timeout")
        self.assertNotIn("secret-token", result.error_message)

    def test_network_error_classified(self):
        provider = make_provider()
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            side_effect=urllib.error.URLError("dns failure"),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.status, 502)
        self.assertEqual(result.error_code, "provider_connection_error")
        self.assertNotIn("dns failure", result.error_message)

    def test_invalid_json_response(self):
        provider = make_provider()
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200, b"{invalid"),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.status, 502)
        self.assertEqual(result.error_code, "invalid_response")
        self.assertIsNone(result.raw)

    def test_empty_response(self):
        provider = make_provider()
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200, b"   "),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.error_code, "invalid_response")

    def test_oversized_response_rejected(self):
        provider = make_provider()
        too_large = b"x" * (MAX_RESPONSE_BYTES + 1)
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200, too_large),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.status, 502)
        self.assertEqual(result.error_code, "invalid_response")

    def test_internal_exception_not_leaked(self):
        provider = make_provider()
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            side_effect=RuntimeError("fallo con secret-token y https://api.example.com"),
        ):
            result = provider.fetch("dni", "61298912")
        self.assertEqual(result.error_code, "provider_error")
        self.assertNotIn("secret-token", result.error_message)
        self.assertNotIn("https://api.example.com", result.error_message)
