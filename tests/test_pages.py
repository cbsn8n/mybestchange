import json
from xml.etree import ElementTree as ET

import pytest

from scripts.build_pages import build


@pytest.mark.parametrize("url", ["https://example.org", "https://example.github.io/mybestchange/"])
def test_public_pages(tmp_path, url):
    data = tmp_path / "data"
    data.mkdir()
    snapshot = {
        "date": "2026-12-24",
        "exchangers": [
            {"status": "ok", "name": "A & B", "buy": 4.1, "buy_estimated": True},
            {"status": "stale", "name": "Old quote", "buy": 4.9},
            {"status": "ok", "name": "Best quote", "buy": 4.2, "sell": 4.3},
        ],
    }
    (data / "latest.json").write_text(json.dumps(snapshot), encoding="utf-8")
    build(tmp_path, url)
    base = url.rstrip("/") + "/"
    robots = (tmp_path / "robots.txt").read_text(encoding="utf-8")
    assert "User-agent: *\nAllow: /" in robots
    assert f"Sitemap: {base}sitemap.xml" in robots
    urls = ET.parse(tmp_path / "sitemap.xml").getroot()
    assert [e.text for e in urls.findall(".//{*}loc")] == [base, base + "ru/"]
    assert all(e.text == snapshot["date"] for e in urls.findall(".//{*}lastmod"))
    llms = (tmp_path / "llms.txt").read_text(encoding="utf-8")
    assert f"({base}data/latest.json)" in llms and f"({base}data/history.json)" in llms
    for lang, path, rate in [("en", "", "≈4.1000"), ("ru", "ru/", "≈4,1000")]:
        html = (tmp_path / path / "index.html").read_text(encoding="utf-8")
        assert f'<html lang="{lang}">' in html
        assert f'rel="canonical" href="{base}{path}"' in html
        assert f'hreflang="ru" href="{base}ru/"' in html
        assert f'hreflang="en" href="{base}"' in html
        assert f'property="og:image" content="{base}share.jpg"' in html
        assert "Old quote" not in html and rate in html
        assert html.index("Best quote") < html.index("A &amp; B")
