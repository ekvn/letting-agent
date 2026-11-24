"""Fetches a listing's own page and extracts extra fields (description etc.) via the adapter."""

from __future__ import annotations

import json
import re
from html.parser import HTMLParser
from typing import Any, Callable

import httpx

USER_AGENT = "bolig-agent/0.1 (low-volume personal rental watcher)"


class _TextExtractor(HTMLParser):
    BLOCK = {"p", "br", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        if tag in self.BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def html_to_text(value: str) -> str:
    if "<" not in value:
        return value.strip()
    parser = _TextExtractor()
    parser.feed(value)
    text = "".join(parser.parts)
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\n\s*\n+", "\n\n", text).strip()


def get_path(obj: Any, path: str) -> Any:
    for key in path.split("."):
        if not isinstance(obj, dict):
            return None
        obj = obj.get(key)
    return obj


def extract_embedded_json(page: str, marker: str) -> Any:
    start = page.find(marker)
    if start < 0:
        raise ValueError(f"marker not found: {marker!r}")
    value, _ = json.JSONDecoder().raw_decode(page[start + len(marker):])
    return value


def parse_number(value: str) -> float | None:
    """Danish/English amounts: "13.350,00" -> 13350, "20.700" -> 20700, "1250" -> 1250, "Inkl." -> 0."""
    v = value.strip()
    if re.fullmatch(r"(?i)inkl\.?|included|incl\.?", v):
        return 0.0
    v = re.sub(r"[^\d.,]", "", v)
    if not v:
        return None
    if "," in v:
        v = v.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(\.\d{3})+", v):
        v = v.replace(".", "")
    try:
        n = float(v)
    except ValueError:
        return None
    return int(n) if n.is_integer() else n


def parse_date(value: str) -> str:
    m = re.fullmatch(r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})", value.strip())
    return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}" if m else value.strip()


def page_text(page: str, container: str | None = None, remove: list[str] | None = None) -> str:
    from bs4 import BeautifulSoup

    soup = BeautifulSoup(page, "html.parser")
    for tag in soup(["script", "style", "noscript", "template", "form", "header", "footer", "nav"]):
        tag.decompose()
    for selector in remove or []:  # e.g. staff contact boxes, which must not reach the LLM
        for tag in soup.select(selector):
            tag.decompose()
    root = (soup.select_one(container) if container else None) or soup.body or soup
    return re.sub(r"\s+", " ", root.get_text(" ", strip=True))


def parse_text_regex(page: str, detail_cfg: dict[str, Any]) -> dict[str, Any]:
    """Fields from the page's visible text. Each field is {regex, number?, date?} or
    {sum_regex: [...], zero_if?: anchor, direct_if?: regex} (sum of all matches; 0 if only the anchor
    is found; <field>_direct = True when direct_if matches instead, e.g. "Heating Water not included")."""
    text = page_text(page, detail_cfg.get("container"), detail_cfg.get("remove"))
    out: dict[str, Any] = {}
    for field, spec in (detail_cfg.get("fields") or {}).items():
        if "sum_regex" in spec:
            values = [parse_number(m.group(1)) for p in spec["sum_regex"] for m in re.finditer(p, text)]
            values = [v for v in values if v is not None]
            if values:
                out[field] = sum(values)
            elif spec.get("zero_if") and re.search(spec["zero_if"], text):
                out[field] = 0
            elif spec.get("direct_if") and re.search(spec["direct_if"], text):
                # Paid straight to the supplier: no aconto to the landlord, and the amount is unknown.
                out[f"{field}_direct"] = True
            continue
        m = re.search(spec["regex"], text)
        if not m:
            continue
        value = (m.group(1) if m.groups() else m.group(0)).strip()
        if spec.get("number"):
            out[field] = parse_number(value)
        elif spec.get("date"):
            out[field] = parse_date(value)
        else:
            out[field] = value
    return out


def parse_detail(page: str, detail_cfg: dict[str, Any]) -> dict[str, Any]:
    if detail_cfg.get("type") == "text_regex":
        return parse_text_regex(page, detail_cfg)
    if detail_cfg.get("type") != "embedded_json":
        raise ValueError(f"unsupported detail type: {detail_cfg.get('type')}")
    data = extract_embedded_json(page, detail_cfg["marker"])
    for key in detail_cfg.get("root", []):
        if not isinstance(data, dict) or key not in data:
            raise ValueError(f"detail root key missing: {key!r}")
        data = data[key]

    out: dict[str, Any] = {}
    for field, spec in (detail_cfg.get("fields") or {}).items():
        if isinstance(spec, dict) and "sum" in spec:
            # {sum: list_path, value: path_in_each_item}: e.g. monthly expenses.
            # A present but empty list sums to 0; a missing list stays unknown.
            items = get_path(data, spec["sum"])
            if isinstance(items, list):
                values = [get_path(i, spec.get("value", "")) if spec.get("value") else i for i in items]
                out[field] = sum(v for v in values if isinstance(v, (int, float)) and not isinstance(v, bool))
            continue
        paths = spec if isinstance(spec, list) else [spec]
        values = [get_path(data, p) for p in paths]
        values = [v for v in values if v not in (None, "", [])]
        if not values:
            continue
        if len(paths) > 1:  # several paths are joined into one text
            out[field] = "\n\n".join(html_to_text(str(v)) for v in values)
        else:
            v = values[0]
            out[field] = html_to_text(v) if isinstance(v, str) else v
    return out


def http_get(url: str) -> str:
    resp = httpx.get(url, headers={"User-Agent": USER_AGENT}, timeout=20, follow_redirects=True)
    resp.raise_for_status()
    return resp.text


def fetch_detail(
    listing: dict[str, Any], source_cfg: dict[str, Any], get: Callable[[str], str] = http_get
) -> dict[str, Any]:
    detail_cfg = source_cfg.get("detail")
    if not detail_cfg:
        return {}
    url = detail_cfg.get("url", "{url}").format(url=listing["url"], id=listing["id"])
    return parse_detail(get(url), detail_cfg)
