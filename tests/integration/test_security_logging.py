from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import unittest

from backend.modules.providers.base import IdentityProvider, ProviderResponse
from tests.integration.helpers import request, start_generic_server, start_identity_server


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


class FakeProvider(IdentityProvider):
    provider_name = "fake"

    def __init__(self):
        self.response = ProviderResponse(
            200,
            "/dni/61298912",
            json.loads((FIXTURES / "dni_success.json").read_text(encoding="utf-8")),
        )

    def fetch(self, tipo, numero):
        return self.response


class SecurityLoggingTests(unittest.TestCase):
    def setUp(self):
        self.handle = start_identity_server(FakeProvider())
        self.addCleanup(self.handle.close)

    def test_post_logs_no_personal_data_or_body(self):
        output = io.StringIO()
        with redirect_stdout(output):
            request(
                self.handle.port,
                "POST",
                "/api/v1/identity/consultar",
                json_body={"tipo": "dni", "numero": "61298912"},
            )
        log = output.getvalue()
        self.assertIn("[LUNA] POST /api/v1/identity/consultar -> 200", log)
        self.assertNotIn("61298912", log)
        self.assertNotIn("JOSUE", log)
        self.assertNotIn("674", log)  # RUC ficticio no presente
        self.assertNotIn("numero", log)
        self.assertNotIn("tipo", log)

    def test_get_legacy_logs_no_query_parameters(self):
        output = io.StringIO()
        with redirect_stdout(output):
            request(self.handle.port, "GET", "/api/consultar?tipo=dni&numero=61298912")
        log = output.getvalue()
        self.assertIn("[LUNA] GET /api/consultar -> 200", log)
        self.assertNotIn("61298912", log)
        self.assertNotIn("numero=", log)
        self.assertNotIn("tipo=", log)

    def test_report_post_logs_no_normalized_body(self):
        output = io.StringIO()
        with redirect_stdout(output):
            request(
                self.handle.port,
                "POST",
                "/api/v1/reports/pdf",
                json_body={
                    "normalized": {
                        "tipo": "dni",
                        "fields": {
                            "dni": "61298912",
                            "nombres": "JOSUE DAVID",
                            "apellidoPaterno": "RODRIGUEZ",
                            "nombreCompleto": "JOSUE DAVID RODRIGUEZ",
                        },
                    }
                },
            )
        log = output.getvalue()
        self.assertIn("[LUNA] POST /api/v1/reports/pdf -> 200", log)
        self.assertNotIn("61298912", log)
        self.assertNotIn("JOSUE", log)

    def test_internal_error_log_has_no_exception_message_or_secrets(self):
        handle = start_generic_server(
            lambda server: server.add_route(
                "/api/secret-fail",
                lambda _q: (_ for _ in ()).throw(
                    RuntimeError("Authorization: Bearer secret-token dni 61298912")
                ),
            )
        )
        self.addCleanup(handle.close)
        output = io.StringIO()
        with redirect_stdout(output):
            status, _, data = request(handle.port, "GET", "/api/secret-fail")
        self.assertEqual(status, 500)
        log = output.getvalue()
        self.assertNotIn("secret-token", log)
        self.assertNotIn("61298912", log)
        self.assertNotIn("Authorization", log)
        body = data.decode("utf-8")
        self.assertNotIn("secret-token", body)
        self.assertNotIn("61298912", body)
        self.assertNotIn("RuntimeError", body)
