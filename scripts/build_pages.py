"""Render the public Pages URLs and the latest cash quotes in the assembled site."""

import argparse
import json
from datetime import date
from html import escape
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET


LANGUAGES = {
    "en": {
        "path": "", "locale": "en_MY",
        "title": "USD to MYR Cash Exchange Rates in Kuala Lumpur | mybestchange",
        "description": "Compare USD to MYR cash rates at Kuala Lumpur money changers. Find the highest BUY for USD 50 and 100 notes, see branch locations and check rate history.",
        "heading": "USD to MYR cash exchange rates in Kuala Lumpur",
        "name": "Money changer",
        "note": "MYR per USD for 50 and 100 dollar notes. BUY is what you receive when selling dollars. SELL is what you pay to buy dollars. ≈ marks estimates. Confirm the rate at the branch.",
    },
    "ru": {
        "path": "ru/", "locale": "ru_RU",
        "title": "Курс доллара к ринггиту в Куала-Лумпуре — USD/MYR | mybestchange",
        "description": "Сравните курсы USD/MYR в обменниках Куала-Лумпура. Узнайте, где выгоднее сдать наличные доллары по 50 и 100 USD. Адреса на карте и история курсов.",
        "heading": "Курс доллара к ринггиту в обменниках Куала-Лумпура",
        "name": "Обменник",
        "note": "Курс в MYR за 1 USD для купюр 50 и 100 долларов. BUY — сколько вы получите при сдаче долларов. SELL — сколько заплатите за доллар. Знак ≈ означает расчётный курс. Уточните условия в кассе.",
    },
}


def metadata(lang, urls, updated):
    text = LANGUAGES[lang]
    other = LANGUAGES["ru" if lang == "en" else "en"]
    title, description = escape(text["title"]), escape(text["description"])
    url = escape(urls[lang])
    image = escape(urls["en"] + "share.jpg")
    graph = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebSite", "@id": urls["en"] + "#site", "name": "mybestchange",
             "url": urls["en"], "inLanguage": list(LANGUAGES)},
            {"@type": "WebPage", "url": urls[lang], "name": text["title"],
             "description": text["description"], "inLanguage": lang, "dateModified": updated,
             "isPartOf": {"@id": urls["en"] + "#site"}},
        ],
    }
    data = json.dumps(graph, ensure_ascii=False).replace("<", "\\u003c")
    return f"""<title>{title}</title>
  <meta name="description" content="{description}">
  <meta name="robots" content="index, follow, max-image-preview:large">
  <link rel="canonical" href="{url}">
  <link rel="alternate" hreflang="en" href="{escape(urls['en'])}">
  <link rel="alternate" hreflang="ru" href="{escape(urls['ru'])}">
  <link rel="alternate" hreflang="x-default" href="{escape(urls['en'])}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="mybestchange">
  <meta property="og:url" content="{url}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{description}">
  <meta property="og:locale" content="{text['locale']}">
  <meta property="og:locale:alternate" content="{other['locale']}">
  <meta property="og:image" content="{image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="mybestchange · USD / MYR · Kuala Lumpur">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{title}">
  <meta name="twitter:description" content="{description}">
  <meta name="twitter:image" content="{image}">
  <script type="application/ld+json">{data}</script>"""


def snapshot_html(lang, snapshot, updated):
    text = LANGUAGES[lang]
    switch = '<a href="../" lang="en">English</a>' if lang == "ru" else '<a href="ru/" lang="ru">Русский</a>'

    def rate(value):
        if not value or value <= 0:
            return "—"
        result = f"{value:.4f}"
        return result.replace(".", ",") if lang == "ru" else result

    rows = []
    offers = [row for row in snapshot["exchangers"] if row["status"] == "ok" and (row.get("buy") or 0) > 0]
    for row in sorted(offers, key=lambda item: -item["buy"]):
        approx = "≈" if row.get("buy_estimated") else ""
        rows.append(f'<tr><th scope="row">{escape(row["name"])}</th>'
                    f'<td>{approx}{rate(row["buy"])}</td><td>{rate(row.get("sell"))}</td></tr>')
    return f"""<main class="snapshot frame">
    <header><b>mybestchange</b>{switch}</header>
    <h1>{text['heading']}</h1>
    <time datetime="{updated}">{updated}</time>
    <table><thead><tr><th>{text['name']}</th><th>BUY</th><th>SELL</th></tr></thead>
      <tbody>{''.join(rows)}</tbody>
    </table>
    <p>{text['note']}</p>
  </main>"""


def build(folder, base_url):
    base = base_url.rstrip("/") + "/"
    parts = urlsplit(base)
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.query or parts.fragment:
        raise ValueError("Expected an absolute Pages base URL")
    urls = {lang: base + text["path"] for lang, text in LANGUAGES.items()}
    snapshot = json.loads((folder / "data/latest.json").read_text(encoding="utf-8"))
    updated = date.fromisoformat(snapshot["date"]).isoformat()
    template = Path("site/index.html").read_text(encoding="utf-8")
    head, rest = template.split("<!-- seo -->")
    _, body = rest.split("<!-- /seo -->")
    sitemap = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    for lang, text in LANGUAGES.items():
        page = head.replace('lang="en"', f'lang="{lang}"') + metadata(lang, urls, updated) + body
        if lang == "ru":
            page = page.replace('="designs/', '="../designs/')
        page = page.replace("<body data-home>", f'<body data-home="{lang}" class="wallet">')
        page = page.replace('<div id="root"></div>', f'<div id="root">{snapshot_html(lang, snapshot, updated)}</div>')
        target = folder / text["path"]
        target.mkdir(exist_ok=True)
        (target / "index.html").write_text(page, encoding="utf-8")
        entry = ET.SubElement(sitemap, "url")
        ET.SubElement(entry, "loc").text = urls[lang]
        ET.SubElement(entry, "lastmod").text = updated
    ET.indent(sitemap)
    ET.ElementTree(sitemap).write(folder / "sitemap.xml", encoding="utf-8", xml_declaration=True)
    robots = Path("site/robots.txt").read_text(encoding="utf-8").rstrip()
    (folder / "robots.txt").write_text(f"{robots}\n\nSitemap: {base}sitemap.xml\n", encoding="utf-8")
    llms = Path("site/llms.txt").read_text(encoding="utf-8")
    (folder / "llms.txt").write_text(llms.replace("](./", "](" + base), encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    build(Path("_site"), parser.parse_args().base_url)
