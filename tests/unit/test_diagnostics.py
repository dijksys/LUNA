import io
import json
import socket
import unittest
import urllib.error
from unittest.mock import patch

from backend.core.config import AppConfig
from backend.main import config_diagnostics, health_payload
from backend.modules.providers.http_adapter import ConfigurableHttpProvider


class DummyResponse:
    def __init__(self, status=200, body=b"{}"):
        self.status = status
        self._body = body

    def read(self, size=-1):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


def make_config(**overrides):
    base = dict(
        provider_name="demo",
        provider_base_url="https://api.example.com/v1",
        provider_dni_path="/dni/{numero}",
        provider_ruc_path="/ruc/{numero}",
        provider_timeout=5,
        provider_auth_type="bearer",
        provider_auth_key="Authorization",
        provider_auth_prefix="Bearer",
        provider_token="super-secret-token",
        provider_health_path="/health",
    )
    base.update(overrides)
    return AppConfig(**base)


class DiagnosticsTests(unittest.TestCase):
    def test_health_payload_is_minimal(self):
        payload = health_payload()
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["service"], "LUNA")
        self.assertIn("version", payload)
        self.assertEqual(set(payload.keys()), {"status", "service", "version"})

    def test_config_diagnostics_hides_secrets(self):
        config = make_config()
        payload = config_diagnostics(config)
        text = json.dumps(payload)
        self.assertEqual(payload["status"], "ok")
        self.assertTrue(payload["server"]["running"])
        self.assertEqual(payload["provider"]["base_url"], "https://api.example.com/v1")
        self.assertEqual(payload["provider"]["health_path"], "/health")
        self.assertTrue(payload["provider"]["health_configured"])
        self.assertEqual(payload["provider"]["authentication"]["type"], "bearer")
        self.assertTrue(payload["provider"]["authentication"]["token_configured"])
        self.assertIn("nombres", payload["provider"]["mappings"]["dni"])
        self.assertIn("ruc", payload["provider"]["mappings"]["ruc"])
        self.assertNotIn("super-secret-token", text)
        self.assertNotIn("Authorization", text)
        self.assertNotIn("Bearer", text)

    def test_config_diagnostics_incomplete_config_is_structured(self):
        config = AppConfig(provider_name="demo", provider_base_url="", provider_token="")
        payload = config_diagnostics(config)
        self.assertEqual(payload["status"], "ok")
        self.assertTrue(payload["validation"]["valid"])
        self.assertEqual(payload["validation"]["errors"], [])
        self.assertTrue(any("PROVIDER_BASE_URL" in w for w in payload["validation"]["warnings"]))
        self.assertTrue(any("PROVIDER_TOKEN" in w for w in payload["validation"]["warnings"]))

    def test_provider_diagnostics_not_configured(self):
        config = make_config(provider_health_path="")
        provider = ConfigurableHttpProvider(config)
        with patch("backend.modules.providers.http_adapter.urllib.request.urlopen") as mocked:
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "not_configured")
        self.assertEqual(result["provider"], "demo")
        self.assertIsNone(result["latency_ms"])
        mocked.assert_not_called()

    def test_provider_diagnostics_success_uses_auth_without_leaking(self):
        provider = ConfigurableHttpProvider(make_config())
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200),
        ) as mocked:
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["connection"], "reachable")
        self.assertEqual(result["authentication"], "unknown")
        self.assertIsInstance(result["latency_ms"], float)
        self.assertTrue(result["checked_at"].endswith("Z"))
        request = mocked.call_args[0][0]
        self.assertEqual(request.full_url, "https://api.example.com/v1/health")
        self.assertEqual(request.get_header("Authorization"), "Bearer super-secret-token")
        text = json.dumps(result)
        self.assertNotIn("super-secret-token", text)
        self.assertNotIn("https://api.example.com", text)

    def test_provider_diagnostics_public_endpoint_without_token_is_unknown(self):
        provider = ConfigurableHttpProvider(make_config(provider_token=""))
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(204),
        ):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["authentication"], "unknown")

    def test_provider_diagnostics_protected_declared_with_auth_is_accepted(self):
        provider = ConfigurableHttpProvider(make_config(provider_health_auth_required=True))
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(200),
        ):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["authentication"], "accepted")

    def test_provider_diagnostics_protected_declared_without_credentials_never_accepted(self):
        for auth_type, token in (("none", "super-secret-token"), ("bearer", "")):
            provider = ConfigurableHttpProvider(
                make_config(
                    provider_health_auth_required=True,
                    provider_auth_type=auth_type,
                    provider_token=token,
                )
            )
            with patch(
                "backend.modules.providers.http_adapter.urllib.request.urlopen",
                return_value=DummyResponse(200),
            ):
                result = provider.diagnose_health()
            self.assertEqual(result["status"], "ok")
            self.assertEqual(result["authentication"], "unknown")

    def test_provider_diagnostics_403_is_rejected(self):
        provider = ConfigurableHttpProvider(make_config())
        error = urllib.error.HTTPError("https://api.example.com/v1/health", 403, "Forbidden", {}, io.BytesIO(b""))
        with patch("backend.modules.providers.http_adapter.urllib.request.urlopen", side_effect=error):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "authentication_rejected")
        self.assertEqual(result["authentication"], "rejected")
        self.assertEqual(result["http_status"], 403)

    def test_provider_diagnostics_query_auth_not_leaked(self):
        provider = ConfigurableHttpProvider(
            make_config(provider_auth_type="query", provider_auth_key="token", provider_auth_prefix="")
        )
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            return_value=DummyResponse(204),
        ) as mocked:
            result = provider.diagnose_health()
        request = mocked.call_args[0][0]
        self.assertIn("token=super-secret-token", request.full_url)
        self.assertEqual(result["status"], "ok")
        self.assertNotIn("super-secret-token", json.dumps(result))

    def test_provider_diagnostics_auth_rejected(self):
        provider = ConfigurableHttpProvider(make_config())
        error = urllib.error.HTTPError("https://api.example.com/v1/health", 401, "Unauthorized", {}, io.BytesIO(b""))
        with patch("backend.modules.providers.http_adapter.urllib.request.urlopen", side_effect=error):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "authentication_rejected")
        self.assertEqual(result["connection"], "reachable")
        self.assertEqual(result["authentication"], "rejected")
        self.assertEqual(result["http_status"], 401)

    def test_provider_diagnostics_404(self):
        provider = ConfigurableHttpProvider(make_config())
        error = urllib.error.HTTPError("https://api.example.com/v1/health", 404, "Not Found", {}, io.BytesIO(b""))
        with patch("backend.modules.providers.http_adapter.urllib.request.urlopen", side_effect=error):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "not_found")
        self.assertEqual(result["http_status"], 404)
        self.assertEqual(result["authentication"], "unknown")

    def test_provider_diagnostics_timeout(self):
        provider = ConfigurableHttpProvider(make_config())
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            side_effect=urllib.error.URLError(socket.timeout("timed out")),
        ):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "timeout")
        self.assertEqual(result["connection"], "unreachable")
        self.assertEqual(result["authentication"], "unknown")

    def test_provider_diagnostics_network_error(self):
        provider = ConfigurableHttpProvider(make_config())
        with patch(
            "backend.modules.providers.http_adapter.urllib.request.urlopen",
            side_effect=urllib.error.URLError("dns failure"),
        ):
            result = provider.diagnose_health()
        self.assertEqual(result["status"], "connection_error")
        self.assertNotIn("dns failure", json.dumps(result))
