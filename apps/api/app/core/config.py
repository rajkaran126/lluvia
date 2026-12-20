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

    # Links in emails and consent pages.
    public_web_url: str = "http://localhost:3000"
    public_api_url: str = "http://localhost:8000"
    # Signs unsubscribe links. Empty -> random per process (development only; links break on restart).
    link_signing_secret: str = ""

    # AI greetings (spec §30.5): Gemini first, Groq as fallback. With neither key, development and test
    # use a labelled sample-text generator; other environments report AI as unavailable.
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    groq_api_key: str = ""
    groq_model: str = "llama-3.3-70b-versatile"
    ai_timeout_seconds: float = 25.0
    # Semantic search: "auto" uses Gemini embeddings when GEMINI_API_KEY is set, otherwise (development
    # only) a labelled word-hashing stand-in. "none" turns semantic search off.
    embedding_provider: str = "auto"
    gemini_embedding_model: str = "gemini-embedding-001"
    # Voice greetings (spec §22.2): Google Cloud Text-to-Speech with an API key restricted to that API.
    # Empty -> text-to-speech is reported as unavailable (there is no simulated speech). Recording and
    # uploading audio work without it.
    google_tts_api_key: str = ""
    tts_timeout_seconds: float = 20.0

    # Billing (spec §29). Web: Razorpay Subscriptions with plans created in the Razorpay dashboard.
    # With no Razorpay keys, development offers a clearly simulated checkout (no money moves); other
    # environments report web payments as unavailable.
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""
    razorpay_plan_monthly: str = ""
    razorpay_plan_yearly: str = ""
    billing_grace_days: int = 7
    # Google Play Billing: the app's package, the subscription product IDs, a service account with
    # "View financial data" + "Manage orders" (JSON key file path), and a secret for the Pub/Sub push URL.
    google_play_package_name: str = ""
    google_play_product_monthly: str = "lluvia_plus_monthly"
    google_play_product_yearly: str = "lluvia_plus_yearly"
    google_play_service_account_file: str = ""
    google_play_rtdn_token: str = ""
    # App Store: bundle ID, product IDs, and Apple Root CA - G3 (download AppleRootCA-G3.cer from
    # apple.com/certificateauthority) used to verify signed transactions and server notifications.
    apple_bundle_id: str = ""
    apple_product_monthly: str = "lluvia_plus_monthly"
    apple_product_yearly: str = "lluvia_plus_yearly"
    apple_root_ca_file: str = ""

    # Video rendering (spec §22.4). Path to FFmpeg, or empty to look for `ffmpeg` on PATH. Without FFmpeg,
    # slideshow videos are reported as unavailable.
    ffmpeg_path: str = ""

    # Operations (Phase 9).
    rate_limit_per_minute: int = 300            # signed-in callers, per instance; 0 turns it off
    rate_limit_anonymous_per_minute: int = 120  # by client address
    log_format: str = "text"                    # "json" in staging/production (Cloud Logging)
    log_level: str = "INFO"
    metrics_token: str = ""                     # bearer token for /api/v1/internal/metrics; empty = off
    worker_stale_seconds: int = 1200
    forwarded_hops: int = 0                     # proxies in front of the API that append X-Forwarded-For (Cloud Run: 1)            # /internal/ready fails (outside dev) if no worker beat for this long

    # Email (Resend). Without a key, development writes messages to DEV_OUTBOX_DIR and marks them simulated.
    resend_api_key: str = ""
    resend_webhook_secret: str = ""
    email_from: str = "LLUVIA <greetings@lluvia.example>"
    dev_outbox_dir: str = "./.outbox"

    # Automated WhatsApp via the Meta WhatsApp Business Platform (business sender, approved template,
    # recipient consent). Also gated by the `automated_whatsapp` feature flag.
    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_template_name: str = ""
    whatsapp_template_language: str = "en"
    whatsapp_app_secret: str = ""
    whatsapp_verify_token: str = ""
    whatsapp_graph_version: str = "v21.0"
    # The business number recipients message to confirm consent (digits with country code, e.g. 9198xxxxxxxx).
    whatsapp_business_number: str = ""

    # Push (Expo push service). Off unless enabled; EXPO_ACCESS_TOKEN is optional (enhanced security).
    push_enabled: bool = False
    expo_access_token: str = ""

    # Cloud Scheduler calls POST /api/v1/internal/flow/tick with this bearer secret. Empty -> route disabled.
    flow_tick_secret: str = ""

    auth_dev_bypass: bool = False
    dev_auto_seed: bool = False

    @model_validator(mode="after")
    def _guard_dev_only_switches(self) -> "Settings":
        if self.auth_dev_bypass and self.app_env not in ("development", "test"):
            raise ValueError("AUTH_DEV_BYPASS may only be enabled when APP_ENV is development or test")
        if self.dev_auto_seed and self.app_env not in ("development", "test"):
            raise ValueError("DEV_AUTO_SEED may only be enabled when APP_ENV is development or test")
        if self.app_env in ("staging", "production"):
            # Fail fast on a misconfigured deploy rather than run with per-process random secrets or local files.
            problems = []
            if self.is_sqlite:
                problems.append("DATABASE_URL must point at Postgres (Supabase), not SQLite")
            if not (self.supabase_url or self.supabase_jwt_secret):
                problems.append("SUPABASE_URL (or SUPABASE_JWT_SECRET) is required to verify sign-ins")
            for name in ("media_signing_secret", "link_signing_secret"):
                if len(getattr(self, name)) < 32:
                    problems.append(f"{name.upper()} must be set (at least 32 characters)")
            if any(o.startswith("http://") and "localhost" not in o for o in self.cors_origin_list):
                problems.append("CORS_ORIGINS must use https")
            if problems:
                raise ValueError("Unsafe configuration for " + self.app_env + ": " + "; ".join(problems))
        return self

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_dev(self) -> bool:
        return self.app_env in ("development", "test")

    @property
    def whatsapp_configured(self) -> bool:
        return bool(self.whatsapp_access_token and self.whatsapp_phone_number_id and self.whatsapp_template_name
                    and self.whatsapp_business_number)

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


@lru_cache
def get_settings() -> Settings:
    return Settings()
