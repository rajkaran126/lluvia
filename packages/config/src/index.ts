export const DEFAULT_API_BASE_URL = "http://localhost:8000/api/v1";

/**
 * Local development demo account (fictional). Mirrors apps/api/app/dev_seed.py
 * and supabase/seed/seed.sql. The API only accepts the matching "dev-" token
 * when APP_ENV=development and AUTH_DEV_BYPASS=true; it refuses to start with
 * that switch in staging/production.
 */
export const DEV_DEMO_USER_ID = "00000000-0000-4000-8000-00000000d3e0";
export const DEV_DEMO_TOKEN = `dev-${DEV_DEMO_USER_ID}`;
export const DEMO_SESSION_COOKIE = "lluvia_demo_session";
