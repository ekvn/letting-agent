"""Loads the profile, message template and source adapters.

Personal data never lives in the repo: in GitHub Actions the profile and the
message come from secrets (PROFILE_YAML, MESSAGE_MD, APPLICANT_*). Locally they
are read from config/profile.yaml and config/message.md, which are git-ignored.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config"

APPLICANT_ENV = {
    "APPLICANT_NAME": "name",
    "APPLICANT_EMAIL": "email",
    "APPLICANT_PHONE": "phone",
    "APPLICANT_BIRTH_DATE": "birth_date",
}


def load_profile() -> dict[str, Any]:
    text = os.environ.get("PROFILE_YAML")
    if not text:
        path = Path(os.environ.get("BOLIG_PROFILE", CONFIG / "profile.yaml"))
        if not path.exists():
            raise FileNotFoundError(
                f"No profile: set PROFILE_YAML or create {path} from config/profile.example.yaml"
            )
        text = path.read_text(encoding="utf-8")
    profile = yaml.safe_load(text) or {}
    applicant = profile.setdefault("applicant", {})
    for env_name, key in APPLICANT_ENV.items():
        if os.environ.get(env_name):
            applicant[key] = os.environ[env_name]
    profile.setdefault("search", {})
    profile.setdefault("limits", {})
    profile.setdefault("notify", {})
    return profile


def load_message_template() -> tuple[str | dict[str, Any], bool]:
    """Returns (message, is_example). The default text is MESSAGE_MD or config/message.md;
    extra templates are config/messages/<name>.md (chosen by the profile's message_rules).
    Falls back to the example text so dry runs work."""
    text = os.environ.get("MESSAGE_MD")
    is_example = False
    if not text:
        path = Path(os.environ.get("BOLIG_MESSAGE", CONFIG / "message.md"))
        if path.exists():
            text = path.read_text(encoding="utf-8")
        else:
            text, is_example = (CONFIG / "message.example.md").read_text(encoding="utf-8"), True
    extra = sorted((CONFIG / "messages").glob("*.md")) if (CONFIG / "messages").is_dir() else []
    if not extra:
        return text, is_example
    templates = [{"name": "standard", "text": text}] + [
        {"name": p.stem, "text": p.read_text(encoding="utf-8")} for p in extra if not p.name.endswith(".example.md")]
    return {"templates": templates}, is_example


def _message_ok(message: Any) -> bool:
    from .message import templates_from

    return bool(templates_from(message))


def resolve(remote: dict[str, Any] | None, source_name: str,
            strict: bool = False) -> tuple[dict[str, Any], str, bool, dict[str, Any]]:
    """Profile, message, is_example and source config, preferring the dashboard's settings.

    strict (test mode): everything must come from the Worker (the test database's
    synthetic settings). Never falls back to secrets or repo files, which hold real data.
    """
    if strict:
        return _resolve_strict(remote, source_name)
    remote = remote or {}
    profile = remote.get("profile")
    if isinstance(profile, dict) and profile:
        for section in ("search", "limits", "notify", "applicant"):
            profile.setdefault(section, {})
    else:
        profile = load_profile()
    message = remote.get("message")
    if _message_ok(message):
        template, is_example = message, False
    else:
        template, is_example = load_message_template()
    source = next((s for s in remote.get("sources") or [] if isinstance(s, dict) and s.get("name") == source_name), None)
    return profile, template, is_example, source or load_source(source_name)


def _resolve_strict(remote: dict[str, Any] | None, source_name: str) -> tuple[dict[str, Any], str, bool, dict[str, Any]]:
    if not isinstance(remote, dict):
        raise ValueError("testtilstand: kunne ikke hente indstillinger fra Workeren")
    profile, message = remote.get("profile"), remote.get("message")
    source = next((s for s in remote.get("sources") or [] if isinstance(s, dict) and s.get("name") == source_name), None)
    missing = [name for name, ok in (("profil", isinstance(profile, dict) and profile),
                                     ("ansøgningstekst", _message_ok(message)),
                                     (f"kilde {source_name!r}", source)) if not ok]
    if missing:
        raise ValueError(f"testtilstand: Workeren mangler {', '.join(missing)}")
    for section in ("search", "limits", "notify", "applicant"):
        profile.setdefault(section, {})
    return profile, message, False, source


def load_source(name: str) -> dict[str, Any]:
    """An adapter by name: your own (config/sources/) first, then the country catalog
    (config/catalog/<code>/)."""
    if not name.replace("-", "").replace("_", "").isalnum():
        raise ValueError(f"invalid source name: {name!r}")
    candidates = [CONFIG / "sources" / f"{name}.yaml", *sorted((CONFIG / "catalog").glob(f"*/{name}.yaml"))]
    for path in candidates:
        if path.exists():
            return yaml.safe_load(path.read_text(encoding="utf-8"))
    raise FileNotFoundError(f"no adapter named {name!r} in config/sources/ or config/catalog/")


def load_catalog(country: str) -> list[dict[str, Any]]:
    """The suggested adapters for a country (config/catalog/<code>/*.yaml)."""
    return [yaml.safe_load(p.read_text(encoding="utf-8")) for p in sorted((CONFIG / "catalog" / country).glob("*.yaml"))]