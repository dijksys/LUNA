import unittest

from tests.integration.helpers import parse_json, request, start_generic_server


def setup_routes(server):
    server.add_post_route("/api/test", lambda _q, payload: (200, {"ok": True, "payload": payload}))
    server.add_route("/api/boom", lambda _q: (_ for _ in ()).throw(RuntimeError("secret internal detail")))
    server.add_post_route(
        "/api/boom-post",
        lambda _q, _p: (_ for _ in ()).throw(ValueError("secret post detail 61298912")),
    )


class ServerRequestTests(unittest.TestCase):
    def setUp(self):
        self.handle = start_generic_server(setup_routes)
        self.addCleanup(self.handle.close)

    def test_valid_post_object(self):
        status, _, data = request(
            self.handle.port, "POST", "/api/test", json_body={"tipo": "dni", "numero": "61298912"}
        )
        body = parse_json(data)
        self.assertEqual(status, 200)
        self.assertEqual(body["payload"]["numero"], "61298912")

    def test_invalid_json_returns_controlled_error(self):
        status, _, data = request(
            self.handle.port, "POST", "/api/test",
            raw_body=b"{bad json", headers={"Content-Type": "application/json"},
        )
        body = parse_json(data)
        self.assertEqual(status, 400)
        self.assertEqual(body["error"]["code"], "invalid_json")
        self.assertIn("message", body["error"])

    def test_non_object_json_rejected(self):
        status, _, data = request(self.handle.port, "POST", "/api/test", json_body=["dni", "123"])
        body = parse_json(data)
        self.assertEqual(status, 400)
        self.assertEqual(body["error"]["code"], "invalid_payload")

    def test_oversized_body_rejected_with_413(self):
        big = b'{"data":"' + b"x" * (20 * 1024) + b'"}'
        status, _, data = request(
            self.handle.port, "POST", "/api/test",
            raw_body=big, headers={"Content-Type": "application/json"},
        )
        body = parse_json(data)
        self.assertEqual(status, 413)
        self.assertEqual(body["error"]["code"], "payload_too_large")

    def test_invalid_utf8_rejected(self):
        status, _, data = request(
            self.handle.port, "POST", "/api/test",
            raw_body=b"\xff\xfe", headers={"Content-Type": "application/json"},
        )
        body = parse_json(data)
        self.assertEqual(status, 400)
        self.assertEqual(body["error"]["code"], "invalid_encoding")

    def test_unknown_post_route(self):
        status, _, data = request(self.handle.port, "POST", "/api/desconocida", json_body={})
        body = parse_json(data)
        self.assertEqual(status, 404)
        self.assertEqual(body["error"]["code"], "not_found")

    def test_internal_get_error_not_leaked(self):
        status, _, data = request(self.handle.port, "GET", "/api/boom")
        body = parse_json(data)
        self.assertEqual(status, 500)
        self.assertEqual(body["error"]["code"], "internal_error")
        self.assertNotIn("secret internal detail", data.decode("utf-8"))
        self.assertEqual(
            body["error"]["message"],
            "Se produjo un error interno al procesar la solicitud.",
        )

    def test_internal_post_error_not_leaked(self):
        status, _, data = request(self.handle.port, "POST", "/api/boom-post", json_body={"x": 1})
        body = parse_json(data)
        self.assertEqual(status, 500)
        self.assertEqual(body["error"]["code"], "internal_error")
        self.assertNotIn("secret post detail", data.decode("utf-8"))
        self.assertNotIn("61298912", data.decode("utf-8"))

    def test_favicon_no_content(self):
        status, headers, data = request(self.handle.port, "GET", "/favicon.ico")
        self.assertEqual(status, 204)
        self.assertEqual(data, b"")
        self.assertEqual(headers.get("content-length"), "0")

    def test_documentacion_clean_route(self):
        status, headers, data = request(self.handle.port, "GET", "/documentacion")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers["content-type"])
        self.assertIn(b"<!DOCTYPE html>", data)

    def test_static_path_traversal_blocked(self):
        status, _, _ = request(self.handle.port, "GET", "/../backend/main.py")
        self.assertEqual(status, 404)
