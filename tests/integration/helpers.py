import http.client
import json
from pathlib import Path
import threading

from backend.core.config import AppConfig
from backend.core.server import HttpServer
from backend.modules.identity.contracts import IdentityNormalizer
from backend.modules.identity.router import IdentityRouter
from backend.modules.identity.service import IdentityService
from backend.modules.reports.router import ReportRouter
from backend.modules.reports.service import ReportService


FRONTEND_DIR = Path(__file__).resolve().parents[2] / "frontend"


class ServerHandle:
    def __init__(self, server, thread):
        self.server = server
        self.thread = thread
        self.port = server.server_address[1]

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)


def start_identity_server(provider, config=None, max_concurrent=4):
    config = config or AppConfig(provider_name="fake")
    service = IdentityService(provider, IdentityNormalizer(config), max_concurrent_requests=max_concurrent)
    report_service = ReportService(service)
    server = HttpServer("127.0.0.1", 0, FRONTEND_DIR)
    IdentityRouter(service).register(server)
    ReportRouter(report_service).register(server)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return ServerHandle(server, thread)


def start_generic_server(setup=None):
    server = HttpServer("127.0.0.1", 0, FRONTEND_DIR)
    if setup:
        setup(server)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return ServerHandle(server, thread)


def request(port, method, path, raw_body=None, json_body=None, headers=None):
    req_headers = dict(headers or {})
    body = raw_body
    if json_body is not None:
        body = json.dumps(json_body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request(method, path, body=body, headers=req_headers)
        resp = conn.getresponse()
        data = resp.read()
        resp_headers = {k.lower(): v for k, v in resp.getheaders()}
        return resp.status, resp_headers, data
    finally:
        conn.close()


def parse_json(data):
    return json.loads(data.decode("utf-8"))
