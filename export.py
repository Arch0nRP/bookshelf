#!/usr/bin/env python3
"""Export the two Calibre libraries to JSON + cover thumbnails."""
import json, re, sqlite3, time, unicodedata
from collections import defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
OVERRIDES = json.loads((ROOT / "overrides.json").read_text(encoding="utf-8")) \
            if (ROOT / "overrides.json").exists() else {}

OUT_DATA   = ROOT / CONFIG["output_dir"]
OUT_COVERS = ROOT / CONFIG["covers_dir"]
OUT_DATA.mkdir(parents=True, exist_ok=True)
for sz in CONFIG["cover_sizes"]:
    (OUT_COVERS / str(sz)).mkdir(parents=True, exist_ok=True)

def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().strip()
    s = re.sub(r"[^\w\s-]", "", s)
    s = re.sub(r"[\s_-]+", "-", s).strip("-")
    return s or "untitled"

def split_accent_tags(tags):
    """Separate accent tags (her/him) from display tags.
    Returns (display_tags, accent_color_or_None)."""
    accent_map = {k.lower(): v for k, v in CONFIG.get("accent_tags", {}).items()}
    display, accent = [], None
    for t in tags:
        tl = t.lower().strip()
        if tl in accent_map:
            if accent is None:
                accent = accent_map[tl]
        else:
            display.append(t)
    return display, accent

TIERS = "SABCDE"
TIER_TAG = re.compile(r"^tier\s*[.:_-]\s*([sabcde])$", re.I)
TOREAD_TAG = re.compile(r"^status\s*[.:_-]\s*to[ _-]?read$", re.I)

def split_rank_tags(tags):
    """Pull tier.S ... tier.E and status.toread out of the display tags.
    Returns (other_tags, best_tier_or_None, toread)."""
    rest, tiers, toread = [], [], False
    for t in tags:
        m = TIER_TAG.match(t.strip())
        if m:
            tiers.append(m.group(1).upper())
        elif TOREAD_TAG.match(t.strip()):
            toread = True
        else:
            rest.append(t)
    return rest, min(tiers, key=TIERS.index) if tiers else None, toread

def open_readonly(db: Path):
    """Open metadata.db read-only, retrying on lock."""
    for _ in range(5):
        try:
            conn = sqlite3.connect(f"file:{db}?mode=ro", uri=True, timeout=10)
            conn.row_factory = sqlite3.Row
            conn.execute("SELECT 1 FROM books LIMIT 1")
            return conn
        except sqlite3.OperationalError:
            import time; time.sleep(1)
    raise RuntimeError(f"Could not open {db}")

def log(msg):
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)


