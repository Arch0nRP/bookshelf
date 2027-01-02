#!/usr/bin/env python3
"""Export the two Calibre libraries to JSON + cover thumbnails."""
import json, re, sqlite3, sys, time, unicodedata
from html import unescape
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    sys.exit("Pillow is required for cover thumbnails. Install it with:  pip install -r requirements.txt")

ROOT = Path(__file__).parent
CONFIG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
OVERRIDES = json.loads((ROOT / "overrides.json").read_text(encoding="utf-8")) \
            if (ROOT / "overrides.json").exists() else {}

HIDDEN_BOOKS = set(OVERRIDES.get("hidden_books", []))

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
    # as_uri() percent-encodes the path; a hand-built "file:" string breaks on # % ?
    uri = f"{db.resolve().as_uri()}?mode=ro"
    for _ in range(5):
        conn = None
        try:
            conn = sqlite3.connect(uri, uri=True, timeout=10)
            conn.row_factory = sqlite3.Row
            conn.execute("SELECT 1 FROM books LIMIT 1")
            return conn
        except sqlite3.OperationalError:
            if conn is not None:
                conn.close()
            time.sleep(1)
    raise RuntimeError(f"Could not open {db}")

def log(msg):
    print(f"[{datetime.now().strftime('%H:%M:%S')}] {msg}", flush=True)


# Counts files that really changed during this run. Used so that `generatedAt`
# only moves when the published output does (otherwise every export looks like
# a change to git and publish.ps1 can never say "No changes to publish").
_changes = 0

def _note_change():
    global _changes
    _changes += 1

def write_json(path, data, indent=None):
    """Atomic JSON write (temp file + replace, so readers never see partial JSON).
    Skips the write when the content is identical, and returns True if it wrote."""
    kwargs = {"ensure_ascii": False}
    if indent is not None:
        kwargs["indent"] = indent
    else:
        kwargs["separators"] = (",", ":")
    text = json.dumps(data, **kwargs)
    if path.exists() and path.read_text(encoding="utf-8") == text:
        path.touch()  # keep mtime fresh so server.py's needs_export() stays quiet
        return False
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    tmp.replace(path)
    _note_change()
    return True

def unique_slugs(items, get_slug, label, describe=str):
    """Give every item a unique slug. `items` must already be in a stable order; the
    first claimant keeps the plain slug and later ones get -2, -3...
    Returns the slugs in the same order as `items`. Collisions are logged, because
    URLs (and the slug-keyed keys in overrides.json) depend on them."""
    used, out = set(), []
    for item in items:
        base = get_slug(item)
        slug, n = base, 2
        while slug in used:
            slug = f"{base}-{n}"
            n += 1
        if slug != base:
            log(f"  warning: {label} slug '{base}' is taken; '{describe(item)}' becomes '{slug}'")
        used.add(slug)
        out.append(slug)
    return out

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

def make_covers(library: Path, rel_path: str, has_cover: bool, key: str):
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

    src_mtime = src.stat().st_mtime
    result = {}
    for sz in CONFIG["cover_sizes"]:
        out = OUT_COVERS / str(sz) / f"{key}.webp"
        if out.exists() and out.stat().st_mtime >= src_mtime:
            result[str(sz)] = f"covers/{sz}/{key}.webp"
            continue
        try:
            previous = out.read_bytes() if out.exists() else None
            img = Image.open(src).convert("RGB")
            img.thumbnail((sz, int(sz * 1.5)))
            img.save(out, "WEBP", quality=80)
            if previous != out.read_bytes():
                _note_change()
                if previous is not None:  # a different picture, not just a newer file
                    CHANGED_COVERS.add(key)
            result[str(sz)] = f"covers/{sz}/{key}.webp"
        except Exception as e:
            print(f"  cover fail {key}: {e}")
    return result or None

# book id -> (library folder, book folder, has_cover). Thumbnails are made later, only
# for books that survive the hidden filters, so nothing hidden is ever generated.
COVER_SRC = {}
CHANGED_COVERS = set()  # book ids whose thumbnail differs from the last export

def process_library(name: str, lib_path: Path):
    log(f"Reading {name}: {lib_path}")
    raw = read_library(lib_path)
    log(f"  {len(raw)} books found")

    books = []

    for b in raw:
        key = f"{name}-{b['raw_id']}"
        COVER_SRC[key] = (lib_path, b["path"], b["has_cover"])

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
            "comment": b["comment"], "year": year, "cover": None,
            "tier": tier, "toread": toread, "added": b["added"],
        })

    return books

