import json
from pathlib import Path
import threading
import unittest

from backend.modules.providers.base import IdentityProvider, ProviderResponse
from tests.integration.helpers import parse_json, request, start_identity_server


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


class BlockingProvider(IdentityProvider):
    provider_name = "blocking"

    def __init__(self):
        self.started = threading.Event()
        self.release = threading.Event()

    def fetch(self, tipo, numero):
        self.started.set()
        self.release.wait(timeout=5)
        data = json.loads((FIXTURES / "dni_success.json").read_text(encoding="utf-8"))
        return ProviderResponse(200, "/dni/" + numero, data, provider_ms=1.0)


class ConcurrencyApiTests(unittest.TestCase):
    def test_provider_busy_returns_503_retry_after_and_recovers(self):
        provider = BlockingProvider()
        handle = start_identity_server(provider, max_concurrent=1)
        self.addCleanup(handle.close)

        first_response = {}

        def first_request():
            first_response["result"] = request(
                handle.port,
                "POST",
                "/api/v1/identity/consultar",
                json_body={"tipo": "dni", "numero": "61298912"},
            )

        thread = threading.Thread(target=first_request)
        thread.start()
        self.assertTrue(provider.started.wait(timeout=2))
        try:
            status, headers, data = request(
                handle.port,
                "POST",
                "/api/v1/identity/consultar",
                json_body={"tipo": "dni", "numero": "61298912"},
            )
            body = parse_json(data)
            self.assertEqual(status, 503)
            self.assertEqual(headers.get("retry-after"), "2")
            self.assertEqual(body["semantic_status"], "provider_busy")
            self.assertEqual(body["error"]["code"], "provider_busy")
        finally:
            provider.release.set()
            thread.join(timeout=3)

        status, _, data = first_response["result"]
        self.assertEqual(status, 200)
        self.assertEqual(parse_json(data)["semantic_status"], "success")

        provider.release.clear()
        provider.release.set()
        status, headers, data = request(
            handle.port,
            "POST",
            "/api/v1/identity/consultar",
            json_body={"tipo": "dni", "numero": "61298912"},
        )
        self.assertEqual(status, 200)
        body = parse_json(data)
        self.assertEqual(body["semantic_status"], "success")
        self.assertEqual(body["endpoint"], "/dni/••••8912")
