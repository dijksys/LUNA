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
    service = IdentityService(provider, normalizer)
    report_service = ReportService(service)
    server = HttpServer(config.server_host, config.server_port, BASE_DIR / "frontend")
    IdentityRouter(service).register(server)
    ReportRouter(report_service).register(server)
    server.add_route(
        "/api/v1/meta",
        lambda _query: (
            200,
            {
                "author": {"name": config.app_author_name, "url": config.app_author_url},
                "repo": {"name": config.app_repo_name, "url": config.app_repo_url},
            },
        ),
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
