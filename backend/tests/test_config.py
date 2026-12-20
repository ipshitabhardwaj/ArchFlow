import pytest

from archflow_api.config import Settings, UnsafeConfiguration, assert_safe

GOOD = dict(env="production", secure_cookies=True, internal_secret="x7Qm2vL9pR4tZ8wK1cB6nY3dF5hJ0sAe",
            database_url="postgresql+psycopg://app:long-random@db/archflow", cors_origins="https://studio.example.org")


def make(**kw):
    return Settings(_env_file=None, **(GOOD | kw))


def test_development_defaults_are_allowed_only_in_development():
    assert_safe(Settings(_env_file=None))
    with pytest.raises(UnsafeConfiguration):
        assert_safe(Settings(_env_file=None, env="production"))


def test_a_complete_production_configuration_passes():
    assert_safe(make())


@pytest.mark.parametrize("override,fragment", [
    ({"secure_cookies": False}, "SECURE_COOKIES"),
    ({"internal_secret": ""}, "INTERNAL_SECRET"),
    ({"internal_secret": "change-me-change-me-change-me-change-me"}, "INTERNAL_SECRET"),
    ({"database_url": "postgresql+psycopg://archflow:archflow@db/archflow"}, "database password"),
    ({"database_url": "postgresql+psycopg://archflow:change-me@db/archflow"}, "database password"),
    ({"cors_origins": "http://studio.example.org"}, "https"),
    ({"cors_origins": "*"}, "'*'"),
])
def test_each_unsafe_production_setting_is_refused(override, fragment):
    with pytest.raises(UnsafeConfiguration, match=fragment):
        assert_safe(make(**override))


def test_wildcard_cors_with_credentials_is_refused_even_in_development():
    with pytest.raises(UnsafeConfiguration):
        assert_safe(Settings(_env_file=None, cors_origins="*"))


def test_the_shipped_example_environment_can_never_pass_production_validation():
    """backend/.env.example holds placeholders only; copying it unedited must not start a production API."""
    from pathlib import Path

    values = {}
    for line in (Path(__file__).parent.parent / ".env.example").read_text().splitlines():
        if line.strip() and not line.startswith("#"):
            k, _, v = line.partition("=")
            values[k.strip()] = v.strip()
    assert "change-me" in values["ARCHFLOW_INTERNAL_SECRET"]
    assert ":change-me@" in values["ARCHFLOW_DATABASE_URL"]
    with pytest.raises(UnsafeConfiguration) as e:
        assert_safe(Settings(_env_file=None, env="production", secure_cookies=True,
                             internal_secret=values["ARCHFLOW_INTERNAL_SECRET"],
                             database_url=values["ARCHFLOW_DATABASE_URL"],
                             cors_origins="https://studio.example.org"))
    assert "INTERNAL_SECRET" in str(e.value) and "database password" in str(e.value)
