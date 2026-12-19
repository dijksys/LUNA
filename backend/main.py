from pathlib import Path
import sys

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from backend.core.config import AppConfig, ConfigError, load_dotenv
from backend.core.server import HttpServer
from backend.modules.identity.contracts import IdentityNormalizer
from backend.modules.identity.router import IdentityRouter
from backend.modules.identity.service import IdentityService
from backend.modules.providers.http_adapter import ConfigurableHttpProvider
from backend.modules.reports.router import ReportRouter
from backend.modules.reports.service import ReportService


LUNA_VERSION = "1.0.0"


def health_payload() -> dict:
    return {
        "status": "ok",
        "service": "LUNA",
        "version": LUNA_VERSION,
    }


def config_diagnostics(config: AppConfig) -> dict:
    errors, warnings = config.validate()
    return {
        "status": "ok",
        "server": {
            "running": True,
            "host": config.server_host,
            "port": config.server_port,
        },
        "provider": {
            "name": config.provider_name,
            "base_url": config.provider_base_url or None,
            "dni_path": config.provider_dni_path,
            "ruc_path": config.provider_ruc_path,
            "health_path": config.provider_health_path or None,
            "health_configured": bool(config.provider_health_path),
            "health_auth_required": config.provider_health_auth_required,
            "authentication": {
                "type": config.provider_auth_type,
                "key_configured": bool(str(config.provider_auth_key or "").strip()),
                "token_configured": bool(config.provider_token)
                and config.provider_token != "tu_token_aqui",
            },
            "max_concurrent_requests": config.provider_max_concurrent_requests,
            "mappings": {
                "dni": sorted(config.dni_map.keys()),
                "ruc": sorted(config.ruc_map.keys()),
            },
        },
        "validation": {
            "valid": not errors,
            "errors": errors,
            "warnings": warnings,
        },
    }


def create_app(config: AppConfig | None = None) -> tuple[HttpServer, AppConfig]:
    if config is None:
        load_dotenv(BASE_DIR / ".env")
        config = AppConfig.from_env()

    errors, warnings = config.validate()
    for warning in warnings:
        print(warning)
    if errors:
        raise ConfigError("\n".join(errors))

    provider = ConfigurableHttpProvider(config)
    normalizer = IdentityNormalizer(config)
    service = IdentityService(
        provider,
        normalizer,
        max_concurrent_requests=config.provider_max_concurrent_requests,
    )
    report_service = ReportService(service)
    server = HttpServer(config.server_host, config.server_port, BASE_DIR / "frontend")
    IdentityRouter(service).register(server)
    ReportRouter(report_service).register(server)
    server.add_route("/api/v1/meta", lambda _query: (
        200,
        {
            "author": {"name": config.app_author_name, "url": config.app_author_url},
            "repo": {"name": config.app_repo_name, "url": config.app_repo_url},
        },
    ))
    server.add_route("/api/v1/health", lambda _query: (200, health_payload()))
    server.add_route("/api/v1/diagnostics/config", lambda _query: (200, config_diagnostics(config)))
    server.add_post_route(
        "/api/v1/diagnostics/provider",
        lambda _query, _payload: (200, provider.diagnose_health()),
    )
    return server, config


def main() -> None:
    try:
        server, config = create_app()
    except ConfigError as exc:
        for line in str(exc).splitlines():
            print(line)
        raise SystemExit(1)

    print(
        f"Inspector LUNA listo en: http://{config.server_host}:{config.server_port} "
        f"-> {config.provider_name} ({config.provider_base_url})"
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")


if __name__ == "__main__":
    main()
