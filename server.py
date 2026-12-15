from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import urllib.parse

from adapter import IdentityProviderAdapter


def load_dotenv(filepath: Path) -> None:
    if not filepath.is_file():
        return
    for raw_line in filepath.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
load_dotenv(BASE_DIR / ".env")

HOST = os.getenv("SERVER_HOST", "127.0.0.1").strip()
PORT = int(os.getenv("SERVER_PORT", "8000") or "8000")
ADAPTER = IdentityProviderAdapter()

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
}


class LunaHandler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, body: dict) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _send_static(self, filename: str) -> None:
        target = (STATIC_DIR / filename).resolve()
        static_root = STATIC_DIR.resolve()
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

        if path == "/":
            self._send_static("index.html")
            return
        if path in ("/styles.css", "/app.js"):
            self._send_static(path.lstrip("/"))
            return

        if path == "/api/consultar":
            qs = urllib.parse.parse_qs(parsed.query)
            tipo = qs.get("tipo", [""])[0].strip().lower()
            numero = qs.get("numero", [""])[0].strip()

            if tipo not in ("dni", "ruc") or not numero.isdigit():
                self._send_json(
                    400,
                    {
                        "status": 400,
                        "provider": ADAPTER.provider,
                        "endpoint": "",
                        "raw": {"error": "Parámetros inválidos: tipo debe ser dni o ruc y numero solo dígitos."},
                        "normalized": None,
                    },
                )
                return

            result = ADAPTER.query(tipo, numero)
            status = result.get("status", 200)
            if not isinstance(status, int) or not 100 <= status <= 599:
                status = 200
            self._send_json(status, result)
            return

        self.send_error(404)

    def log_message(self, format, *args) -> None:
        if "/api/" in args[0]:
            super().log_message(format, *args)


if __name__ == "__main__":
    if not ADAPTER.token or ADAPTER.token == "tu_token_aqui":
        print("[!] Advertencia: PROVIDER_TOKEN no está configurado en .env.")
    server = HTTPServer((HOST, PORT), LunaHandler)
    print(f"Inspector LUNA listo en: http://{HOST}:{PORT} -> {ADAPTER.provider} ({ADAPTER.base_url})")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
