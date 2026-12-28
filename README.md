# Local Storage Speed Tester & Comparator

A **100% client-side** static web application (pure HTML, CSS, JavaScript, and SVG — zero backend, zero external requests, ready for GitHub Pages) to measure and compare sequential **write & read** speeds of local folders (SSD, HDD, USB, or SD cards) directly from the browser using the **File System Access API**.

## Key Features

- **Multilingual (English default + 10 languages):** Defaults to **English (`en`)** with an instant language selector in the header persisted in `localStorage` (`storage_speed_bench_lang_v1`), supporting:
  `English (en)`, `Español (es)`, `简体中文 (zh)`, `हिन्दी (hi)`, `العربية (ar, full RTL)`, `Français (fr)`, `Português (pt)`, `Русский (ru)`, `日本語 (ja)`, and `Deutsch (de)`.
- **Full Favicon, SERP & PWA Icon Set:** Includes `favicon.svg`, multi-size `favicon.ico` (16/32/48), `16x16`, `32x32`, `48x48`, `96x96`, `180x180` (`apple-touch-icon.png`), `192x192`, `512x512` PNGs, and `site.webmanifest` with relative `./` paths for seamless GitHub Pages subpath hosting.
- **100% Local & Offline:** No backend, no CDNs, no telemetry or data uploads.
- **Reusable Non-Compressible Buffer (`xorshift32`):** Allocates a single reusable block (`4 MB`, `16 MB`, or `32 MB`) once per block size and releases the previous buffer when changed, avoiding RAM saturation and CPU bottlenecks.
- **Real Timing with Flush:** Samples every `250 ms`, awaits full `WritableStream.close()` flush before stopping the write timer, and calculates instantaneous, average, sustained (discarding the initial 15% burst up to 3000 ms on longer runs), min, and max speeds.
- **Practical Projections:** Displays `GB/min`, `GB/h`, and an interactive *"Estimated time to copy X GB"* calculator.
- **Real-Time `<canvas>` Chart:** Pure Canvas 2D with HiDPI (`devicePixelRatio`) scaling to spot SLC cache exhaustion or thermal throttling.
- **Quick Interface Reference:** Compares results visually against typical USB 2.0, SD UHS-I, HDD, USB 3.0/3.2, SATA III SSD, and NVMe ranges.
- **Local History & Comparison:** Stores structured run records in `localStorage` with validation and automatic re-localization on language switch.
- **Safe Automatic Cleanup:** Removes `bench_tmp.bin` in `finally` after completion, error, or cancellation (and clearly warns with the exact filename if removal fails).

> **Honest scope note:** This tool measures *browser-level* I/O performance, which can be influenced by OS caching, write buffers, SSD SLC cache, and USB port bandwidth. It does not replace low-level benchmarks like CrystalDiskMark, but it is ideal for comparing drives/ports and estimating real-world copy times.

## Browser Requirements

- Requires `window.showDirectoryPicker()` (**desktop Google Chrome, Microsoft Edge, or Brave**) in a secure context (`https://` or `http://localhost`).
- On unsupported browsers (Firefox, Safari, mobile), the benchmark controls are disabled with a clear notice while the **copy time calculator**, **reference table**, and **history** remain usable.

## Local Usage

1. Serve the project directory locally:
   ```bash
   npx serve .
   ```
   or with Python:
   ```bash
   python -m http.server 8080
   ```
2. Open `http://localhost:8080` in Chrome, Edge, or Brave.
3. Click **Choose test folder**, select a **local folder** (not synced with OneDrive/Google Drive/Dropbox) with sufficient free space, and click **Start test**.

## Deploy to GitHub Pages

1. Push all root files (`index.html`, `styles.css`, `i18n.js`, `app.js`, `site.webmanifest`, `favicon.svg`, `favicon.ico`, `favicon-*.png`, `apple-touch-icon.png`, `android-chrome-*.png`, and `README.md`) to the `main` branch of a GitHub repository.
2. Go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, and save.
4. Your site will be live at `https://<username>.github.io/<repo>/` over HTTPS (fully compatible with the File System Access API).

## Search Engine Indexing & SERP Favicon Guidelines (Google / Bing)

- **Production URL:** `https://thenewbiesoy.github.io/disk-speed-bench/`
- **Crawlability files included:** `robots.txt` (`Allow: /` + sitemap reference) and `sitemap.xml` are included in the root without blocking `favicon.ico`, `*.png`, `*.svg`, or `site.webmanifest`.
- **Structured Data & Social Cards:** `index.html` includes JSON-LD schemas for `WebApplication` and `FAQPage` (matching the visible FAQ section), plus canonical URL, Open Graph (`og:*`), and Twitter/X Card (`twitter:*`) metadata.
- **Relative asset paths (`./...`):** Icon, manifest, stylesheet, and script links use `./` relative paths for full compatibility with GitHub Pages subpaths and custom domains.
- **Google Search Console:** After deploying to GitHub Pages, submit `https://thenewbiesoy.github.io/disk-speed-bench/` and `sitemap.xml` in **Google Search Console** and request indexing. Keep in mind that Google may take several days or weeks to refresh the favicon displayed in SERP results.

## Regenerating Icons

All PNG and multi-size ICO assets are pre-generated in the repository root. If you customize the icon design, you can regenerate every raster icon and `favicon.ico` with zero npm dependencies using:

```bash
node scripts/generate-icons.mjs
```

## Project Structure

- `index.html` — Semantic layout, SEO/Open Graph metadata, complete favicon/PWA links, English defaults, and language selector.
- `styles.css` — Dark, minimalist, responsive UI styles with full RTL (`[dir="rtl"]`) support.
- `i18n.js` — Complete 10-language `I18N` dictionary (`en`, `es`, `zh`, `hi`, `ar`, `fr`, `pt`, `ru`, `ja`, `de`).
- `app.js` — File System Access API benchmark engine, reusable buffer, Canvas 2D chart, calculator, reference table, validated `localStorage` history, and live i18n controller.
- `favicon.svg` — 512×512 vector icon (`#0f172a` with `#38bdf8` → `#34d399` gradient).
- `favicon.ico` — Multi-size ICO (16×16, 32×32, 48×48).
- `favicon-16x16.png`, `favicon-32x32.png`, `favicon-48x48.png`, `favicon-96x96.png`, `apple-touch-icon.png` (180×180), `android-chrome-192x192.png`, `android-chrome-512x512.png` — Pre-generated raster icons.
- `site.webmanifest` — Web App Manifest for Android/PWA and search crawlers.
- `scripts/generate-icons.mjs` — Zero-dependency Node.js script to regenerate all PNG and ICO assets.
- `README.md` — Usage, deployment, and search indexing guide.
