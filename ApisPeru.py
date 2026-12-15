from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import urllib.error
import urllib.parse
import urllib.request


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

HOST = "127.0.0.1"
PORT = 8000
BASE_URL = os.getenv(
    "APISPERU_BASE_URL", "https://dniruc.apisperu.com/api/v1"
).rstrip("/")
TOKEN = os.getenv("APISPERU_TOKEN", "")

CAMPOS_OFICIALES = {
    "dni": [
        "dni",
        "nombres",
        "apellidoPaterno",
        "apellidoMaterno",
        "codVerifica",
    ],
    "ruc": [
        "ruc",
        "razonSocial",
        "nombreComercial",
        "telefonos",
        "estado",
        "condicion",
        "direccion",
        "departamento",
        "provincia",
        "distrito",
        "ubigeo",
        "capital",
    ],
}
PALABRAS_FOTO = ("foto", "photo", "imagen", "image", "avatar", "picture")

MIME_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
}


def detectar_foto(data: dict):
  if not isinstance(data, dict):
    return None, None
  for k, v in data.items():
    if not isinstance(v, str):
      continue
    if any(p in k.lower() for p in PALABRAS_FOTO) or len(v) > 500:
      if v.startswith(("http://", "https://", "data:image/")):
        return k, v
      if len(v) > 500:
        return k, f"data:image/jpeg;base64,{v}"
  return None, None


class ApiHandler(BaseHTTPRequestHandler):

  def _send_json(self, status: int, body: dict) -> None:
    raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
    self.send_response(status)
    self.send_header("Content-Type", "application/json; charset=utf-8")
    self.send_header("Content-Length", str(len(raw)))
    self.end_headers()
    self.wfile.write(raw)

  def _send_static(self, filename: str) -> None:
    target = (STATIC_DIR / filename).resolve()
    if not str(target).startswith(str(STATIC_DIR.resolve())) or not target.is_file():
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
      tipo = qs.get("tipo", ["dni"])[0]
      numero = qs.get("numero", [""])[0]

      url = f"{BASE_URL}/{tipo}/{numero}"
      req = urllib.request.Request(
          url,
          headers={
              "Authorization": f"Bearer {TOKEN}",
              "Accept": "application/json",
          },
          method="GET",
      )

      try:
        with urllib.request.urlopen(req, timeout=10) as resp:
          data = json.loads(resp.read().decode("utf-8"))
          foto_campo, foto_src = detectar_foto(data)
          self._send_json(
              200,
              {
                  "status": resp.status,
                  "data": data,
                  "campos_oficiales": CAMPOS_OFICIALES.get(tipo, []),
                  "foto_campo": foto_campo,
                  "foto_src": foto_src,
              },
          )
      except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="replace")
        try:
          err_json = json.loads(err_body)
        except Exception:
          err_json = {"error": err_body}
        self._send_json(200, {"status": e.code, "data": err_json})
      except Exception as e:
        self._send_json(500, {"status": 500, "data": {"error": str(e)}})
      return

    self.send_error(404)

  def log_message(self, format, *args) -> None:
    if "/api/" in args[0]:
      super().log_message(format, *args)


if __name__ == "__main__":
  if not TOKEN or TOKEN == "TU_TOKEN_AQUI":
    print("[!] Advertencia: No se encontró APISPERU_TOKEN válido en .env.")
  server = HTTPServer((HOST, PORT), ApiHandler)
  print(f"Inspector listo en: http://{HOST}:{PORT} -> {BASE_URL}")
  try:
    server.serve_forever()
  except KeyboardInterrupt:
    print("\nServidor detenido.")
