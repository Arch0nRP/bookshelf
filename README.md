<div align="center">

# 📚 My Bookshelf

**A Static personal library powered by Calibre, Python, and GitHub Pages.**

[![Live Site](https://img.shields.io/badge/Live-GitHub%20Pages-c9a961?style=for-the-badge&logo=githubpages&logoColor=white)](https://Arch0nRP.github.io/bookshelf/)
![Static Site](https://img.shields.io/badge/Architecture-Static%20%2F%20No%20Backend-8b3a1f?style=for-the-badge)
![Python](https://img.shields.io/badge/Python-3.x-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Calibre](https://img.shields.io/badge/Source-Calibre%20metadata.db-8B4513?style=for-the-badge&logo=bookstack&logoColor=white)

</div>

---

## ✨ What is this?

This is my personal bookshelf turned into a showcase — built straight from my local **Calibre** libraries.

There is no database server, no backend, and no monthly hosting bill.  
A small Python script reads Calibre’s `metadata.db`, exports JSON + optimized `.webp` thumbnails into `public/`, and GitHub Actions publishes the result to **GitHub Pages**.

---

## 🚀 Setup

You need **Python 3.8+**, **Git**, and a local **Calibre** library (or two). Nothing else.

```bash
pip install -r requirements.txt     # just Pillow, for the cover thumbnails
```

1. Open `config.json` and point `libraries.series` and `libraries.standalones` at the folders that contain each library's `metadata.db`. Books with a series in the *series* library are grouped into series; everything else is a standalone.
2. Run the local preview:

   ```bash
   python server.py                # http://localhost:8000
   ```

   It exports on start, then watches both `metadata.db` files plus `overrides.json`, `config.json` and `export.py`, and reloads the page when the export finishes. Open it over `http://`, not by double-clicking `index.html` (ES modules need a server).

## 📤 Publishing

One-time: in the GitHub repo go to **Settings → Pages** and set **Source** to **GitHub Actions**.

Then, each time the library changes:

```powershell
pwsh publish.ps1                    # export -> stage public/ -> commit -> push
pwsh publish.ps1 -DryRun            # see what would be committed
pwsh publish.ps1 -All               # also include changes outside public/
```

By default only `public/` is staged; other changed files are listed but left alone. The workflow in `.github/workflows/deploy.yml` deploys the `public/` folder whenever it changes on `main`.

> **Everything in this repository is public**, including `config.json` (your local paths) and `export.py`. Never commit keys or secrets.

## 🏷️ How Calibre data becomes the site

| In Calibre | On the site |
| --- | --- |
| Series + series index | Series pages, book order, "gaps" badge |
| Tags `tier.S` … `tier.E` | **My Tier-list** (a series takes the highest tier on any of its books). Not shown as tags |
| Tag `status.toread` | Feeds **Surprise me**. Not shown as a tag |
| Tags listed in `config.json → type_tags` | The *type* filter (e.g. novel / webnovel) |
| Tags listed in `config.json → accent_tags` | A colour accent for that book or series |
| Comments | The synopsis (loaded on demand, sanitized in the browser) |

The **Changelog** page is filled in by each export: books added or removed, series marked complete, and new covers or synopses.

The export stops without changing anything if a library is empty or most of its published books are missing (usually a wrong path in `config.json`). If you really did remove them, run `python export.py --allow-missing`, then publish as usual.

## 🎛️ `overrides.json`

Optional hand-edited settings that Calibre can't express. This file lives in the repo root and is **never published**.

| Key | Meaning |
| --- | --- |
| `completed_series` | Series slugs to badge as *Complete* |
| `series_totals` | `{ "series-slug": 7 }`: the known total, shown as "3 of 7" |
| `featured` | Series slugs (or `{ "slug": "...", "note": "..." }`) to pin in **Featured** |
| `series_renames` | `{ "Series name in Calibre": "custom-slug" }`: change a series URL |
| `hidden_series` | Series slugs to leave out of the export entirely |
| `hidden_books` | Book ids such as `"series-123"` or `"standalones-45"` to leave out |

Hidden items are removed from every exported file and their thumbnails are deleted, but anything that was **already committed** stays in git history. If two series or authors would get the same URL, the export logs a warning and gives the later one a `-2` suffix.

