import json
import unittest
from unittest.mock import patch

from backend.core.config import AppConfig
from backend.main import config_diagnostics, health_payload
from backend.modules.providers.http_adapter import ConfigurableHttpProvider
from tests.integration.helpers import parse_json, request, start_generic_server


class DummyResponse:
    def __init__(self, status=200):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class DiagnosticsApiTests(unittest.TestCase):
    def _start(self, config, health_response=None):
        provider = ConfigurableHttpProvider(config)

        def setup(server):
            server.add_route("/api/v1/health", lambda _q: (200, health_payload()))
            server.add_route("/api/v1/diagnostics/config", lambda _q: (200, config_diagnostics(config)))
            server.add_post_route(
                "/api/v1/diagnostics/provider",
                lambda _q, _p: (200, provider.diagnose_health()),
            )

        handle = start_generic_server(setup)
        self.addCleanup(handle.close)
        return handle

    def test_health_and_config_endpoints(self):
        config = AppConfig(
            provider_name="demo",
            provider_base_url="https://api.example.com/v1",
            provider_token="secret-token-value",
            provider_health_path="/health",
        )
        handle = self._start(config)

        status, _, data = request(handle.port, "GET", "/api/v1/health")
        self.assertEqual(status, 200)
        self.assertEqual(parse_json(data), health_payload())

        status, _, data = request(handle.port, "GET", "/api/v1/diagnostics/config")
        body = parse_json(data)
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "ok")
        raw = data.decode("utf-8")
        self.assertNotIn("secret-token-value", raw)
        self.assertNotIn("Authorization", raw)
        self.assertTrue(body["provider"]["health_configured"])

    def test_provider_diagnostics_not_configured_and_success(self):
        config = AppConfig(provider_name="demo", provider_base_url="https://api.example.com/v1", provider_token="x")
        handle = self._start(config)
        status, _, data = request(handle.port, "POST", "/api/v1/diagnostics/provider", json_body={})
        self.assertEqual(status, 200)
        self.assertEqual(parse_json(data)["status"], "not_configured")

        config2 = AppConfig(
            provider_name="demo",
            provider_base_url="https://api.example.com/v1",
            provider_token="secret-token-value",
            provider_health_path="/health",
        )
        handle2 = self._start(config2)
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200),
        ):
            status, _, data = request(handle2.port, "POST", "/api/v1/diagnostics/provider", json_body={})
        body = parse_json(data)
        self.assertEqual(status, 200)
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["connection"], "reachable")
        self.assertNotIn("secret-token-value", data.decode("utf-8"))
