#!/usr/bin/env python3
"""
THE iDOLM@STER Series Official Discography Aggregator
=====================================================

聚合《偶像大师》（THE iDOLM@STER）全系列 7 大官方 Discography 源的唱片与数字发行元数据：
  1. 765PRO ALLSTARS / Dearly Stars / Cinderella Girls (日本コロムビア)
     https://columbia.jp/idolmaster/
  2. シンデレラガールズ 官方门户
     https://cinderellagirls.idolmaster-official.jp/discography/
  3. ミリオンライブ！ (Lantis，含 js/discography.js 全历史目录)
     https://lantis.jp/imas/
  4. SideM (Lantis，含 js/discography.js 全历史目录)
     https://www.lantis.jp/sidem/
  5. シャイニーカラーズ (Lantis)
     https://shinycolors.lantis.jp/discography/
  6. 学園アイドルマスター 唱片厂牌官网 (ASOBINOTES)
     https://gakuen-label.idolmaster-official.jp/discography
  7. vα-liv ヴイアライヴ 官方门户 (PROJECT IM@S microCMS JSON)
     https://idolmaster-official.jp/cdn/mcms/va-liv/discography/discography.json

核心特性：
  - 通常盤 / 初回限定盤等版本自动合并为同一发行物（保留全部品番与来源链接）
  - 支持 SQLite 增量更新（维护 first_seen_at / content_updated_at / release_changes 变更流）
  - 支持同时导出 JSON / CSV / SQLite
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import dataclasses
import hashlib
import json
import logging
import re
import sqlite3
import sys
import unicodedata
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable
from urllib.parse import urljoin, urlparse

import httpx
from bs4 import BeautifulSoup, Tag

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("imas_aggregator")


# ---------------------------------------------------------------------------
# 数据模型
# ---------------------------------------------------------------------------


@dataclass
class Track:
    disc: int = 1
    number: int | None = None
    title: str = ""
    artists: list[str] = field(default_factory=list)
    lyricists: list[str] = field(default_factory=list)
    composers: list[str] = field(default_factory=list)
    arrangers: list[str] = field(default_factory=list)


@dataclass
class Release:
    brand: str  # 765pro / dearly_stars / cinderella_girls / million_live / sidem / shiny_colors / gakuen / va_liv / cross_brand
    label: str
    source: str
    url: str
    title: str
    series: str = ""
    media_type: str = "CD"  # CD / Digital / Blu-ray / DVD / Other
    catalog_numbers: list[str] = field(default_factory=list)
    release_date: str = ""
    release_date_raw: str = ""
    price_jpy: int | None = None
    artists: list[str] = field(default_factory=list)
    cover_image_url: str = ""
    tracks: list[Track] = field(default_factory=list)
    alternate_urls: list[str] = field(default_factory=list)
    source_updated_at: str = ""
    fetched_at: str = field(
        default_factory=lambda: datetime.now(timezone.utc).isoformat()
    )

    def to_dict(self) -> dict[str, Any]:
        return dataclasses.asdict(self)


# ---------------------------------------------------------------------------
# 通用文本清洗、版本归一与曲目解析工具
# ---------------------------------------------------------------------------

CATALOG_RE = re.compile(
    r"\b("
    r"(?:COC[CXZ]|COZ[CX]|CO[XB]C|SACX|XT|TDCD|EYCA)"
    r"|(?:LAC[AMZ]|LAB[XMZ]|LZM|LZC|BCXA|BCBA)"
    r"|(?:ASNE|ASN|BNE|BNG|GNCA|ANZX|ANZB)"
    r")-\d{3,6}(?:[～〜\-~→]\d{1,6})?\b",
    re.IGNORECASE,
)

DATE_PATTERNS = [
    re.compile(r"(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日"),
    re.compile(r"(20\d{2})\s*[./\-]\s*(\d{1,2})\s*[./\-]\s*(\d{1,2})"),
]

PRICE_RE = re.compile(r"[¥￥]\s*([0-9,]+)")

TRACK_LINE_RE = re.compile(
    r"^(?:Tr\.?\s*|Track\s*|M)?(\d{1,2})[.\s．、:：]+(.+)$",
    re.IGNORECASE,
)

DISC_HEADER_RE = re.compile(
    r"^[\[\【]?(?:DISC|Disc|ディスク)\s*[-−ー.]?\s*(\d+)[\]\】]?",
    re.IGNORECASE,
)

BARE_TRACK_NUM_RE = re.compile(
    r"^(?:Tr\.?\s*|Track\s*|M)?(\d{1,2})[.\s．、:：]*$",
    re.IGNORECASE,
)

# 仅剥离“通常盤 / 初回限定盤 / 数量限定盤”等包装版本后缀（不剥离 DAY1/DAY2、地域盤等实质不同内容）
EDITION_SUFFIX_RE = re.compile(
    r"\s*(?:【|\(|\[|（)\s*(?:初回生産限定盤|初回限定盤|数量限定盤|通常盤|通常版|初回盤|期間限定盤|限定盤|完全生産限定盤|初回限定生産盤)\s*(?:[A-Za-z0-9①②]?)\s*(?:】|\)|\]|）)\s*$",
    re.IGNORECASE,
)

EDITION_INLINE_RE = re.compile(
    r"\s*【\s*(?:初回生産限定盤|初回限定盤|数量限定盤|通常盤|通常版|初回盤|期間限定盤|限定盤|完全生産限定盤|初回限定生産盤)\s*】\s*",
    re.IGNORECASE,
)


def clean_text(text: str | None) -> str:
    if not text:
        return ""
    text = unicodedata.normalize("NFKC", text)
    return re.sub(r"\s+", " ", text).strip()


def strip_edition_marker(title: str) -> str:
    s = clean_text(title)
    s = EDITION_INLINE_RE.sub(" ", s)
    s = EDITION_SUFFIX_RE.sub("", s)
    return re.sub(r"\s+", " ", s).strip()


def normalize_key(text: str) -> str:
    s = unicodedata.normalize("NFKC", text).lower()
    s = re.sub(r"[\s　・･!！?？「」『』【】()（）\[\]～〜~ー\-_.,:：/／&＆\"'’‘“”☆♡♪★]+", "", s)
    return s


def extract_catalog_numbers(text: str) -> list[str]:
    found = [
        m.group(0).upper()
        for m in CATALOG_RE.finditer(unicodedata.normalize("NFKC", text))
    ]
    return list(dict.fromkeys(found))


def parse_release_date(text: str) -> tuple[str, str]:
    norm = unicodedata.normalize("NFKC", text)
    for pat in DATE_PATTERNS:
        m = pat.search(norm)
        if m:
            y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
            if 2005 <= y <= 2035 and 1 <= mo <= 12 and 1 <= d <= 31:
                return f"{y:04d}-{mo:02d}-{d:02d}", m.group(0)
    return "", ""


def parse_price_jpy(text: str) -> int | None:
    norm = unicodedata.normalize("NFKC", text)
    m = PRICE_RE.search(norm)
    if m:
        try:
            return int(m.group(1).replace(",", ""))
        except ValueError:
            return None
    return None


def infer_media_type(text: str, default: str = "CD") -> str:
    low = unicodedata.normalize("NFKC", text).lower()
    if any(k in low for k in ("blu-ray", "bd-box", "live bd", "labx-", "coxc-", "bcxa-")):
        return "Blu-ray"
    if ("dvd" in low and "cd" not in low) or "cobc-" in low or "bcba-" in low:
        return "DVD"
    if any(k in low for k in ("streaming&dl", "配信", "streaming", "digital", "download", "lzc-", "digital_")):
        return "Digital"
    return default


def split_people(raw: str) -> list[str]:
    raw = clean_text(raw)
    if not raw:
        return []
    parts = re.split(r"[、,／/]+", raw)
    return [p.strip() for p in parts if p.strip()]


def parse_credit_line(line: str, track: Track) -> bool:
    norm = unicodedata.normalize("NFKC", line)
    matched = False
    patterns = [
        ("lyricists", r"作詞\s*[:：]?\s*([^/／\n]+?)(?=\s*(?:作曲|編曲|歌|歌唱|Starring|$))"),
        ("composers", r"作曲(?:・編曲)?\s*[:：]?\s*([^/／\n]+?)(?=\s*(?:作詞|編曲|歌|歌唱|Starring|$))"),
        ("arrangers", r"(?:作曲・)?編曲\s*[:：]?\s*([^/／\n]+?)(?=\s*(?:作詞|作曲|歌|歌唱|Starring|$))"),
        ("artists", r"(?:歌|歌唱|Performed by|Vocal)\s*[:：]\s*([^\n]+?)(?=\s*(?:作詞|作曲|編曲|$))"),
    ]
    for attr, pat in patterns:
        m = re.search(pat, norm, re.IGNORECASE)
        if m:
            matched = True
            current: list[str] = getattr(track, attr)
            for person in split_people(m.group(1)):
                if person not in current:
                    current.append(person)
    return matched


def parse_tracks_from_lines(lines: Iterable[str]) -> list[Track]:
    """从纯文本行流中启发式提取多碟曲目列表与制作人员（支持同行与分行编号）。"""
    cleaned = [clean_text(raw) for raw in lines if clean_text(raw)]
    tracks: list[Track] = []
    current_disc = 1
    current_track: Track | None = None
    i = 0
    n = len(cleaned)

    while i < n:
        line = cleaned[i]

        disc_m = DISC_HEADER_RE.match(line)
        if disc_m:
            current_disc = int(disc_m.group(1))
            current_track = None
            i += 1
            continue

        tr_m = TRACK_LINE_RE.match(line)
        if tr_m:
            num = int(tr_m.group(1))
            rest = tr_m.group(2).strip()
            if num <= 60 and not re.match(r"^\d{1,2}\.\d{1,2}", rest):
                tr = Track(disc=current_disc, number=num, title=rest)
                credit_start = re.search(r"\s+(?:作詞|作曲|編曲|歌|歌唱)\s*[:：]", rest)
                if credit_start:
                    tr.title = rest[: credit_start.start()].strip()
                    parse_credit_line(rest[credit_start.start() :], tr)
                tracks.append(tr)
                current_track = tr
                i += 1
                continue

        # 编号与曲名分两行（灰姑娘官网 "01.\n..." / 学园官网 "1\n..."）
        bare_m = BARE_TRACK_NUM_RE.match(line)
        if bare_m and i + 1 < n:
            num = int(bare_m.group(1))
            expected = (
                1
                if (not tracks or tracks[-1].disc != current_disc)
                else ((tracks[-1].number or 0) + 1)
            )
            next_line = cleaned[i + 1]
            if (
                1 <= num <= 60
                and num == expected
                and not re.match(
                    r"^(?:¥|￥|税込|税抜|CD|DVD|Blu-ray|BACK TO LIST|購入|20\d{2}|Streaming)",
                    next_line,
                    re.I,
                )
                and not DISC_HEADER_RE.match(next_line)
                and not BARE_TRACK_NUM_RE.match(next_line)
            ):
                tr = Track(disc=current_disc, number=num, title=next_line)
                credit_start = re.search(r"\s+(?:作詞|作曲|編曲|歌|歌唱)\s*[:：]", next_line)
                if credit_start:
                    tr.title = next_line[: credit_start.start()].strip()
                    parse_credit_line(next_line[credit_start.start() :], tr)
                tracks.append(tr)
                current_track = tr
                i += 2
                continue

        if current_track is not None:
            parse_credit_line(line, current_track)
        i += 1

    return tracks


# ---------------------------------------------------------------------------
# 异步 HTTP 客户端（限流 + 重试 + 磁盘缓存 + 日文编码回退）
# ---------------------------------------------------------------------------


class PoliteHttpClient:
    def __init__(
        self,
        concurrency: int = 8,
        delay: float = 0.15,
        timeout: float = 20.0,
        max_retries: int = 3,
        cache_dir: Path | None = None,
    ) -> None:
        self._sem = asyncio.Semaphore(concurrency)
        self._delay = delay
        self._max_retries = max_retries
        self._cache_dir = cache_dir
        if cache_dir:
            cache_dir.mkdir(parents=True, exist_ok=True)
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(timeout),
            follow_redirects=True,
            headers={
                "User-Agent": "Mozilla/5.0 (compatible; ImasDiscographyAggregator/2.0)",
                "Accept-Language": "ja,en;q=0.8",
            },
        )

    async def __aenter__(self) -> "PoliteHttpClient":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self._client.aclose()

    def _cache_path(self, url: str) -> Path | None:
        if not self._cache_dir:
            return None
        digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:24]
        return self._cache_dir / f"{digest}.bin"

    @staticmethod
    def _decode_bytes(raw: bytes, declared_encoding: str | None = None) -> str:
        candidates = []
        if declared_encoding:
            candidates.append(declared_encoding)
        head = raw[:2048].decode("ascii", errors="ignore")
        m = re.search(r"charset=[\"']?([a-zA-Z0-9_\-]+)", head, re.IGNORECASE)
        if m:
            candidates.append(m.group(1))
        candidates.extend(["utf-8", "cp932", "shift_jis", "euc_jp"])
        for enc in candidates:
            try:
                return raw.decode(enc)
            except (UnicodeDecodeError, LookupError):
                continue
        return raw.decode("utf-8", errors="replace")

    async def get_text(self, url: str, bypass_cache: bool = False) -> str | None:
        cache_path = None if bypass_cache else self._cache_path(url)
        if cache_path and cache_path.exists():
            return self._decode_bytes(cache_path.read_bytes())

        async with self._sem:
            for attempt in range(1, self._max_retries + 1):
                try:
                    resp = await self._client.get(url)
                    if resp.status_code == 404:
                        logger.debug("404 Not Found: %s", url)
                        return None
                    resp.raise_for_status()
                    raw = resp.content
                    if cache_path:
                        cache_path.write_bytes(raw)
                    if self._delay > 0:
                        await asyncio.sleep(self._delay)
                    return self._decode_bytes(raw, resp.encoding)
                except (httpx.HTTPError, asyncio.TimeoutError) as exc:
                    wait = min(2**attempt, 8)
                    logger.warning(
                        "请求失败 (%d/%d) %s: %s，%ds 后重试",
                        attempt,
                        self._max_retries,
                        url,
                        exc,
                        wait,
                    )
                    if attempt == self._max_retries:
                        return None
                    await asyncio.sleep(wait)
        return None

    async def get_json(self, url: str, bypass_cache: bool = False) -> Any | None:
        text = await self.get_text(url, bypass_cache=bypass_cache)
        if not text:
            return None
        try:
            return json.loads(text)
        except json.JSONDecodeError:
            return None

    async def head_is_image(self, url: str) -> bool:
        cache_path = self._cache_path(f"HEAD_IMG::{url}")
        if cache_path and cache_path.exists():
            return cache_path.read_bytes() == b"1"

        async with self._sem:
            try:
                resp = await self._client.head(url)
                ct = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
                ok = resp.status_code == 200 and ct.startswith("image/")
                if cache_path:
                    cache_path.write_bytes(b"1" if ok else b"0")
                if self._delay > 0:
                    await asyncio.sleep(self._delay / 2)
                return ok
            except (httpx.HTTPError, asyncio.TimeoutError):
                return False


# ---------------------------------------------------------------------------
# 适配器基类
# ---------------------------------------------------------------------------


class BaseScraper(ABC):
    source_name: str = ""
    default_brand: str = ""
    default_label: str = ""

    def __init__(self, http: PoliteHttpClient, limit: int | None = None) -> None:
        self.http = http
        self.limit = limit

    @abstractmethod
    async def scrape(self) -> list[Release]:
        """返回该站点聚合得到的 Release 列表。"""

    @staticmethod
    def _soup(html: str) -> BeautifulSoup:
        return BeautifulSoup(html, "lxml")

    @staticmethod
    def _best_cover_img(
        soup: BeautifulSoup,
        base_url: str,
        root: Tag | None = None,
        catalogs: list[str] | None = None,
    ) -> str:
        scope = root or soup
        bad_tokens = (
            "logo", "banner", "icon", "btn", "ogp", "arrow", "nowprinting",
            "parts/", "common/", "page_top", "tit_page", "hd_bg", "spacer",
            "bn_", "h2_", "h3_", "nav_", "dot.", "bg.", "twitter", "line_",
            "shicho", "youtube",
        )
        # 2012-2015 Columbia 标题文字图命名如 COCX-38168t.png
        columbia_title_img_re = re.compile(r"[-_]\d+t\.(?:png|gif|jpg|jpeg)(?:\?.*)?$", re.IGNORECASE)

        own_cat_bases: set[str] = set()
        for c in catalogs or []:
            base = re.split(r"[～〜~→]", c)[0].upper()
            own_cat_bases.add(base)
            own_cat_bases.add(base.replace("-", ""))

        def is_valid_img(img: Tag) -> tuple[bool, str, str, str]:
            src = (img.get("src") or "").strip()
            if not src:
                return False, "", "", ""
            # 跳过内嵌全目录推荐栏（如 Shiny Colors 页脚的 .dsc_box / #discographys）
            if img.find_parent(class_=re.compile(r"dsc_box")) or img.find_parent(id="discographys"):
                return False, "", "", ""
            low = src.lower()
            if any(bad in low for bad in bad_tokens):
                return False, "", "", ""
            # 排除 .gif（早期官网页中 .gif 基本为星星按钮、横幅文字或 DISC-01 小图标）
            if re.search(r"\.gif(?:\?.*)?$", low):
                return False, "", "", ""
            if columbia_title_img_re.search(low):
                return False, "", "", ""
            # 排除 HTML 显式标明极小或极端窄扁的装饰/标题图片
            try:
                w_attr = int(str(img.get("width") or "").replace("px", "").strip() or "0")
                h_attr = int(str(img.get("height") or "").replace("px", "").strip() or "0")
                if w_attr and h_attr:
                    if min(w_attr, h_attr) < 100:
                        return False, "", "", ""
                    if max(w_attr / h_attr, h_attr / w_attr) > 1.8:
                        return False, "", "", ""
            except ValueError:
                pass
            alt = (img.get("alt") or "").lower()
            # 如果已知本发行物品番，但图片文件名明确写着另一张盘的品番，则跳过（防串图）
            if own_cat_bases:
                fname = low.split("?")[0].rsplit("/", 1)[-1]
                img_cats = extract_catalog_numbers(fname.replace("_", "-"))
                if img_cats:
                    img_bases = {re.split(r"[～〜~→]", c)[0].upper() for c in img_cats}
                    if not (img_bases & own_cat_bases):
                        return False, "", "", ""
            return True, src, low, alt

        candidates: list[tuple[Tag, str, str, str]] = []
        for img in scope.find_all("img", src=True):
            ok, src, low, alt = is_valid_img(img)
            if ok:
                candidates.append((img, src, low, alt))

        # 第 0 轮：显式封面容器或 alt 标明ジャケット/jacket/cover
        for img, src, low, alt in candidates:
            in_jacket_box = bool(
                img.find_parent(class_=re.compile(r"jacket|centerJ|jk|cd_?img|release_?img", re.I))
            )
            if in_jacket_box or any(k in alt for k in ("ジャケット", "jacket", "cover")):
                return urljoin(base_url, src)

        # 第 1 轮：文件名精确命中本发行物自身品番
        if own_cat_bases:
            for _, src, low, _ in candidates:
                fname_up = low.split("?")[0].rsplit("/", 1)[-1].upper().replace("_", "-")
                if any(cat in fname_up for cat in own_cat_bases):
                    return urljoin(base_url, src)

        # 第 2 轮：强特征命中（jacket / cover / jk_ / 品番前缀 / microcms）
        for _, src, low, alt in candidates:
            if any(
                k in low or k in alt
                for k in ("jacket", "cover", "ジャケット", "jk_", "coc", "sac", "lac", "lab", "lzc", "microcms")
            ):
                return urljoin(base_url, src)

        # 第 3 轮：宽松匹配页面主图（如 Lantis 的 img/MTV03_H1.png、img/MTS_final.png）
        for _, src, low, _ in candidates:
            if re.search(r"(?:^|/)img/[^/]+\.(?:jpg|jpeg|png|webp)(?:\?.*)?$", low):
                return urljoin(base_url, src)

        og = soup.find("meta", property="og:image")
        if og and og.get("content") and "ogp" not in og["content"].lower() and "ogimage" not in og["content"].lower():
            return urljoin(base_url, og["content"].strip())
        return ""


# ---------------------------------------------------------------------------
# 1. 日本コロムビア（765PRO / Dearly Stars / Cinderella Girls）
# ---------------------------------------------------------------------------


class ColumbiaScraper(BaseScraper):
    source_name = "columbia"
    default_brand = "765pro"
    default_label = "Nippon Columbia"
    BASE_URL = "https://columbia.jp/idolmaster/"
    INDEX_URLS = [
        "https://columbia.jp/idolmaster/",
        "https://columbia.jp/idolmaster/newrelease/index.html",
    ]
    PRODUCT_LINK_RE = re.compile(
        r"(?:COC[CXZ]|COZ[CX]|CO[XB]C|SACX|XT)[-_]?\d{3,6}.*\.html?$",
        re.IGNORECASE,
    )

    @staticmethod
    def _classify_brand(title: str, series: str) -> str:
        combined = f"{title} {series}".upper()
        if any(k in combined for k in ("CINDERELLA", "シンデレラ", "STARLIGHT", "U149")):
            return "cinderella_girls"
        if any(k in combined for k in ("DEARLY STARS", "DREAM SYMPHONY", "876")):
            return "dearly_stars"
        if any(k in combined for k in ("STARLIT SEASON", "IDOL WORLD", "FIVE STARS", "BRILLIANT STARS", "20TH ANNIVERSARY")):
            return "cross_brand"
        return "765pro"

    async def _discover_product_urls(self) -> list[tuple[str, str]]:
        discovered: dict[str, str] = {}
        series_pages: list[tuple[str, str]] = []

        for idx_url in self.INDEX_URLS:
            html = await self.http.get_text(idx_url, bypass_cache=True)
            if not html:
                continue
            soup = self._soup(html)
            for a in soup.find_all("a", href=True):
                full_url = urljoin(idx_url, a["href"]).split("#")[0]
                if not full_url.startswith(self.BASE_URL):
                    continue
                if "imasnews/" in full_url:
                    continue
                label = clean_text(a.get_text())
                if self.PRODUCT_LINK_RE.search(full_url):
                    discovered.setdefault(full_url, label)
                elif full_url.endswith(".html") or full_url.endswith("/"):
                    if any(
                        k in label.upper() or k in full_url.lower()
                        for k in ("SERIES", "MASTER", "CINDERELLA", "RADIO", "STATION", "BEST", "200", "201", "202", "LIVE", "SPECIAL", "ANIM", "15TH")
                    ):
                        if full_url not in self.INDEX_URLS:
                            series_pages.append((full_url, label))

        seen_series: set[str] = set()
        for sp_url, sp_name in series_pages:
            if sp_url in seen_series:
                continue
            seen_series.add(sp_url)
            if self.limit and len(discovered) >= self.limit * 2:
                break
            html = await self.http.get_text(sp_url)
            if not html:
                continue
            soup = self._soup(html)
            for a in soup.find_all("a", href=True):
                full_url = urljoin(sp_url, a["href"]).split("#")[0]
                if full_url.startswith(self.BASE_URL) and self.PRODUCT_LINK_RE.search(full_url):
                    discovered.setdefault(full_url, sp_name)

        items = list(discovered.items())
        return items[: self.limit] if self.limit else items

    @staticmethod
    def _parse_disc_index(disc_section: Tag) -> list[Track]:
        tracks: list[Track] = []
        current_disc = 1
        track_num = 0
        for el in disc_section.find_all(["h1", "h2", "h3", "dt", "li"]):
            if el.name in ("h1", "h2", "h3", "dt") and el.find_parent("li") is None:
                dm = DISC_HEADER_RE.match(clean_text(el.get_text()))
                if dm:
                    current_disc = int(dm.group(1))
                    track_num = 0
            elif el.name == "li":
                # 复制并移除试听按钮链接，防止 "＠YouTube" / "楽曲試聴" 混进曲名
                heading = el.find(["h2", "h3", "h4", "h5", "strong", "b"])
                t_title = ""
                if heading:
                    h_clone = BeautifulSoup(str(heading), "lxml")
                    for a in h_clone.find_all("a"):
                        a.decompose()
                    t_title = clean_text(h_clone.get_text(" "))
                li_lines = [clean_text(x) for x in el.get_text("\n").splitlines() if clean_text(x)]
                if not t_title and li_lines:
                    t_title = li_lines[0]
                t_title = re.sub(r"\s*(?:＠YouTube|楽曲試聴|-->)\s*$", "", t_title).strip()
                if not t_title or t_title in ("楽曲試聴", "-->", "CD購入"):
                    continue
                track_num += 1
                tr = Track(disc=current_disc, number=track_num, title=t_title)
                for l in li_lines:
                    parse_credit_line(l, tr)
                tracks.append(tr)
        return tracks

    async def _probe_prod_info_jacket(self, catalogs: list[str]) -> str:
        seen: set[str] = set()
        for cat in catalogs:
            base = re.split(r"[～〜~→]", cat)[0].upper()
            if not base or base in seen:
                continue
            seen.add(base)
            candidate = f"https://columbia.jp/prod-info/jacket/{base}.jpg"
            if await self.http.head_is_image(candidate):
                return candidate
        return ""

    async def _resolve_single_cover(
        self,
        soup: BeautifulSoup,
        url: str,
        catalogs: list[str],
        html: str,
    ) -> str:
        # 2005–2010 早期子目录（2006/2007/2007new/2009）优先取官方统一正方形封面库 prod-info/jacket/<CAT>.jpg
        is_legacy_dir = bool(re.search(r"/idolmaster/(?:2005|2006|2007|2007new|2009)/", url, re.I))
        if is_legacy_dir and catalogs:
            jacket = await self._probe_prod_info_jacket(catalogs)
            if jacket:
                return jacket

        cover = self._best_cover_img(soup, url, catalogs=catalogs)
        if cover:
            return cover

        # 未在页内命中时尝试 prod-info 官方高清封面
        if catalogs:
            jacket = await self._probe_prod_info_jacket(catalogs)
            if jacket:
                return jacket

        # 兜底：2009 页内 CSS background-image: url(images/<CAT>.png) 或 2006 页 images/<digits>_001.jpg
        for cat in catalogs:
            base = re.split(r"[～〜~→]", cat)[0]
            m_css = re.search(
                rf"url\(\s*['\"]?([^'\"\)\s]*{re.escape(base)}\.(?:png|jpg|jpeg))['\"]?\s*\)",
                html,
                re.I,
            )
            if m_css:
                return urljoin(url, m_css.group(1))
            m_num = re.search(r"-(\d{4,6})$", base)
            if m_num:
                digits = m_num.group(1)
                for img in soup.find_all("img", src=True):
                    src = (img.get("src") or "").strip()
                    if re.search(rf"{digits}_001\.(?:jpg|jpeg|png)$", src, re.I):
                        return urljoin(url, src)
        return ""

    async def _parse_product(self, url: str, series_hint: str) -> list[Release]:
        html = await self.http.get_text(url)
        if not html:
            return []
        soup = self._soup(html)

        # 移除侧边导航/底部其他商品推荐，防止误抽其他 CD 的品番与日期
        for nav_id in ("ContentNav", "footer", "subNav"):
            nav = soup.find(id=nav_id)
            if nav:
                nav.decompose()

        title_infos = soup.find_all("div", class_="titleInfo")
        disc_indices = soup.find_all(["section", "div"], class_=re.compile(r"discIndex", re.I))

        # 多张 CD 合并在同页（如 CINDERELLA MASTER 031~035: COCC-17001.html#COCC-17002）
        if len(title_infos) > 1:
            releases: list[Release] = []
            page_date, page_date_raw = parse_release_date(soup.get_text("\n"))
            for idx, ti in enumerate(title_infos):
                ti_text = ti.get_text("\n")
                h = ti.find(["h1", "h2"])
                title = clean_text(h.get_text(" ")) if h else ""
                if not title:
                    continue
                cats = extract_catalog_numbers(ti_text)
                rel_date, rel_raw = parse_release_date(ti_text)
                if not rel_date:
                    rel_date, rel_raw = page_date, page_date_raw
                price = parse_price_jpy(ti_text)
                tracks = self._parse_disc_index(disc_indices[idx]) if idx < len(disc_indices) else []

                # 查找本块附近的封面图（优先排除 *t.png 标题文字图）
                cover = ""
                parent = ti.parent
                if parent:
                    cover = self._best_cover_img(soup, url, parent, catalogs=cats)
                if not cover and cats:
                    cover = urljoin(url, f"img/{cats[0]}.jpg")

                rel_url = f"{url}#{cats[0]}" if idx > 0 and cats else url
                releases.append(
                    Release(
                        brand=self._classify_brand(title, series_hint),
                        label=self.default_label,
                        source=self.source_name,
                        url=rel_url,
                        title=title,
                        series=series_hint if "Series" in series_hint else "",
                        media_type=infer_media_type(f"{title} {' '.join(cats)}"),
                        catalog_numbers=cats,
                        release_date=rel_date,
                        release_date_raw=rel_raw,
                        price_jpy=price,
                        cover_image_url=cover,
                        tracks=tracks,
                    )
                )
            if releases:
                return releases

        # 单品页解析
        title = ""
        if title_infos:
            h = title_infos[0].find(["h1", "h2"])
            if h:
                title = clean_text(h.get_text(" "))
        if not title:
            for h in soup.find_all(["h1", "h2"]):
                cand = clean_text(h.get_text(" "))
                if cand and not re.match(r"^\[?Disc\.?\d+\]?$", cand, re.I):
                    title = cand
                    break
        if not title and soup.title:
            parts = [p.strip() for p in re.split(r"[|｜]", clean_text(soup.title.get_text())) if p.strip()]
            title = parts[-1] if len(parts) > 1 and parts[0] == "アイドルマスター" else (parts[0] if parts else "")
        if not title:
            return []

        body_text = soup.get_text("\n")
        catalogs = extract_catalog_numbers(f"{url} {body_text}")
        rel_date, rel_raw = parse_release_date(body_text)
        price = parse_price_jpy(body_text)

        tracks: list[Track] = []
        if disc_indices:
            for di in disc_indices:
                tracks.extend(self._parse_disc_index(di))
        if not tracks:
            ol = soup.find("ol")
            if ol:
                tracks = self._parse_disc_index(ol)
        if not tracks:
            tracks = parse_tracks_from_lines(body_text.splitlines())

        artists: list[str] = []
        for m in re.finditer(r"(?:Starring by|歌|Cast)\s*[:：]?\s*([^\n]+)", body_text):
            for p in split_people(m.group(1)):
                if p not in artists:
                    artists.append(p)
            if len(artists) >= 15:
                break

        cover_url = await self._resolve_single_cover(soup, url, catalogs, html)
        return [
            Release(
                brand=self._classify_brand(title, series_hint),
                label=self.default_label,
                source=self.source_name,
                url=url,
                title=title,
                series=series_hint if "Series" in series_hint else "",
                media_type=infer_media_type(f"{title} {' '.join(catalogs)}"),
                catalog_numbers=catalogs,
                release_date=rel_date,
                release_date_raw=rel_raw,
                price_jpy=price,
                artists=artists,
                cover_image_url=cover_url,
                tracks=tracks,
            )
        ]

    async def scrape(self) -> list[Release]:
        logger.info("[Columbia] 正在发现 765PRO / 灰姑娘官方唱片页...")
        targets = await self._discover_product_urls()
        logger.info("[Columbia] 发现 %d 个唱片详情页，开始解析...", len(targets))
        nested = await asyncio.gather(*(self._parse_product(u, s) for u, s in targets))
        return [r for sub in nested for r in sub]


# ---------------------------------------------------------------------------
# 2. シンデレラガールズ 官方门户
# ---------------------------------------------------------------------------


class CinderellaPortalScraper(BaseScraper):
    source_name = "cinderella_portal"
    default_brand = "cinderella_girls"
    default_label = "Nippon Columbia"
    LIST_URL = "https://cinderellagirls.idolmaster-official.jp/discography/"

    async def _discover_urls(self) -> list[str]:
        html = await self.http.get_text(self.LIST_URL, bypass_cache=True)
        if not html:
            return []
        soup = self._soup(html)
        urls: list[str] = []
        seen: set[str] = set()
        for a in soup.find_all("a", href=True):
            full = urljoin(self.LIST_URL, a["href"]).split("#")[0].split("?")[0]
            if (
                full.startswith(self.LIST_URL)
                and full != self.LIST_URL
                and "/page/" not in full
                and full not in seen
            ):
                seen.add(full)
                urls.append(full)
        return urls[: self.limit] if self.limit else urls

    async def _parse_detail(self, url: str) -> Release | None:
        html = await self.http.get_text(url)
        if not html:
            return None
        soup = self._soup(html)

        main = soup.find("main") or soup.find("article") or soup
        title = ""
        if soup.title:
            t = clean_text(soup.title.get_text()).split("|")[0].split("｜")[0].strip()
            if t and t.upper() not in ("DISCOGRAPHY", "DISCO GRAPHY"):
                title = t
        if not title:
            for h in main.find_all(["h1", "h2", "h3"]):
                cand = clean_text(h.get_text(" "))
                if cand and cand.upper() not in ("DISCOGRAPHY", "DISCO GRAPHY"):
                    title = cand
                    break
        if not title:
            return None

        text = main.get_text("\n")
        catalogs = extract_catalog_numbers(f"{url} {text}")
        rel_date, rel_raw = parse_release_date(text)
        price = parse_price_jpy(text)
        tracks = parse_tracks_from_lines(text.splitlines())

        artists: list[str] = []
        m = re.search(r"Starring by\s*[:：]\s*([^\n]+)", text)
        if m:
            artists = split_people(m.group(1))

        cover = ""
        for img in main.find_all("img", src=True):
            src = img["src"]
            if not any(bad in src.lower() for bad in ("logo", "banner", "icon", "btn", "ogp", "arrow")):
                cover = urljoin(url, src)
                break
        if not cover:
            cover = self._best_cover_img(soup, url, main)

        return Release(
            brand=self.default_brand,
            label=self.default_label,
            source=self.source_name,
            url=url,
            title=title,
            media_type=infer_media_type(f"{title} {' '.join(catalogs)}"),
            catalog_numbers=catalogs,
            release_date=rel_date,
            release_date_raw=rel_raw,
            price_jpy=price,
            artists=artists,
            cover_image_url=cover,
            tracks=tracks,
        )

    async def scrape(self) -> list[Release]:
        logger.info("[CinderellaPortal] 正在抓取灰姑娘官方门户 Discography...")
        urls = await self._discover_urls()
        logger.info("[CinderellaPortal] 发现 %d 张唱片，开始解析...", len(urls))
        results = await asyncio.gather(*(self._parse_detail(u) for u in urls))
        return [r for r in results if r is not None]


# ---------------------------------------------------------------------------
# 3~5. Lantis 通用适配器（Million Live! / SideM / Shiny Colors）
# ---------------------------------------------------------------------------


class LantisBaseScraper(BaseScraper):
    default_label = "Lantis"
    ENTRY_URLS: list[str] = []
    DISCOGRAPHY_JS_URL: str | None = None
    DISCOGRAPHY_JS_BASE: str = ""
    ALLOWED_HOSTS: set[str] = {"lantis.jp", "www.lantis.jp", "shinycolors.lantis.jp"}
    PATH_PREFIXES: tuple[str, ...] = ()

    def _is_in_scope(self, url: str) -> bool:
        parsed = urlparse(url)
        if parsed.netloc.lower() not in self.ALLOWED_HOSTS:
            return False
        if not self.PATH_PREFIXES:
            return True
        return any(parsed.path.startswith(p) for p in self.PATH_PREFIXES)

    async def _discover_from_js(self) -> list[tuple[str, str, str]]:
        """解析 Lantis 站点的 js/discography.js 获取全历史 CD/Digital/BD 列表 [(url, series_hint, thumb_url)]。"""
        if not self.DISCOGRAPHY_JS_URL:
            return []
        js_text = await self.http.get_text(self.DISCOGRAPHY_JS_URL, bypass_cache=True)
        if not js_text:
            return []

        discovered: dict[str, tuple[str, str]] = {}
        soup = self._soup(js_text)
        for box in soup.find_all("div", class_=re.compile(r"dsc_box")):
            h4 = box.find(["h4", "h3"])
            series_hint = clean_text(h4.get_text()).lstrip("■・ ") if h4 else ""
            for a in box.find_all("a", href=True):
                full = urljoin(self.DISCOGRAPHY_JS_BASE, a["href"]).split("#")[0]
                if not self._is_in_scope(full):
                    continue
                img = a.find("img", src=True)
                thumb = urljoin(self.DISCOGRAPHY_JS_BASE, img["src"]) if img else ""
                if "nowprinting" in thumb.lower():
                    thumb = ""
                discovered.setdefault(full, (series_hint, thumb))

        for m in re.finditer(r'href=["\']([^"\']+\.html?)["\']', js_text):
            full = urljoin(self.DISCOGRAPHY_JS_BASE, m.group(1)).split("#")[0]
            if self._is_in_scope(full):
                discovered.setdefault(full, ("", ""))

        return [(u, s, t) for u, (s, t) in discovered.items()]

    async def _discover_pages(self) -> list[tuple[str, str, str]]:
        discovered: dict[str, tuple[str, str]] = {}

        # 1. 优先从 js/discography.js 拉全历史目录
        for u, hint, thumb in await self._discover_from_js():
            discovered.setdefault(u, (hint, thumb))

        # 2. 再扫入口 HTML 页补充最新未同步进 js 的新谱（同时提取 dsc_box h4 系列标题与缩略图）
        for entry_url in self.ENTRY_URLS:
            html = await self.http.get_text(entry_url, bypass_cache=True)
            if not html:
                continue
            soup = self._soup(html)
            for box in soup.find_all("div", class_=re.compile(r"dsc_box")):
                h4 = box.find(["h4", "h3"])
                series_hint = clean_text(h4.get_text()).lstrip("■・ ") if h4 else ""
                for a in box.find_all("a", href=True):
                    full = urljoin(entry_url, a["href"]).split("#")[0]
                    if not self._is_in_scope(full):
                        continue
                    img = a.find("img", src=True)
                    thumb = urljoin(entry_url, img["src"]) if img else ""
                    if "nowprinting" in thumb.lower():
                        thumb = ""
                    discovered.setdefault(full, (series_hint, thumb))
            for a in soup.find_all("a", href=True):
                full = urljoin(entry_url, a["href"]).split("#")[0]
                if not self._is_in_scope(full):
                    continue
                if any(full.lower().endswith(ext) for ext in (".jpg", ".png", ".gif", ".pdf", ".mp4")):
                    continue
                label = clean_text(a.get_text())
                if re.search(
                    r"(?:release-item|release_item|releaseinfo/[^/]+|release_[^/]+|digital_[^/]+|discography/[^/]+|laca|lacm|labx|lzc)",
                    full,
                    re.IGNORECASE,
                ):
                    discovered.setdefault(full, (label, ""))

        items = [(u, s, t) for u, (s, t) in discovered.items()]
        return items[: self.limit] if self.limit else items

    def _extract_releases_from_page(
        self, url: str, soup: BeautifulSoup, series_hint: str, thumb_hint: str = ""
    ) -> list[Release]:
        main = soup.find("main") or soup.find(id=re.compile(r"main|content|disc|release", re.I)) or soup
        full_text = main.get_text("\n")
        catalogs = extract_catalog_numbers(f"{url} {full_text}")

        if len(catalogs) <= 2:
            h = main.find(["h1", "h2", "h3"])
            title = clean_text(h.get_text(" ")) if h else ""
            if not title and soup.title:
                title = clean_text(soup.title.get_text()).split("|")[0].split("｜")[0].strip()
            if not title:
                return []
            rel_date, rel_raw = parse_release_date(full_text)
            price = parse_price_jpy(full_text)
            tracks = parse_tracks_from_lines(full_text.splitlines())
            artists: list[str] = []
            for m in re.finditer(r"(?:アーティスト|Performed by|歌|出演者)\s*[:：]?\s*([^\n]+)", full_text):
                artists.extend(split_people(m.group(1)))
            cover = self._best_cover_img(soup, url, main, catalogs=catalogs) or thumb_hint
            return [
                Release(
                    brand=self.default_brand,
                    label=self.default_label,
                    source=self.source_name,
                    url=url,
                    title=title,
                    series=series_hint,
                    media_type=infer_media_type(f"{url} {title} {' '.join(catalogs)}"),
                    catalog_numbers=catalogs,
                    release_date=rel_date,
                    release_date_raw=rel_raw,
                    price_jpy=price,
                    artists=list(dict.fromkeys(artists)),
                    cover_image_url=cover,
                    tracks=tracks,
                )
            ]

        releases: list[Release] = []
        blocks = main.find_all(["article", "section", "li", "div"], recursive=True)
        seen_cats: set[str] = set()
        for blk in blocks:
            txt = blk.get_text("\n")
            blk_cats = extract_catalog_numbers(txt)
            if not (1 <= len(blk_cats) <= 2) or len(txt) > 6000:
                continue
            primary_cat = blk_cats[0]
            if primary_cat in seen_cats:
                continue
            seen_cats.add(primary_cat)

            heading = blk.find(["h2", "h3", "h4", "dt", "strong"])
            title = clean_text(heading.get_text(" ")) if heading else ""
            if not title:
                title = next((clean_text(x) for x in txt.splitlines() if clean_text(x)), "")
            if not title:
                continue
            rel_date, rel_raw = parse_release_date(txt)
            price = parse_price_jpy(txt)
            img = blk.find("img", src=True)
            cover = urljoin(url, img["src"]) if img else ""
            releases.append(
                Release(
                    brand=self.default_brand,
                    label=self.default_label,
                    source=self.source_name,
                    url=url,
                    title=title,
                    series=series_hint,
                    media_type=infer_media_type(f"{url} {title} {' '.join(blk_cats)}"),
                    catalog_numbers=blk_cats,
                    release_date=rel_date,
                    release_date_raw=rel_raw,
                    price_jpy=price,
                    cover_image_url=cover,
                    tracks=parse_tracks_from_lines(txt.splitlines()),
                )
            )
        return releases

    async def scrape(self) -> list[Release]:
        logger.info("[%s] 正在发现 Lantis 官方页面...", self.source_name)
        pages = await self._discover_pages()
        logger.info("[%s] 发现 %d 个目标页面，开始解析...", self.source_name, len(pages))

        async def fetch_one(u: str, hint: str, thumb: str) -> list[Release]:
            html = await self.http.get_text(u)
            if not html:
                return []
            return self._extract_releases_from_page(u, self._soup(html), hint, thumb)

        nested = await asyncio.gather(*(fetch_one(u, h, t) for u, h, t in pages))
        releases = [r for sub in nested for r in sub]
        return releases[: self.limit] if self.limit else releases


class MillionLiveScraper(LantisBaseScraper):
    source_name = "million_live_lantis"
    default_brand = "million_live"
    DISCOGRAPHY_JS_URL = "https://lantis.jp/imas/js/discography.js"
    DISCOGRAPHY_JS_BASE = "https://lantis.jp/imas/"
    ENTRY_URLS = [
        "https://lantis.jp/imas/",
        "https://lantis.jp/imas/release.html",
    ]
    PATH_PREFIXES = ("/imas/", "/release-item/")


class SideMScraper(LantisBaseScraper):
    source_name = "sidem_lantis"
    default_brand = "sidem"
    DISCOGRAPHY_JS_URL = "https://www.lantis.jp/sidem/js/discography.js"
    DISCOGRAPHY_JS_BASE = "https://www.lantis.jp/sidem/"
    ENTRY_URLS = [
        "https://www.lantis.jp/sidem/",
        "https://www.lantis.jp/sidem/releaseinfo/",
    ]
    PATH_PREFIXES = ("/sidem/", "/release-item/")


class ShinyColorsScraper(LantisBaseScraper):
    source_name = "shiny_colors_lantis"
    default_brand = "shiny_colors"
    ENTRY_URLS = [
        "https://shinycolors.lantis.jp/discography/",
    ]
    PATH_PREFIXES = ("/discography/", "/releaseinfo/", "/release-item/")


# ---------------------------------------------------------------------------
# 6. 学園アイドルマスター 唱片厂牌官网（ASOBINOTES）
# ---------------------------------------------------------------------------


class GakuenScraper(BaseScraper):
    source_name = "gakuen_label"
    default_brand = "gakuen"
    default_label = "ASOBINOTES"
    LIST_URL = "https://gakuen-label.idolmaster-official.jp/discography"

    async def _parse_detail(self, url: str) -> Release | None:
        html = await self.http.get_text(url)
        if not html:
            return None
        soup = self._soup(html)
        main = soup.find("main") or soup
        h1 = main.find(["h1", "h2"])
        title = clean_text(h1.get_text(" ")) if h1 else ""
        if not title and soup.title:
            title = clean_text(soup.title.get_text()).split("|")[0].strip()
        if not title:
            return None

        text = main.get_text("\n")
        catalogs = extract_catalog_numbers(text)
        rel_date, rel_raw = parse_release_date(text)
        price = parse_price_jpy(text)
        tracks = parse_tracks_from_lines(text.splitlines())

        is_digital = bool(re.search(r"Streaming\s*&\s*DL|Digital|配信", text, re.I))
        media_type = infer_media_type(
            f"{'Streaming&DL' if is_digital else ''} {title} {' '.join(catalogs)}",
            default="Digital" if is_digital else "CD",
        )

        # 学园流媒体单曲详情页无编号列表，直接以发行物标题作为单曲音轨并附带词曲编信息
        if not tracks and media_type == "Digital":
            tr = Track(disc=1, number=1, title=title)
            for l in text.splitlines():
                parse_credit_line(l, tr)
            tracks = [tr]

        return Release(
            brand=self.default_brand,
            label=self.default_label,
            source=self.source_name,
            url=url,
            title=title,
            media_type=media_type,
            catalog_numbers=catalogs,
            release_date=rel_date,
            release_date_raw=rel_raw,
            price_jpy=price,
            cover_image_url=self._best_cover_img(soup, url, main),
            tracks=tracks,
        )

    async def scrape(self) -> list[Release]:
        logger.info("[Gakuen] 正在抓取学园偶像大师唱片厂牌官网 Discography...")
        html = await self.http.get_text(self.LIST_URL, bypass_cache=True)
        if not html:
            return []
        soup = self._soup(html)

        urls: list[str] = []
        seen: set[str] = set()
        for a in soup.find_all("a", href=True):
            full = urljoin(self.LIST_URL, a["href"]).split("#")[0]
            if full.startswith(self.LIST_URL + "/") and full not in seen:
                seen.add(full)
                urls.append(full)
        if self.limit:
            urls = urls[: self.limit]
        logger.info("[Gakuen] 发现 %d 个详情页，开始解析...", len(urls))
        results = await asyncio.gather(*(self._parse_detail(u) for u in urls))
        return [r for r in results if r is not None]


# ---------------------------------------------------------------------------
# 7. PROJECT IM@S vα-liv（官方 microCMS JSON）
# ---------------------------------------------------------------------------


class VaLivScraper(BaseScraper):
    source_name = "va_liv_portal"
    default_brand = "va_liv"
    default_label = "ASOBINOTES"
    LIST_URL = "https://idolmaster-official.jp/va-liv/discography"
    API_URL = "https://idolmaster-official.jp/cdn/mcms/va-liv/discography/discography.json"

    async def scrape(self) -> list[Release]:
        logger.info("[vα-liv] 正在抓取 vα-liv 官方门户 Discography JSON...")
        data = await self.http.get_json(self.API_URL, bypass_cache=True)
        if not isinstance(data, dict):
            return []

        releases: list[Release] = []
        for year_key, items in sorted(data.items(), reverse=True):
            if not isinstance(items, list):
                continue
            for item in items:
                if not isinstance(item, dict):
                    continue
                title = clean_text(str(item.get("title", "")))
                if not title:
                    continue
                cats = item.get("category") or []
                artists = [clean_text(str(c)) for c in cats if clean_text(str(c))]
                types = item.get("type") or []
                type_str = " ".join(str(t) for t in types)
                rel_raw = str(item.get("release") or "")
                rel_date = rel_raw[:10] if len(rel_raw) >= 10 else year_key
                thumb = item.get("thumb") or {}
                cover = thumb.get("url", "") if isinstance(thumb, dict) else ""
                url = str(item.get("url") or f"{self.LIST_URL}#{item.get('id', '')}")
                media_type = infer_media_type(
                    f"{type_str} {title}",
                    default="Digital" if "配信" in type_str else "CD",
                )
                # 单曲配信条目从标题引号提取默认曲目名（如 6th single『ソライロ!』 -> ソライロ!）
                tracks: list[Track] = []
                if media_type == "Digital" and not re.search(r"album|ep\b|collection", title, re.I):
                    mq = re.search(r"[「『]([^」』]+)[」』]", title)
                    t_title = clean_text(mq.group(1)) if mq else title
                    tracks = [Track(disc=1, number=1, title=t_title, artists=artists)]

                releases.append(
                    Release(
                        brand=self.default_brand,
                        label=self.default_label,
                        source=self.source_name,
                        url=url,
                        title=title,
                        media_type=media_type,
                        catalog_numbers=extract_catalog_numbers(f"{title} {url}"),
                        release_date=rel_date,
                        release_date_raw=rel_raw or year_key,
                        artists=artists,
                        cover_image_url=cover,
                        tracks=tracks,
                        source_updated_at=str(item.get("updatedAt") or item.get("revisedAt") or ""),
                    )
                )
        return releases[: self.limit] if self.limit else releases


# ---------------------------------------------------------------------------
# 跨站去重与版本合并（通常盤 / 初回限定盤不区分）
# ---------------------------------------------------------------------------


def merge_releases(releases: list[Release]) -> list[Release]:
    """
    合并重复条目及同发行物的通常盤/初回限定盤：
      1. 相同品番（Catalog Number）
      2. 相同 `(brand, media_type, normalize_key(strip_edition_marker(title)))`
    合并时剥离【通常盤】/【初回限定盤】后缀，保留全部品番、来源链接与更完整的曲目列表。
    """
    by_catalog: dict[str, Release] = {}
    by_title: dict[tuple[str, str, str], Release] = {}
    merged: list[Release] = []

    def merge_into(dst: Release, src: Release) -> None:
        dst.title = strip_edition_marker(dst.title)
        if src.url and src.url != dst.url and src.url not in dst.alternate_urls:
            dst.alternate_urls.append(src.url)
        for u in src.alternate_urls:
            if u and u != dst.url and u not in dst.alternate_urls:
                dst.alternate_urls.append(u)
        for cat in src.catalog_numbers:
            if cat not in dst.catalog_numbers:
                dst.catalog_numbers.append(cat)
        if not dst.release_date and src.release_date:
            dst.release_date = src.release_date
            dst.release_date_raw = src.release_date_raw
        if dst.price_jpy is None and src.price_jpy is not None:
            dst.price_jpy = src.price_jpy
        if not dst.cover_image_url and src.cover_image_url:
            dst.cover_image_url = src.cover_image_url
        if not dst.series and src.series:
            dst.series = src.series
        if not dst.source_updated_at and src.source_updated_at:
            dst.source_updated_at = src.source_updated_at
        for artist in src.artists:
            if artist not in dst.artists:
                dst.artists.append(artist)
        dst_score = sum(1 + bool(t.lyricists) + bool(t.composers) + bool(t.artists) for t in dst.tracks)
        src_score = sum(1 + bool(t.lyricists) + bool(t.composers) + bool(t.artists) for t in src.tracks)
        if src_score > dst_score:
            dst.tracks = src.tracks

    for rel in releases:
        rel.title = strip_edition_marker(rel.title)
        existing: Release | None = None
        for cat in rel.catalog_numbers:
            if cat in by_catalog:
                existing = by_catalog[cat]
                break
        tkey = (rel.brand, rel.media_type, normalize_key(rel.title))
        if existing is None and tkey[2] and tkey in by_title:
            existing = by_title[tkey]

        if existing is not None:
            merge_into(existing, rel)
            for cat in existing.catalog_numbers:
                by_catalog[cat] = existing
        else:
            merged.append(rel)
            for cat in rel.catalog_numbers:
                by_catalog[cat] = rel
            if tkey[2]:
                by_title[tkey] = rel

    merged.sort(key=lambda r: (r.release_date or "0000-00-00", r.title), reverse=True)
    return merged


# ---------------------------------------------------------------------------
# 持久化与增量变更追踪（SQLite / JSON / CSV）
# ---------------------------------------------------------------------------


BRAND_SLUG_PREFIX: dict[str, str] = {
    "765pro": "765",
    "dearly_stars": "ds",
    "cinderella_girls": "cg",
    "million_live": "ml",
    "sidem": "sidem",
    "shiny_colors": "sc",
    "gakuen": "gakuen",
    "va_liv": "valiv",
    "cross_brand": "imas",
}

URL_CATALOG_SLUG_RE = re.compile(r"([A-Z]{3,5}-\d{4,6}(?:[_~〜～-]\d{1,5})?)", re.I)


def _clean_catalog_slug(cat: str) -> str:
    s = re.sub(r"[〜～~→_]+", "-", cat.strip())
    s = re.sub(r"[^A-Za-z0-9-]+", "", s)
    s = re.sub(r"-{2,}", "-", s).strip("-")
    return s.upper()


def release_canonical_key(r: Release) -> str:
    if r.catalog_numbers:
        primary = sorted(r.catalog_numbers)[0]
        return f"cat:{primary}"
    return f"title:{r.brand}:{r.media_type}:{normalize_key(r.title)}"


def compute_release_slug(
    canonical_key: str,
    brand: str,
    source: str,
    url: str,
    catalog_numbers: list[str],
) -> str:
    """
    生成确定性、URL 安全的永久标识：
      1. 优先取首选品番（如 LACM-14781、COCC-17066、LABX-8814-8816）
      2. 无品番时取官网路径/锚点中的稳定官方 ID（如 gakuen-k6kl0pasb0、valiv-rSYQ8HaAM、ml-SPARKLE2-04）
      3. 兜底取品牌前缀 + canonical_key 的 10 位确定性哈希（如 cg-9a3fcfe8dc）
    """
    prefix = BRAND_SLUG_PREFIX.get(brand, "imas")
    if catalog_numbers:
        primary = sorted(catalog_numbers)[0]
        slug = _clean_catalog_slug(primary)
        if slug:
            return slug

    parsed = urlparse(url or "")
    path = parsed.path.rstrip("/")
    seg = path.rsplit("/", 1)[-1] if path else ""

    if source == "gakuen_label" and seg and re.match(r"^[A-Za-z0-9_-]{4,40}$", seg):
        return f"gakuen-{seg}"

    if source == "va_liv_portal":
        if parsed.fragment and re.match(r"^[A-Za-z0-9_-]{3,40}$", parsed.fragment):
            return f"valiv-{parsed.fragment}"
        if seg and re.match(r"^[A-Za-z0-9_-]{4,40}$", seg):
            return f"valiv-{seg}"

    if source in ("million_live_lantis", "sidem_lantis", "shiny_colors_lantis"):
        stem = re.sub(r"\.html?$", "", seg, flags=re.I)
        stem = re.sub(r"^release_", "", stem, flags=re.I)
        m = URL_CATALOG_SLUG_RE.search(stem)
        if m:
            return _clean_catalog_slug(m.group(1))
        if stem and re.match(r"^[A-Za-z0-9_-]{3,48}$", stem):
            clean_stem = re.sub(r"[^A-Za-z0-9-]+", "-", stem).strip("-")
            if clean_stem:
                return f"{prefix}-{clean_stem}"

    short_hash = hashlib.sha256(canonical_key.encode("utf-8")).hexdigest()[:10]
    return f"{prefix}-{short_hash}"


def allocate_unique_slug(base_slug: str, canonical_key: str, used_lower: set[str]) -> str:
    candidate = base_slug
    if candidate.lower() not in used_lower:
        used_lower.add(candidate.lower())
        return candidate
    suffix = hashlib.sha256(canonical_key.encode("utf-8")).hexdigest()[:4]
    candidate = f"{base_slug}-{suffix}"
    n = 2
    while candidate.lower() in used_lower:
        candidate = f"{base_slug}-{suffix}-{n}"
        n += 1
    used_lower.add(candidate.lower())
    return candidate


def release_content_hash(r: Release) -> str:
    payload = {
        "title": r.title,
        "media_type": r.media_type,
        "catalog_numbers": sorted(r.catalog_numbers),
        "release_date": r.release_date,
        "cover_image_url": r.cover_image_url,
        "tracks": [(t.disc, t.number, t.title) for t in r.tracks],
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:24]


def init_sqlite_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        PRAGMA journal_mode=WAL;
        PRAGMA foreign_keys=ON;

        CREATE TABLE IF NOT EXISTS releases (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            slug TEXT NOT NULL UNIQUE,
            canonical_key TEXT NOT NULL UNIQUE,
            brand TEXT NOT NULL,
            label TEXT NOT NULL,
            source TEXT NOT NULL,
            url TEXT NOT NULL,
            title TEXT NOT NULL,
            series TEXT,
            media_type TEXT NOT NULL,
            catalog_numbers TEXT NOT NULL,
            release_date TEXT,
            release_date_raw TEXT,
            price_jpy INTEGER,
            artists TEXT NOT NULL,
            cover_image_url TEXT,
            alternate_urls TEXT NOT NULL,
            content_hash TEXT NOT NULL,
            first_seen_at TEXT NOT NULL,
            content_updated_at TEXT NOT NULL,
            fetched_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tracks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            release_id INTEGER NOT NULL,
            disc INTEGER NOT NULL,
            track_number INTEGER,
            title TEXT NOT NULL,
            artists TEXT NOT NULL,
            lyricists TEXT NOT NULL,
            composers TEXT NOT NULL,
            arrangers TEXT NOT NULL,
            FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS release_changes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            release_id INTEGER NOT NULL,
            change_type TEXT NOT NULL, -- added | tracks_updated | metadata_updated
            summary TEXT NOT NULL,
            detected_at TEXT NOT NULL,
            FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS release_bindings (
            release_id INTEGER PRIMARY KEY,
            navidrome_album_id TEXT,
            upload_folder TEXT,
            status TEXT NOT NULL DEFAULT 'uploaded', -- uploaded | manual_bound | ignored
            note TEXT,
            updated_at TEXT NOT NULL,
            FOREIGN KEY (release_id) REFERENCES releases(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS sync_runs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at TEXT NOT NULL,
            finished_at TEXT NOT NULL,
            total_releases INTEGER NOT NULL,
            total_tracks INTEGER NOT NULL,
            added_count INTEGER NOT NULL,
            updated_count INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_releases_brand ON releases(brand);
        CREATE INDEX IF NOT EXISTS idx_releases_date ON releases(release_date);
        CREATE INDEX IF NOT EXISTS idx_releases_updated ON releases(content_updated_at);
        CREATE INDEX IF NOT EXISTS idx_tracks_release ON tracks(release_id);
        CREATE INDEX IF NOT EXISTS idx_changes_detected ON release_changes(detected_at);
        """
    )
    ensure_slug_column(conn)


