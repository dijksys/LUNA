from datetime import datetime
import json
from pathlib import Path
import threading
import unittest
from unittest.mock import patch

from backend.core.config import AppConfig
from backend.modules.identity.contracts import IdentityNormalizer
from backend.modules.identity.service import IdentityService, sanitize_endpoint
from backend.modules.providers.base import IdentityProvider, ProviderResponse


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


class FakeProvider(IdentityProvider):
    provider_name = "fake"

    def __init__(self, response):
        self.response = response
        self.calls = 0

    def fetch(self, tipo, numero):
        self.calls += 1
        return self.response


def make_service(response, max_concurrent=4):
    config = AppConfig(provider_name="fake")
    provider = FakeProvider(response)
    service = IdentityService(provider, IdentityNormalizer(config), max_concurrent_requests=max_concurrent)
    return service, provider


class BlockingProvider(IdentityProvider):
    provider_name = "blocking"

    def __init__(self, fail_once=False):
        self.release = threading.Event()
        self.started = threading.Event()
        self.fail_once = fail_once
        self.calls = 0
        self.active = 0
        self.max_active = 0
        self.lock = threading.Lock()

    def fetch(self, tipo, numero):
        with self.lock:
            self.calls += 1
            self.active += 1
            self.max_active = max(self.max_active, self.active)
            call_number = self.calls
        self.started.set()
        self.release.wait(timeout=5)
        with self.lock:
            self.active -= 1
        if self.fail_once and call_number == 1:
            raise RuntimeError("fallo simulado")
        return ProviderResponse(200, f"/dni/{numero}", fixture("dni_success.json"), provider_ms=1.0)


