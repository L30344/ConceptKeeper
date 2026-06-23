# Concept Keeper

Concept Keeper is a local-first exam practice PWA. It imports exam packs and stores decks in the browser on the device.

This repository should contain only the app shell. Do not publish exam files, solution PDFs, course slides, textbook PDFs, or private study material.

## What It Reads

- ZIP files
- PDFs inside ZIP files
- DOCX files
- TXT, Markdown, and CSV text files
- Answer keys written like `Simulazione 1`, `1. C`, `2. A`

The app is tuned for the mock exam style used by `Dieci_simulazioni_linguistica_generale_pack.zip`.

## Try It On This Mac

From this folder, run a local web server:

```bash
python3 -m http.server 8080
```

Then open:

```text
http://localhost:8080
```

## Use It On iPhone

For iPhone Home Screen installation and offline caching, Safari expects the app to be served as a website. The clean path is:

1. Put this folder on a private HTTPS host, or serve it from a trusted local setup.
2. Open the URL in Safari on iPhone.
3. Tap Share, then Add to Home Screen.

No App Store upload is needed.

Your imported decks stay in the browser's local IndexedDB storage on that device.

## Free Hosting

See `HOSTING.md` for GitHub Pages steps.
