from pydantic_settings import BaseSettings, SettingsConfigDict


LOCAL_USER_ID = "00000000-0000-0000-0000-000000000001"


class Settings(BaseSettings):
    database_url: str
    gemini_api_key: str
    frontend_url: str = "http://localhost:3000"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")


settings = Settings()