class IdentityServiceTests(unittest.TestCase):
    def test_success_response_structure(self):
        response = ProviderResponse(200, "/dni/61298912", fixture("dni_success.json"), provider_ms=84.42)
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["status"], 200)
        self.assertEqual(result["semantic_status"], "success")
        self.assertEqual(result["provider"], "fake")
        self.assertEqual(result["endpoint"], "/dni/••••8912")
        self.assertIsNone(result["error"])
        self.assertEqual(result["normalization"]["mapped_fields"], 7)
        self.assertEqual(result["normalization"]["coverage_percent"], 100.0)
        self.assertEqual(result["timings"]["provider_ms"], 84.42)
        self.assertIsInstance(result["timings"]["luna_ms"], float)
        self.assertGreaterEqual(result["timings"]["luna_ms"], 0)
        self.assertTrue(result["requested_at"].endswith("Z"))
        datetime.fromisoformat(result["requested_at"].replace("Z", "+00:00"))

    def test_partial_response(self):
        response = ProviderResponse(200, "/dni/61298912", fixture("dni_partial.json"), provider_ms=1.2)
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["semantic_status"], "partial")
        self.assertEqual(result["normalization"]["mapped_fields"], 2)
        self.assertIn("apellidoPaterno", result["normalization"]["missing_fields"])
        self.assertIsNone(result["error"])

    def test_mapping_error_when_no_aliases_match(self):
        response = ProviderResponse(200, "/dni/61298912", {"foo": "bar"}, provider_ms=1.0)
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["semantic_status"], "mapping_error")
        self.assertEqual(result["normalization"]["mapped_fields"], 0)
        self.assertEqual(result["error"]["code"], "mapping_error")

    def test_not_found(self):
        response = ProviderResponse(404, "/dni/61298912", fixture("provider_not_found.json"))
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["status"], 404)
        self.assertEqual(result["semantic_status"], "not_found")
        self.assertEqual(result["error"]["code"], "not_found")
        self.assertIsNone(result["normalized"])

    def test_provider_auth_error_for_401_and_403(self):
        for code in (401, 403):
            response = ProviderResponse(code, "/dni/61298912", {"message": "no auth"})
            service, _ = make_service(response)
            result = service.consultar("dni", "61298912")
            self.assertEqual(result["status"], code)
            self.assertEqual(result["semantic_status"], "provider_auth_error")
            self.assertEqual(result["error"]["code"], "provider_auth_error")

    def test_rate_limited(self):
        response = ProviderResponse(429, "/dni/61298912", {"message": "slow down"})
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["status"], 429)
        self.assertEqual(result["semantic_status"], "rate_limited")

    def test_timeout_is_provider_error(self):
        response = ProviderResponse(
            502, "/dni/61298912", None, provider_ms=12000.0,
            error_code="provider_timeout", error_message="El proveedor no respondió dentro del tiempo permitido."
        )
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["status"], 502)
        self.assertEqual(result["semantic_status"], "provider_error")
        self.assertEqual(result["error"]["code"], "provider_timeout")
        self.assertEqual(result["timings"]["provider_ms"], 12000.0)

    def test_upstream_500_is_provider_error(self):
        response = ProviderResponse(500, "/dni/61298912", fixture("provider_error.json"))
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["status"], 500)
        self.assertEqual(result["semantic_status"], "provider_error")
        self.assertEqual(result["error"]["code"], "provider_http_error")
        self.assertEqual(result["raw"], fixture("provider_error.json"))

    def test_invalid_response_for_empty_or_non_dict(self):
        for raw in (None, {}, [], "texto"):
            response = ProviderResponse(200, "/dni/61298912", raw)
            service, _ = make_service(response)
            result = service.consultar("dni", "61298912")
            self.assertEqual(result["semantic_status"], "invalid_response", raw)
            self.assertEqual(result["error"]["code"], "invalid_response")
            self.assertIsNone(result["normalized"])

    def test_invalid_request_does_not_call_provider(self):
        response = ProviderResponse(200, "/dni/61298912", fixture("dni_success.json"))
        service, provider = make_service(response)
        result = service.consultar("dni", "123")
        self.assertEqual(result["status"], 400)
        self.assertEqual(result["semantic_status"], "invalid_request")
        self.assertEqual(provider.calls, 0)
        self.assertEqual(result["error"]["code"], "invalid_request")

    def test_luna_timing_does_not_include_provider_wait(self):
        response = ProviderResponse(200, "/dni/61298912", fixture("dni_success.json"), provider_ms=84.42)
        service, _ = make_service(response)
        with patch(
            "backend.modules.identity.service.time.perf_counter",
            side_effect=[0.0, 100.0, 100.00083],
        ):
            result = service.consultar("dni", "61298912")
        self.assertEqual(result["timings"]["provider_ms"], 84.42)
        self.assertAlmostEqual(result["timings"]["luna_ms"], 0.83, places=2)

    def test_sanitize_endpoint_path_and_query(self):
        self.assertEqual(sanitize_endpoint("/dni/61298912"), "/dni/••••8912")
        self.assertEqual(sanitize_endpoint("/reniec/dni?numero=61298912&token=secreto"), "/reniec/dni?••••")
        self.assertEqual(sanitize_endpoint("https://user:pass@example.com/dni/20123456789?token=x"), "/dni/•••••••6789?••••")
        self.assertEqual(sanitize_endpoint(""), "")

    def test_query_endpoint_response_is_sanitized(self):
        response = ProviderResponse(
            200,
            "/reniec/dni?numero=61298912&token=secreto",
            fixture("dni_success.json"),
        )
        service, _ = make_service(response)
        result = service.consultar("dni", "61298912")
        self.assertEqual(result["endpoint"], "/reniec/dni?••••")
        self.assertNotIn("61298912", result["endpoint"])
        self.assertNotIn("secreto", result["endpoint"])

    def test_provider_busy_when_concurrency_limit_reached(self):
        config = AppConfig(provider_name="blocking")
        provider = BlockingProvider()
        service = IdentityService(provider, IdentityNormalizer(config), max_concurrent_requests=1)
        first_result = {}

        def run_first():
            first_result["value"] = service.consultar("dni", "61298912")

        thread = threading.Thread(target=run_first)
        thread.start()
        self.assertTrue(provider.started.wait(timeout=2))
        try:
            busy = service.consultar("dni", "61298912")
            self.assertEqual(busy["status"], 503)
            self.assertEqual(busy["semantic_status"], "provider_busy")
            self.assertEqual(busy["error"]["code"], "provider_busy")
            self.assertEqual(
                busy["error"]["message"],
                "LUNA está procesando otras consultas. Inténtalo nuevamente en unos segundos.",
            )
        finally:
            provider.release.set()
            thread.join(timeout=3)
        self.assertEqual(first_result["value"]["semantic_status"], "success")
        self.assertEqual(provider.max_active, 1)

        recovered = service.consultar("dni", "61298912")
        self.assertEqual(recovered["semantic_status"], "success")

    def test_semaphore_released_after_exception(self):
        config = AppConfig(provider_name="blocking")
        provider = BlockingProvider(fail_once=True)
        provider.release.set()
        service = IdentityService(provider, IdentityNormalizer(config), max_concurrent_requests=1)
        failed = service.consultar("dni", "61298912")
        self.assertEqual(failed["status"], 502)
        self.assertEqual(failed["semantic_status"], "provider_error")
        recovered = service.consultar("dni", "61298912")
        self.assertEqual(recovered["semantic_status"], "success")

    def test_semaphore_released_after_timeout(self):
        response = ProviderResponse(
            502, "/dni/61298912", None, error_code="provider_timeout", error_message="timeout"
        )
        service, _ = make_service(response, max_concurrent=1)
        first = service.consultar("dni", "61298912")
        self.assertEqual(first["error"]["code"], "provider_timeout")
        second = service.consultar("dni", "61298912")
        self.assertEqual(second["semantic_status"], "provider_error")
