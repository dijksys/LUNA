import json
from pathlib import Path
import unittest

from backend.modules.providers.base import IdentityProvider, ProviderResponse
from tests.integration.helpers import parse_json, request, start_identity_server


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


class FakeProvider(IdentityProvider):
    provider_name = "fake"

    def __init__(self, response):
        self.response = response

    def fetch(self, tipo, numero):
        return self.response


class IdentityApiIntegrationTests(unittest.TestCase):
    def _start(self, response):
        handle = start_identity_server(FakeProvider(response))
        self.addCleanup(handle.close)
        return handle

    def test_post_identity_success_contract(self):
        handle = self._start(
            ProviderResponse(200, "/dni/61298912", fixture("dni_success.json"), provider_ms=12.5)
        )
        status, headers, data = request(
            handle.port, "POST", "/api/v1/identity/consultar",
            json_body={"tipo": "dni", "numero": "61298912"},
        )
        body = parse_json(data)
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers["content-type"])
        self.assertEqual(body["semantic_status"], "success")
        self.assertEqual(body["status"], 200)
        self.assertEqual(body["provider"], "fake")
        self.assertEqual(body["timings"]["provider_ms"], 12.5)
        self.assertIn("luna_ms", body["timings"])
        self.assertEqual(body["normalization"]["mapped_fields"], 7)
        self.assertIsNone(body["error"])
        self.assertEqual(body["normalized"]["fields"]["nombres"], "JOSUE DAVID")

    def test_get_legacy_compatibility(self):
        handle = self._start(
            ProviderResponse(200, "/dni/61298912", fixture("dni_success.json"))
        )
        status, _, data = request(handle.port, "GET", "/api/v1/identity/consultar?tipo=dni&numero=61298912")
        body = parse_json(data)
        self.assertEqual(status, 200)
        self.assertEqual(body["semantic_status"], "success")

    def test_post_invalid_document_returns_semantic_invalid_request(self):
        handle = self._start(ProviderResponse(200, "/dni/61298912", fixture("dni_success.json")))
        status, _, data = request(
            handle.port, "POST", "/api/v1/identity/consultar",
            json_body={"tipo": "dni", "numero": "123"},
        )
        body = parse_json(data)
        self.assertEqual(status, 400)
        self.assertEqual(body["semantic_status"], "invalid_request")
        self.assertEqual(body["error"]["code"], "invalid_request")
        self.assertIsNone(body["normalized"])

    def test_get_without_valid_params(self):
        handle = self._start(ProviderResponse(200, "/dni/61298912", fixture("dni_success.json")))
        status, _, data = request(handle.port, "GET", "/api/v1/identity/consultar")
        body = parse_json(data)
        self.assertEqual(status, 400)
        self.assertEqual(body["semantic_status"], "invalid_request")

    def test_not_found_provider_response(self):
        handle = self._start(
            ProviderResponse(404, "/dni/61298912", fixture("provider_not_found.json"))
        )
        status, _, data = request(
            handle.port, "POST", "/api/v1/identity/consultar",
            json_body={"tipo": "dni", "numero": "61298912"},
        )
        body = parse_json(data)
        self.assertEqual(status, 404)
        self.assertEqual(body["semantic_status"], "not_found")
        self.assertEqual(body["raw"], fixture("provider_not_found.json"))

    def test_report_pdf_post_success_and_partial(self):
        handle = self._start(
            ProviderResponse(200, "/dni/61298912", fixture("dni_partial.json"))
        )
        status, _, data = request(
            handle.port, "POST", "/api/v1/identity/consultar",
            json_body={"tipo": "dni", "numero": "61298912"},
        )
        body = parse_json(data)
        self.assertEqual(body["semantic_status"], "partial")
        status, headers, pdf = request(
            handle.port, "POST", "/api/v1/reports/pdf",
            json_body={"normalized": body["normalized"], "semantic_status": "partial"},
        )
        self.assertEqual(status, 200)
        self.assertIn("application/pdf", headers["content-type"])
        self.assertTrue(pdf.startswith(b"%PDF-1.4"))
        self.assertTrue(pdf.endswith(b"%%EOF"))
        self.assertIn("Información parcial".encode("cp1252"), pdf)

    def test_report_pdf_rejects_mapping_error(self):
        handle = self._start(ProviderResponse(200, "/dni/61298912", {"foo": "bar"}))
        status, _, data = request(
            handle.port, "POST", "/api/v1/reports/pdf",
            json_body={
                "normalized": {"tipo": "dni", "fields": {"dni": "61298912"}, "mappings": {"dni": "computed"}},
                "semantic_status": "mapping_error",
            },
        )
        body = parse_json(data)
        self.assertEqual(status, 400)
        self.assertEqual(body["error"]["code"], "report_not_available")

    def test_report_pdf_get_legacy_fallback(self):
        handle = self._start(
            ProviderResponse(200, "/dni/61298912", fixture("dni_success.json"))
        )
        status, headers, pdf = request(
            handle.port, "GET", "/api/v1/reports/pdf?tipo=dni&numero=61298912"
        )
        self.assertEqual(status, 200)
        self.assertIn("application/pdf", headers["content-type"])
        self.assertTrue(pdf.startswith(b"%PDF-1.4"))
