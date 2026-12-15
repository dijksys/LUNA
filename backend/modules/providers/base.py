from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any


@dataclass
class ProviderResponse:
    status: int
    endpoint: str
    raw: Any


class IdentityProvider(ABC):
    provider_name: str

    @abstractmethod
    def fetch(self, tipo: str, numero: str) -> ProviderResponse:
        raise NotImplementedError