def ensure_slug_column(conn: sqlite3.Connection) -> int:
    cols = {row[1] for row in conn.execute("PRAGMA table_info(releases)").fetchall()}
    if "slug" not in cols:
        conn.execute("ALTER TABLE releases ADD COLUMN slug TEXT")

    existing_rows = conn.execute(
        "SELECT id, slug, canonical_key, brand, source, url, catalog_numbers FROM releases ORDER BY canonical_key ASC"
    ).fetchall()
    used_lower: set[str] = {
        str(r[1]).lower() for r in existing_rows if r[1] and str(r[1]).strip()
    }
    backfilled = 0
    for row in existing_rows:
        if row[1] and str(row[1]).strip():
            continue
        cats = json.loads(row[6] or "[]")
        base_slug = compute_release_slug(row[2], row[3], row[4], row[5], cats)
        slug = allocate_unique_slug(base_slug, row[2], used_lower)
        conn.execute("UPDATE releases SET slug = ? WHERE id = ?", (slug, row[0]))
        backfilled += 1

    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_releases_slug_nocase ON releases(slug COLLATE NOCASE)")
    return backfilled


def upsert_sqlite(releases: list[Release], path: Path, started_at: str) -> tuple[int, int]:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.row_factory = sqlite3.Row
    now = datetime.now(timezone.utc).isoformat()
    added_count = 0
    updated_count = 0

    try:
        init_sqlite_schema(conn)
        cur = conn.cursor()
        is_initial_seed = cur.execute("SELECT COUNT(*) FROM releases").fetchone()[0] == 0
        recent_cutoff = (datetime.now(timezone.utc) - timedelta(days=60)).strftime("%Y-%m-%d")

        existing_map: dict[str, sqlite3.Row] = {
            row["canonical_key"]: row
            for row in cur.execute("SELECT * FROM releases")
        }
        used_slugs_lower: set[str] = {
            str(row["slug"]).lower()
            for row in existing_map.values()
            if row["slug"]
        }

        for r in releases:
            ckey = release_canonical_key(r)
            chash = release_content_hash(r)
            existing = existing_map.get(ckey)

            if existing is None:
                base_slug = compute_release_slug(ckey, r.brand, r.source, r.url, r.catalog_numbers)
                slug = allocate_unique_slug(base_slug, ckey, used_slugs_lower)
                # 首次建库时用发售日或官方 updatedAt 作为内容时间，避免 1000+ 历史盘全部刷屏“今日更新”
                initial_updated = (
                    r.source_updated_at
                    or (f"{r.release_date}T00:00:00+00:00" if len(r.release_date) == 10 else now)
                    if is_initial_seed
                    else now
                )
                cur.execute(
                    """
                    INSERT INTO releases (
                        slug, canonical_key, brand, label, source, url, title, series, media_type,
                        catalog_numbers, release_date, release_date_raw, price_jpy,
                        artists, cover_image_url, alternate_urls, content_hash,
                        first_seen_at, content_updated_at, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        slug, ckey, r.brand, r.label, r.source, r.url, r.title, r.series, r.media_type,
                        json.dumps(r.catalog_numbers, ensure_ascii=False),
                        r.release_date, r.release_date_raw, r.price_jpy,
                        json.dumps(r.artists, ensure_ascii=False),
                        r.cover_image_url,
                        json.dumps(r.alternate_urls, ensure_ascii=False),
                        chash, now, initial_updated, now,
                    ),
                )
                rel_id = cur.lastrowid
                _replace_tracks(cur, rel_id, r.tracks)
                added_count += 1

                if not is_initial_seed:
                    cur.execute(
                        "INSERT INTO release_changes (release_id, change_type, summary, detected_at) VALUES (?, ?, ?, ?)",
                        (rel_id, "added", f"官网新增发行（{len(r.tracks)} 首曲目）", now),
                    )
                elif r.release_date and r.release_date >= recent_cutoff:
                    cur.execute(
                        "INSERT INTO release_changes (release_id, change_type, summary, detected_at) VALUES (?, ?, ?, ?)",
                        (rel_id, "added", f"近期发行（发售日 {r.release_date}）", initial_updated),
                    )
            else:
                rel_id = existing["id"]
                if existing["content_hash"] != chash:
                    old_track_count = cur.execute(
                        "SELECT COUNT(*) FROM tracks WHERE release_id = ?", (rel_id,)
                    ).fetchone()[0]
                    diffs: list[str] = []
                    if len(r.tracks) != old_track_count:
                        diffs.append(f"曲目数 {old_track_count} → {len(r.tracks)}")
                    if (existing["cover_image_url"] or "") != (r.cover_image_url or "") and r.cover_image_url:
                        diffs.append("更新封面")
                    if (existing["release_date"] or "") != (r.release_date or "") and r.release_date:
                        diffs.append(f"发售日 {r.release_date}")
                    change_type = "tracks_updated" if len(r.tracks) != old_track_count else "metadata_updated"
                    summary = "、".join(diffs) if diffs else "官网详情内容更新"

                    cur.execute(
                        """
                        UPDATE releases SET
                            brand=?, label=?, source=?, url=?, title=?, series=?, media_type=?,
                            catalog_numbers=?, release_date=?, release_date_raw=?, price_jpy=?,
                            artists=?, cover_image_url=?, alternate_urls=?, content_hash=?,
                            content_updated_at=?, fetched_at=?
                        WHERE id=?
                        """,
                        (
                            r.brand, r.label, r.source, r.url, r.title, r.series, r.media_type,
                            json.dumps(r.catalog_numbers, ensure_ascii=False),
                            r.release_date, r.release_date_raw, r.price_jpy,
                            json.dumps(r.artists, ensure_ascii=False),
                            r.cover_image_url,
                            json.dumps(r.alternate_urls, ensure_ascii=False),
                            chash, now, now, rel_id,
                        ),
                    )
                    _replace_tracks(cur, rel_id, r.tracks)
                    cur.execute(
                        "INSERT INTO release_changes (release_id, change_type, summary, detected_at) VALUES (?, ?, ?, ?)",
                        (rel_id, change_type, summary, now),
                    )
                    updated_count += 1
                else:
                    cur.execute("UPDATE releases SET fetched_at=? WHERE id=?", (now, rel_id))

        cur.execute(
            """
            INSERT INTO sync_runs (started_at, finished_at, total_releases, total_tracks, added_count, updated_count)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (started_at, now, len(releases), sum(len(r.tracks) for r in releases), added_count, updated_count),
        )
        conn.commit()
    finally:
        conn.close()

    logger.info(
        "已写入 SQLite: %s (共 %d 条，新增 %d，更新 %d)",
        path,
        len(releases),
        added_count,
        updated_count,
    )
    return added_count, updated_count


