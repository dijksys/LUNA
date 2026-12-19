from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import urllib.parse


MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
}

MAX_POST_BODY = 16 * 1024


def error_payload(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


class LunaRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _write_body(self, raw: bytes) -> None:
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, status: int, body: dict, headers: dict | None = None) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        hdrs = dict(headers or {})
        content_type = hdrs.pop("Content-Type", "application/json; charset=utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        for key, value in hdrs.items():
            if key.lower() != "content-length":
                self.send_header(key, value)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Connection", "close")
        self.end_headers()
        self._write_body(raw)

    def _send_error_json(self, status: int, code: str, message: str) -> None:
        self._send_json(status, error_payload(code, message))

    def _send_internal_error(self) -> None:
        self._send_error_json(500, "internal_error", "Se produjo un error interno al procesar la solicitud.")

    def _send_binary(self, status: int, raw: bytes, headers: dict | None = None) -> None:
        hdrs = dict(headers or {})
        content_type = hdrs.pop("Content-Type", "application/octet-stream")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        for key, value in hdrs.items():
            if key.lower() != "content-length":
                self.send_header(key, value)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Connection", "close")
        self.end_headers()
        self._write_body(raw)

    def _send_no_content(self) -> None:
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.send_header("Connection", "close")
        self.end_headers()

    def _send_static(self, filename: str) -> None:
        static_root = self.server.frontend_dir.resolve()
        target = (static_root / filename).resolve()
        if static_root not in target.parents or not target.is_file():
            self.send_error(404)
            return
        content_type = MIME_TYPES.get(target.suffix, "application/octet-stream")
        raw = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Connection", "close")
        self.end_headers()
        self._write_body(raw)

    def _send_route_result(self, result) -> None:
        if len(result) == 3:
            status, body, headers = result
        else:
            status, body = result
            headers = {}
        if not isinstance(status, int) or not 100 <= status <= 599:
            status = 200
        if isinstance(body, (bytes, bytearray)):
            self._send_binary(status, bytes(body), headers)
        else:
            self._send_json(status, body, headers)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        routes = self.server.routes

        if path == "/favicon.ico":
            self._send_no_content()
            return

        if path in routes:
            query = urllib.parse.parse_qs(parsed.query)
            try:
                self._send_route_result(routes[path](query))
            except Exception as exc:
                print(f"[LUNA] internal error: {type(exc).__name__}", flush=True)
                self._send_internal_error()
            return

        if path == "/":
            self._send_static("index.html")
            return

        if path in ("/documentacion", "/documentacion/"):
            self._send_static("documentacion.html")
            return

        self._send_static(path.lstrip("/"))

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        routes_post = self.server.routes_post

        if path not in routes_post:
            self._send_error_json(404, "not_found", "Ruta no encontrada.")
            return

        raw_length = self.headers.get("Content-Length")
        try:
            length = int(raw_length) if raw_length is not None else 0
        except (TypeError, ValueError):
            self._send_error_json(400, "invalid_content_length", "Content-Length inválido.")
            return
        if length < 0:
            self._send_error_json(400, "invalid_content_length", "Content-Length inválido.")
            return
        if length > MAX_POST_BODY:
            self._send_error_json(413, "payload_too_large", "El cuerpo de la solicitud excede el límite permitido.")
            return

        try:
            raw_body = self.rfile.read(length) if length else b""
        except Exception:
            self._send_error_json(400, "invalid_body", "No se pudo leer el cuerpo de la solicitud.")
            return

        try:
            text_body = raw_body.decode("utf-8")
        except UnicodeDecodeError:
            self._send_error_json(400, "invalid_encoding", "El cuerpo debe estar codificado en UTF-8.")
            return

        try:
            payload = json.loads(text_body)
        except json.JSONDecodeError:
            self._send_error_json(400, "invalid_json", "El cuerpo de la solicitud no es un JSON válido.")
            return

        if not isinstance(payload, dict):
            self._send_error_json(400, "invalid_payload", "El cuerpo JSON debe ser un objeto.")
            return

        query = urllib.parse.parse_qs(parsed.query)
        try:
            self._send_route_result(routes_post[path](query, payload))
        except Exception as exc:
            print(f"[LUNA] internal error: {type(exc).__name__}", flush=True)
            self._send_internal_error()

    def log_message(self, format, *args) -> None:
        requestline = str(args[0]) if args else ""
        parts = requestline.split()
        if len(parts) < 2:
            return
        method = parts[0].upper()
        target = parts[1]
        path = urllib.parse.urlsplit(target).path
        if "/api/" in path:
            code = args[1] if len(args) > 1 else "-"
            print(f"[LUNA] {method} {path} -> {code}", flush=True)


class HttpServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, host: str, port: int, frontend_dir: Path) -> None:
        super().__init__((host, port), LunaRequestHandler)
        self.frontend_dir = Path(frontend_dir)
        self.routes = {}
        self.routes_post = {}

    def add_route(self, path: str, handler) -> None:
        self.routes[path] = handler

    def add_post_route(self, path: str, handler) -> None:
        self.routes_post[path] = handler