def write_json(path, data, indent=None):
    """Atomic JSON write — temp file + replace, so readers never see partial JSON."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    kwargs = {"ensure_ascii": False}
    if indent is not None:
        kwargs["indent"] = indent
    else:
        kwargs["separators"] = (",", ":")
    tmp.write_text(json.dumps(data, **kwargs), encoding="utf-8")
    tmp.replace(path)

def read_library(library: Path):
    conn = open_readonly(library / "metadata.db")

    books = {}
    has_added = any(c[1] == "timestamp" for c in conn.execute("PRAGMA table_info(books)"))
    added_col = "timestamp" if has_added else "NULL"  # Calibre's "date added"
    for r in conn.execute(f"SELECT id, title, series_index, pubdate, path, has_cover, {added_col} AS added FROM books"):
        books[r["id"]] = {
            "id": r["id"], "title": r["title"],
            "series_index": r["series_index"], "pubdate": r["pubdate"],
            "path": r["path"], "has_cover": bool(r["has_cover"]),
            "added": r["added"],
        }

    authors_by_book = defaultdict(list)
    for r in conn.execute("""SELECT bal.book, a.name FROM books_authors_link bal
                             JOIN authors a ON a.id = bal.author"""):
        authors_by_book[r[0]].append(r[1].replace("|", ","))  # Calibre stores ',' as '|'

    # series: prefer books.series_id (v5+), fall back to books_series_link
    series_by_book = {}
    cols = [c[1] for c in conn.execute("PRAGMA table_info(books)")]
    if "series_id" in cols:
        for r in conn.execute("""SELECT b.id, s.name, b.series_index
                                 FROM books b LEFT JOIN series s ON s.id = b.series_id"""):
            if r[1]:
                series_by_book[r[0]] = {"name": r[1], "index": r[2]}
    else:
        for r in conn.execute("""SELECT bsl.book, s.name, b.series_index
                                 FROM books_series_link bsl
                                 JOIN series s ON s.id = bsl.series
                                 JOIN books b ON b.id = bsl.book"""):
            series_by_book[r[0]] = {"name": r[1], "index": r[2]}

    tags_by_book = defaultdict(list)
    for r in conn.execute("""SELECT btl.book, t.name FROM books_tags_link btl
                             JOIN tags t ON t.id = btl.tag"""):
        tags_by_book[r[0]].append(r[1])

    comments_by_book = {}
    for r in conn.execute("SELECT book, text FROM comments"):
        comments_by_book[r[0]] = r[1] or ""

    conn.close()

    out = []
    for bid, b in books.items():
        s = series_by_book.get(bid)
        out.append({
            "raw_id": bid,
            "title": b["title"],
            "series": s["name"] if s else None,
            "series_index": s["index"] if s else None,
            "authors": authors_by_book.get(bid, []),
            "tags": tags_by_book.get(bid, []),
            "comment": comments_by_book.get(bid, ""),
            "pubdate": b["pubdate"],
            "path": b["path"],
            "has_cover": b["has_cover"],
            "added": b["added"],
        })
    return out

def make_covers(library: Path, raw_id: int, rel_path: str, has_cover: bool, key: str):
    if not has_cover:
        return None
    src_dir = library / rel_path
    src = None
    for name in ("cover.jpg", "cover.jpeg", "cover.png", "cover.webp"):
        p = src_dir / name
        if p.exists():
            src = p; break
    if not src:
        return None

    from PIL import Image
    src_mtime = src.stat().st_mtime
    result = {}
    for sz in CONFIG["cover_sizes"]:
        out = OUT_COVERS / str(sz) / f"{key}.webp"
        if out.exists() and out.stat().st_mtime >= src_mtime:
            result[str(sz)] = f"covers/{sz}/{key}.webp"
            continue
        try:
            img = Image.open(src).convert("RGB")
            img.thumbnail((sz, int(sz * 1.5)))
            img.save(out, "WEBP", quality=80)
            result[str(sz)] = f"covers/{sz}/{key}.webp"
        except Exception as e:
            print(f"  cover fail {key}: {e}")
    return result or None

def process_library(name: str, lib_path: Path):
    log(f"Reading {name}: {lib_path}")
    raw = read_library(lib_path)
    log(f"  {len(raw)} books found")

    books = []
    total = len(raw)
    step = max(1, total // 20)  # ~20 progress lines regardless of library size

    for i, b in enumerate(raw, 1):
        key = f"{name}-{b['raw_id']}"
        cover = make_covers(lib_path, b["raw_id"], b["path"], b["has_cover"], key)

        tags, tier, toread = split_rank_tags(b["tags"])
        display_tags, accent = split_accent_tags(tags)

        typ = None
        for t in display_tags:
            tl = t.lower().strip()
            if tl in CONFIG["type_tags"]:
                typ = CONFIG["type_tags"][tl]; break

        year = None
        if b["pubdate"]:
            try: year = int(b["pubdate"][:4])
            except (ValueError, TypeError): pass
        if year is not None and year <= 101:  # Calibre's "no date" placeholder
            year = None

        books.append({
            "id": key, "library": name,
            "title": b["title"], "authors": b["authors"],
            "series": b["series"], "series_index": b["series_index"],
            "tags": display_tags, "accent": accent, "type": typ,
            "comment": b["comment"], "year": year, "cover": cover,
            "tier": tier, "toread": toread, "added": b["added"],
        })

        if i % step == 0 or i == total:
            log(f"  processed {i}/{total}")

    return books

def build_series(books):
    """Group series-library books by series; everything without a series is a standalone."""
    by_series = defaultdict(list)
    standalones = []
    for b in books:
        (by_series[b["series"]] if b["series"] else standalones).append(b)

    out = []
    for name, sbooks in by_series.items():
        sbooks.sort(key=lambda x: (x["series_index"] if x["series_index"] is not None else 9999,
                                   x["title"].lower()))
        slug = OVERRIDES.get("series_renames", {}).get(name, slugify(name))

        indices = [b["series_index"] for b in sbooks if b["series_index"] is not None]
        whole = [i for i in indices if float(i).is_integer()]
        max_idx = int(max(whole)) if whole else 0
        owned_int = {int(i) for i in whole}
        gaps = [i for i in range(1, max_idx + 1) if i not in owned_int]

        first = next((b for b in sbooks if b["series_index"] == 1), sbooks[0])

        complete = slug in OVERRIDES.get("completed_series", [])
        total_known = OVERRIDES.get("series_totals", {}).get(slug)

        # earliest year / type summary
        years = [b["year"] for b in sbooks if b["year"]]
        types = [b["type"] for b in sbooks if b["type"]]
        series_type = max(set(types), key=types.count) if types else None

        # one tier for the whole series: any book can carry the tag, highest wins
        tiers = {b["tier"] for b in sbooks if b["tier"]}
        if len(tiers) > 1:
            log(f"  warning: '{name}' has tiers {', '.join(sorted(tiers, key=TIERS.index))}; using the highest")

        out.append({
            "tier": min(tiers, key=TIERS.index) if tiers else None,
            "added": max((b["added"] for b in sbooks if b["added"]), default=None),
            "slug": slug,
            "name": name,
            "authors": sorted({a for b in sbooks for a in b["authors"]}),
            "bookCount": len(sbooks),
            "indices": indices,
            "gaps": gaps,
            "totalKnown": total_known,
            "complete": complete,
            "firstBookId": first["id"],
            "firstCover": first["cover"],
            "books": [b["id"] for b in sbooks],
            "earliestYear": min(years) if years else None,
            "latestYear": max(years) if years else None,
            "type": series_type,
        })

    featured = [f["slug"] if isinstance(f, dict) else f for f in OVERRIDES.get("featured", [])]
    for s in out:
        s["featured"] = s["slug"] in featured
        s["featuredNote"] = next((f.get("note") for f in OVERRIDES.get("featured", [])
                                  if isinstance(f, dict) and f["slug"] == s["slug"]), None)

    out.sort(key=lambda x: x["name"].lower())
    return out, standalones

def build_authors(all_books, series_list):
    series_by_book_id = {}
    for s in series_list:
        for bid in s["books"]:
            series_by_book_id[bid] = s["slug"]

    by_author = defaultdict(lambda: {"name": None, "slug": None, "books": [], "series": set()})
    for b in all_books:
        for a in b["authors"]:
            entry = by_author[a]
            entry["name"] = a
            entry["slug"] = slugify(a)
            entry["books"].append(b["id"])
            if b["id"] in series_by_book_id:
                entry["series"].add(series_by_book_id[b["id"]])

    result = []
    for e in by_author.values():
        result.append({
            "slug": e["slug"], "name": e["name"],
            "bookCount": len(e["books"]),
            "series": sorted(e["series"]),
            "books": sorted(e["books"]),
        })
    result.sort(key=lambda x: x["name"].lower())
    return result

def build_stats(series_list, standalones, all_books):
    return {
        "totalBooks": len(all_books),
        "totalSeries": len(series_list),
        "totalStandalones": len(standalones),
        "completeSeries": sum(1 for s in series_list if s["complete"]),
        "seriesWithGaps": sum(1 for s in series_list if s["gaps"]),
        "generatedAt": datetime.now().isoformat(),
    }

def write_synopses(books):
    """One small file per book, fetched only when it is shown.
    Removes files for books that are gone or hidden."""
    folder = OUT_DATA / "synopsis"
    folder.mkdir(exist_ok=True)
    wanted = set()
    for b in books:
        text = (b.pop("comment", "") or "").strip()
        b["hasComment"] = bool(text)
        if not text:
            continue
        path = folder / f"{b['id']}.json"
        wanted.add(path.name)
        new = json.dumps({"html": text}, ensure_ascii=False, separators=(",", ":"))
        if not path.exists() or path.read_text(encoding="utf-8") != new:
            write_json(path, {"html": text})
    for old in folder.glob("*.json"):
        if old.name not in wanted:
            old.unlink()

def main():
    start = time.time()
    log("Export starting")

    log("Stage 1/5: reading libraries")
    series_raw = process_library("series", Path(CONFIG["libraries"]["series"]))
    standalone_raw = process_library("standalones", Path(CONFIG["libraries"]["standalones"]))

    log("Stage 2/5: grouping series")
    # Drop hidden books first, so they don't count towards any series
    hidden_books = set(OVERRIDES.get("hidden_books", []))
    series_raw = [b for b in series_raw if b["id"] not in hidden_books]
    standalone_raw = [b for b in standalone_raw if b["id"] not in hidden_books]

    series_list, series_lib_standalones = build_series(series_raw)
    all_standalones = series_lib_standalones + standalone_raw

    # A hidden series takes its books with it
    hidden_series = set(OVERRIDES.get("hidden_series", []))
    hidden_ids = {bid for s in series_list if s["slug"] in hidden_series for bid in s["books"]}
    series_list = [s for s in series_list if s["slug"] not in hidden_series]
    all_books = [b for b in series_raw + standalone_raw if b["id"] not in hidden_ids]

    # Don't publish thumbnails of anything hidden
    for bid in hidden_books | hidden_ids:
        for sz in CONFIG["cover_sizes"]:
            (OUT_COVERS / str(sz) / f"{bid}.webp").unlink(missing_ok=True)

    log("Stage 3/5: building authors")
    authors = build_authors(all_books, series_list)

    log("Stage 4/5: building stats")
    stats = build_stats(series_list, all_standalones, all_books)

    log("Stage 5/5: writing JSON files")
    # all_standalones holds the same dicts, so this strips their text too
    write_synopses(all_books)
    books_dict = {b["id"]: b for b in all_books}

    write_json(OUT_DATA / "series.json", series_list)
    write_json(OUT_DATA / "standalones.json", all_standalones)
    write_json(OUT_DATA / "books.json", books_dict)
    write_json(OUT_DATA / "authors.json", authors)
    write_json(OUT_DATA / "stats.json", stats, indent=2)
    write_json(OUT_DATA / "featured.json", OVERRIDES.get("featured", []))
    write_json(OUT_DATA / "overrides.json", OVERRIDES) 

if __name__ == "__main__":
    main()