def _replace_tracks(cur: sqlite3.Cursor, release_id: int, tracks: list[Track]) -> None:
    cur.execute("DELETE FROM tracks WHERE release_id = ?", (release_id,))
    for tr in tracks:
        cur.execute(
            """
            INSERT INTO tracks (
                release_id, disc, track_number, title,
                artists, lyricists, composers, arrangers
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                release_id,
                tr.disc,
                tr.number,
                tr.title,
                json.dumps(tr.artists, ensure_ascii=False),
                json.dumps(tr.lyricists, ensure_ascii=False),
                json.dumps(tr.composers, ensure_ascii=False),
                json.dumps(tr.arrangers, ensure_ascii=False),
            ),
        )


def export_json(releases: list[Release], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_releases": len(releases),
        "total_tracks": sum(len(r.tracks) for r in releases),
        "releases": [r.to_dict() for r in releases],
    }
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    logger.info("已导出 JSON: %s (%d 条记录)", path, len(releases))


def export_csv(releases: list[Release], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "brand", "label", "source", "title", "series", "media_type",
        "catalog_numbers", "release_date", "price_jpy", "artists",
        "track_count", "url", "alternate_urls", "cover_image_url",
    ]
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in releases:
            writer.writerow(
                {
                    "brand": r.brand,
                    "label": r.label,
                    "source": r.source,
                    "title": r.title,
                    "series": r.series,
                    "media_type": r.media_type,
                    "catalog_numbers": "; ".join(r.catalog_numbers),
                    "release_date": r.release_date,
                    "price_jpy": r.price_jpy if r.price_jpy is not None else "",
                    "artists": "; ".join(r.artists),
                    "track_count": len(r.tracks),
                    "url": r.url,
                    "alternate_urls": "; ".join(r.alternate_urls),
                    "cover_image_url": r.cover_image_url,
                }
            )
    logger.info("已导出 CSV: %s (%d 条记录)", path, len(releases))


# ---------------------------------------------------------------------------
# 注册表与 CLI 入口
# ---------------------------------------------------------------------------

SCRAPER_REGISTRY: dict[str, type[BaseScraper]] = {
    "columbia": ColumbiaScraper,
    "cinderella": CinderellaPortalScraper,
    "million_live": MillionLiveScraper,
    "sidem": SideMScraper,
    "shiny_colors": ShinyColorsScraper,
    "gakuen": GakuenScraper,
    "va_liv": VaLivScraper,
}


async def run_aggregator(args: argparse.Namespace) -> int:
    started_at = datetime.now(timezone.utc).isoformat()
    selected_keys = list(SCRAPER_REGISTRY.keys()) if "all" in args.brands else args.brands
    cache_dir = None if args.no_cache else Path(args.cache_dir)

    all_releases: list[Release] = []
    async with PoliteHttpClient(
        concurrency=args.concurrency,
        delay=args.delay,
        cache_dir=cache_dir,
    ) as http:
        scrapers = [SCRAPER_REGISTRY[k](http, limit=args.limit) for k in selected_keys]
        results = await asyncio.gather(*(s.scrape() for s in scrapers), return_exceptions=True)
        for key, res in zip(selected_keys, results):
            if isinstance(res, Exception):
                logger.error("站点 [%s] 抓取异常: %s", key, res)
            else:
                logger.info("站点 [%s] 获取 %d 条记录", key, len(res))
                all_releases.extend(res)

    merged = merge_releases(all_releases)
    logger.info(
        "聚合完成：原始 %d 条 -> 去重合并后 %d 条（共 %d 首曲目）",
        len(all_releases),
        len(merged),
        sum(len(r.tracks) for r in merged),
    )

    if args.json:
        export_json(merged, Path(args.json))
    if args.csv:
        export_csv(merged, Path(args.csv))
    if args.sqlite:
        upsert_sqlite(merged, Path(args.sqlite), started_at)

    if not (args.json or args.csv or args.sqlite):
        print(json.dumps([r.to_dict() for r in merged[:10]], ensure_ascii=False, indent=2))
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="聚合《偶像大师》全系列官网 Discography 元数据")
    parser.add_argument("--brands", nargs="+", default=["all"], choices=["all", *SCRAPER_REGISTRY.keys()])
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--delay", type=float, default=0.3)
    parser.add_argument("--cache-dir", default=".imas_cache")
    parser.add_argument("--no-cache", action="store_true")
    parser.add_argument("--json", help="导出完整 JSON 路径")
    parser.add_argument("--csv", help="导出 CSV 路径")
    parser.add_argument("--sqlite", help="增量写入 SQLite 数据库路径")
    parser.add_argument("-v", "--verbose", action="store_true")
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if args.verbose:
        logging.getLogger().setLevel(logging.DEBUG)
    return asyncio.run(run_aggregator(args))


if __name__ == "__main__":
    sys.exit(main())