def apply_covers(books):
    """Build thumbnails for the given (visible) books and record their paths."""
    total = len(books)
    step = max(1, total // 20)  # ~20 progress lines regardless of library size
    for i, b in enumerate(books, 1):
        lib_path, rel_path, has_cover = COVER_SRC[b["id"]]
        b["cover"] = make_covers(lib_path, rel_path, has_cover, b["id"])
        if i % step == 0 or i == total:
            log(f"  thumbnails {i}/{total}")

def remove_unused_covers(books):
    """Delete thumbnails of books that are gone, hidden, or no longer have a cover."""
    wanted = {f"{b['id']}.webp" for b in books if COVER_SRC[b["id"]][2]}
    removed = 0
    for sz in CONFIG["cover_sizes"]:
        for path in (OUT_COVERS / str(sz)).glob("*.webp"):
            if path.name not in wanted:
                path.unlink()
                _note_change()
                removed += 1
    if removed:
        log(f"  removed {removed} unused thumbnails")

def build_series(books):
    """Group series-library books by series; everything without a series is a standalone."""
    by_series = defaultdict(list)
    standalones = []
    for b in books:
        (by_series[b["series"]] if b["series"] else standalones).append(b)

    renames = OVERRIDES.get("series_renames", {})
    # Stable order so that, if two series slugify the same, the same one always wins
    names = sorted(by_series, key=lambda n: (n.lower(), n))
    slugs = unique_slugs(names, lambda n: renames.get(n, slugify(n)), "series")

    out = []
    for name, slug in zip(names, slugs):
        sbooks = by_series[name]
        sbooks.sort(key=lambda x: (x["series_index"] if x["series_index"] is not None else 9999,
                                   x["title"].lower()))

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
        # Counter keeps first-seen order on ties, so the result is the same on every run
        series_type = Counter(types).most_common(1)[0][0] if types else None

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

    featured = {f["slug"] if isinstance(f, dict) else f for f in OVERRIDES.get("featured", [])}
    for s in out:
        s["featured"] = s["slug"] in featured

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

    entries = sorted(by_author.values(), key=lambda e: (e["name"].lower(), e["name"]))
    slugs = unique_slugs(entries, lambda e: e["slug"], "author", lambda e: e["name"])

    result = []
    for e, slug in zip(entries, slugs):
        result.append({
            "slug": slug, "name": e["name"],
            "bookCount": len(e["books"]),
            "series": sorted(e["series"]),
            "books": sorted(e["books"]),
        })
    result.sort(key=lambda x: x["name"].lower())
    return result

def build_stats(series_list, standalones, all_books, path):
    stats = {
        "totalBooks": len(all_books),
        "totalSeries": len(series_list),
        "totalStandalones": len(standalones),
        "completeSeries": sum(1 for s in series_list if s["complete"]),
        "seriesWithGaps": sum(1 for s in series_list if s["gaps"]),
    }
    # Keep the old timestamp when nothing published has changed since then
    previous = None
    if path.exists():
        try:
            previous = json.loads(path.read_text(encoding="utf-8")).get("generatedAt")
        except (ValueError, OSError):
            pass
    stats["generatedAt"] = previous if (previous and _changes == 0) else datetime.now().isoformat()
    return stats

LOG_KEYS = ("added", "updated", "removed", "completed")

def plain_text(html):
    """Visible words only, so re-saved but unchanged markup doesn't count as an edit."""
    return " ".join(unescape(re.sub(r"<[^>]+>", " ", html or "")).split())

def find_updated(books, old_books):
    """Books already published whose cover or synopsis is now different."""
    out = []
    for b in books:
        old = old_books.get(b["id"])
        if old is None:
            continue
        what = []
        if b["id"] in CHANGED_COVERS or (b["cover"] and "cover" in old and not old["cover"]):
            what.append("cover")
        text = plain_text(b.get("comment"))
        if text and "hasComment" in old:
            previous = ""
            if old["hasComment"]:
                try:
                    path = OUT_DATA / "synopsis" / f"{b['id']}.json"
                    previous = plain_text(json.loads(path.read_text(encoding="utf-8"))["html"])
                except (ValueError, OSError, KeyError):
                    previous = None  # nothing to compare with
            if previous is not None and text != previous:
                what.append("synopsis")
        if what:
            out.append({"id": b["id"], "title": b["title"], "what": what})
    return out

def write_changelog(books, series_list, hidden_ids, hidden_series):
    """Compare with the last export. Must run before books.json, series.json and the
    synopsis files are rewritten."""
    def load(name, default):
        try:
            return json.loads((OUT_DATA / name).read_text(encoding="utf-8"))
        except (ValueError, OSError):
            return default
    old_books = load("books.json", {})
    done = {s["slug"] for s in load("series.json", []) if s.get("complete")}
    now = {b["id"] for b in books}
    new = {}
    if old_books:  # the very first export is not "everything added"
        new["added"] = [{"id": b["id"], "title": b["title"]} for b in books if b["id"] not in old_books]
        new["updated"] = find_updated(books, old_books)
        new["removed"] = [{"id": i, "title": b["title"]} for i, b in old_books.items() if i not in now]
        new["completed"] = [{"id": s["slug"], "title": s["name"]} for s in series_list
                            if s["complete"] and s["slug"] not in done]
    log_data = load("changelog.json", [])
    if any(new.values()):
        today = datetime.now().date().isoformat()
        if not log_data or log_data[0]["date"] != today:
            log_data.insert(0, {"date": today})
        day = log_data[0]
        for key, items in new.items():
            merged = {x["id"]: x for x in day.get(key, [])}  # one line per book per day
            for x in items:
                if key == "updated" and x["id"] in merged:
                    x = {**x, "what": sorted(set(merged[x["id"]]["what"]) | set(x["what"]))}
                merged[x["id"]] = x
            if merged:
                day[key] = list(merged.values())
        # a book added today is just "added", whatever changed afterwards
        added = {x["id"] for x in day.get("added", [])}
        day["updated"] = [x for x in day.get("updated", []) if x["id"] not in added]
    # never publish anything hidden, including in older entries
    secret = set(hidden_ids) | set(hidden_series)
    for day in log_data:
        for key in LOG_KEYS:
            items = [x for x in day.get(key, []) if x["id"] not in secret]
            if items:
                day[key] = items
            else:
                day.pop(key, None)
    log_data = [d for d in log_data if any(d.get(k) for k in LOG_KEYS)]
    write_json(OUT_DATA / "changelog.json", log_data)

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
        write_json(path, {"html": text})  # skips the write if identical
    for old in folder.glob("*.json"):
        if old.name not in wanted:
            old.unlink()
            _note_change()

def check_libraries(read):
    """Stop before anything is written or deleted if a library looks empty or wrong:
    nothing in it, or most of the books published from it last time are not there."""
    try:
        old = json.loads((OUT_DATA / "books.json").read_text(encoding="utf-8"))
    except (ValueError, OSError):
        return  # first export
    for name, books in read.items():
        before = {i: b["title"] for i, b in old.items() if i.startswith(f"{name}-")}
        if not before:
            continue
        now = {b["id"]: b["title"] for b in books}
        # a different library reuses the same id numbers, so titles must match too
        lost = sum(1 for i, title in before.items() if now.get(i) != title)
        if not books or (lost > 10 and lost > len(before) / 2):
            sys.exit(f"STOPPED, nothing was changed: {lost} of the {len(before)} books published from the "
                     f"'{name}' library are missing from {CONFIG['libraries'][name]}.\n"
                     "Check the path in config.json. If this is intended, run:  python export.py --allow-missing")

def main():
    start = time.time()
    log("Export starting")

    log("Stage 1/5: reading libraries")
    series_raw = process_library("series", Path(CONFIG["libraries"]["series"]))
    standalone_raw = process_library("standalones", Path(CONFIG["libraries"]["standalones"]))

    if "--allow-missing" not in sys.argv:
        check_libraries({"series": series_raw, "standalones": standalone_raw})

    log("Stage 2/5: grouping series")
    # Drop hidden books first, so they don't count towards any series
    hidden_books = HIDDEN_BOOKS
    series_raw = [b for b in series_raw if b["id"] not in hidden_books]
    standalone_raw = [b for b in standalone_raw if b["id"] not in hidden_books]

    series_list, series_lib_standalones = build_series(series_raw)
    all_standalones = series_lib_standalones + standalone_raw

    # A hidden series takes its books with it
    hidden_series = set(OVERRIDES.get("hidden_series", []))
    hidden_ids = {bid for s in series_list if s["slug"] in hidden_series for bid in s["books"]}
    series_list = [s for s in series_list if s["slug"] not in hidden_series]
    all_books = [b for b in series_raw + standalone_raw if b["id"] not in hidden_ids]

    log("Stage 3/5: thumbnails")
    apply_covers(all_books)
    remove_unused_covers(all_books)
    by_id = {b["id"]: b for b in all_books}
    for s in series_list:
        s["firstCover"] = by_id[s["firstBookId"]]["cover"]

    authors = build_authors(all_books, series_list)
    write_changelog(all_books, series_list, hidden_books | hidden_ids, hidden_series)

    log("Stage 4/5: writing JSON files")
    # all_standalones holds the same dicts, so this strips their text too
    write_synopses(all_books)
    books_dict = {b["id"]: b for b in all_books}

    write_json(OUT_DATA / "series.json", series_list)
    write_json(OUT_DATA / "standalones.json", all_standalones)
    write_json(OUT_DATA / "books.json", books_dict)
    write_json(OUT_DATA / "authors.json", authors)

    # Stats last: its timestamp depends on whether anything above changed
    log("Stage 5/5: building stats")
    stats = build_stats(series_list, all_standalones, all_books, OUT_DATA / "stats.json")
    write_json(OUT_DATA / "stats.json", stats, indent=2)

    # overrides.json lists hidden slugs/ids, so it must never be published. These
    # two files were published by older versions: remove them if they are still there.
    for old in ("overrides.json", "featured.json"):
        stale = OUT_DATA / old
        if stale.exists():
            stale.unlink()
            log(f"  removed stale public/data/{old}")

if __name__ == "__main__":
    main()