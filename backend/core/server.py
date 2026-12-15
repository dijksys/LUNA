from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
import urllib.parse


MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
}


class LunaRequestHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, body: dict) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _send_binary(self, status: int, raw: bytes, headers: dict | None = None) -> None:
        hdrs = dict(headers or {})
        content_type = hdrs.pop("Content-Type", "application/octet-stream")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        for key, value in hdrs.items():
            if key.lower() != "content-length":
                self.send_header(key, value)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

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
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        routes = self.server.routes

        if path in routes:
            query = urllib.parse.parse_qs(parsed.query)
            try:
                result = routes[path](query)
                if len(result) == 3:
                    status, body, headers = result
                else:
                    status, body = result
                    headers = {}
            except Exception as exc:
                status, body, headers = 500, {"status": 500, "error": str(exc)}, {}
            if not isinstance(status, int) or not 100 <= status <= 599:
                status = 200
            if isinstance(body, (bytes, bytearray)):
                self._send_binary(status, bytes(body), headers)
            else:
                self._send_json(status, body)
            return

        if path == "/":
            self._send_static("index.html")
            return

        self._send_static(path.lstrip("/"))

    def log_message(self, format, *args) -> None:
        if "/api/" in args[0]:
            super().log_message(format, *args)


class HttpServer(HTTPServer):
    def __init__(self, host: str, port: int, frontend_dir: Path) -> None:
        super().__init__((host, port), LunaRequestHandler)
        self.frontend_dir = Path(frontend_dir)
        self.routes = {}

    def add_route(self, path: str, handler) -> None:
        self.routes[path] = handler
