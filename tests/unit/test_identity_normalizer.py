import json
import unittest
from pathlib import Path

from backend.core.config import AppConfig
from backend.modules.identity.contracts import IdentityNormalizer


FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"


def fixture(name):
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


class IdentityNormalizerTests(unittest.TestCase):
    def setUp(self):
        self.config = AppConfig()
        self.normalizer = IdentityNormalizer(self.config)

    def test_dni_complete(self):
        raw = fixture("dni_success.json")
        result = self.normalizer.normalize("dni", raw, "61298912")
        self.assertEqual(result["fields"]["nombres"], "JOSUE DAVID")
        self.assertEqual(result["mappings"]["dni"], "dni")
        coverage = self.normalizer.coverage("dni", result)
        self.assertEqual(coverage["mapped_fields"], 7)
        self.assertEqual(coverage["total_fields"], 7)
        self.assertEqual(coverage["coverage_percent"], 100.0)
        self.assertEqual(coverage["missing_fields"], [])

    def test_dni_partial_and_computed_fields_excluded_from_coverage(self):
        raw = fixture("dni_partial.json")
        result = self.normalizer.normalize("dni", raw, "61298912")
        self.assertEqual(result["fields"]["dni"], "61298912")
        self.assertEqual(result["mappings"]["dni"], "computed")
        self.assertEqual(result["fields"]["nombreCompleto"], "JOSUE DAVID PERALTA")
        self.assertEqual(result["mappings"]["nombreCompleto"], "computed")
        self.assertIsNone(result["fields"]["apellidoPaterno"])
        coverage = self.normalizer.coverage("dni", result)
        self.assertEqual(coverage["mapped_fields"], 2)
        self.assertIn("dni", coverage["missing_fields"])
        self.assertIn("nombreCompleto", coverage["missing_fields"])
        self.assertIn("apellidoPaterno", coverage["missing_fields"])
        self.assertNotIn("nombres", coverage["missing_fields"])
        self.assertNotIn("apellidoMaterno", coverage["missing_fields"])

    def test_ruc_complete(self):
        raw = fixture("ruc_success.json")
        result = self.normalizer.normalize("ruc", raw, "20123456789")
        coverage = self.normalizer.coverage("ruc", result)
        self.assertEqual(coverage["mapped_fields"], 12)
        self.assertEqual(coverage["coverage_percent"], 100.0)
        self.assertEqual(result["fields"]["razonSocial"], "EMPRESA DEMO S.A.C.")

    def test_ruc_partial(self):
        raw = {"razonSocial": "SOLO RAZON"}
        result = self.normalizer.normalize("ruc", raw, "20123456789")
        self.assertEqual(result["fields"]["ruc"], "20123456789")
        self.assertEqual(result["mappings"]["ruc"], "computed")
        coverage = self.normalizer.coverage("ruc", result)
        self.assertEqual(coverage["mapped_fields"], 1)
        self.assertIn("ruc", coverage["missing_fields"])

    def test_nested_data_root_and_dot_aliases(self):
        config = AppConfig(
            provider_data_root="data.persona",
            dni_map={
                "dni": ["document_number"],
                "nombres": ["first_name"],
                "apellidoPaterno": ["first_last_name"],
                "apellidoMaterno": ["second_last_name"],
                "nombreCompleto": ["full_name"],
                "codVerifica": ["check_digit"],
                "codVerificaLetra": ["check_digit_letter"],
            },
        )
        normalizer = IdentityNormalizer(config)
        raw = fixture("provider_nested.json")
        result = normalizer.normalize("dni", raw, "61298912")
        self.assertEqual(result["fields"]["nombres"], "JOSUE DAVID")
        self.assertEqual(result["fields"]["nombreCompleto"], "JOSUE DAVID RODRIGUEZ PERALTA")
        self.assertEqual(result["mappings"]["dni"], "document_number")
        self.assertIsNone(result["fields"]["codVerifica"])

    def test_multiple_aliases_and_null_values(self):
        config = AppConfig(
            dni_map={
                **AppConfig().dni_map,
                "nombres": ["first_name", "nombres"],
            }
        )
        normalizer = IdentityNormalizer(config)
        result = normalizer.normalize("dni", {"first_name": "", "nombres": None}, "61298912")
        self.assertIsNone(result["fields"]["nombres"])
        self.assertNotIn("nombres", result["mappings"])

    def test_invalid_root_returns_empty_mapping(self):
        raw = ["no", "es", "objeto"]
        result = self.normalizer.normalize("dni", raw, "61298912")
        self.assertEqual(result["mappings"], {"dni": "computed"})
        coverage = self.normalizer.coverage("dni", result)
        self.assertEqual(coverage["mapped_fields"], 0)
