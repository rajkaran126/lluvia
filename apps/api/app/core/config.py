from functools import lru_cache
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: Literal["development", "test", "staging", "production"] = "development"
    database_url: str = "sqlite+aiosqlite:///./lluvia-dev.db"
    cors_origins: str = "http://localhost:3000,http://localhost:8081"

    supabase_url: str = ""
    supabase_jwt_secret: str = ""
    supabase_service_role_key: str = ""  # server-side only; never sent to clients
    supabase_jwt_audience: str = "authenticated"

    # Development media storage (LocalMediaStore). Production uses the private Supabase bucket.
    media_dir: str = "./.media"
    media_signing_secret: str = ""  # empty -> a random per-process secret (dev URLs expire on restart)

    auth_dev_bypass: bool = False
    dev_auto_seed: bool = False

    @model_validator(mode="after")
    def _guard_dev_only_switches(self) -> "Settings":
        if self.auth_dev_bypass and self.app_env not in ("development", "test"):
            raise ValueError("AUTH_DEV_BYPASS may only be enabled when APP_ENV is development or test")
        if self.dev_auto_seed and self.app_env not in ("development", "test"):
            raise ValueError("DEV_AUTO_SEED may only be enabled when APP_ENV is development or test")
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
