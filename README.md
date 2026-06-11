# Briefly

A beautiful desktop library application for managing your book collection, built with Electron.

![Briefly Home](briefly_home.png)

![Electron](https://img.shields.io/badge/Electron-41.x-47848F?logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/License-ISC-blue)

## Features

- **Book Library Management** — Import and organize PDF, EPUB, MOBI, DJVU, CBZ, and CBR files into a personal library
- **Cover Art Extraction** — Automatically extracts and displays cover images from EPUB and PDF files
- **AI-Powered Summaries** — Generate intelligent summaries using an LLM, with multiple depth levels (brief overview to deep analysis)
- **Summary Translation** — Translate generated summaries into another language
- **Categories & Favorites** — Organize books into categories (Fiction, Non-Fiction, Science, Technology, History, Philosophy, Art, Biography) and mark favorites
- **Search & Sort** — Search books by title or author, sort by title or other criteria
- **Grid & List Views** — Switch between grid and list display modes
- **Recently Added** — Quickly browse your latest additions

## Prerequisites

- [Node.js](https://nodejs.org/) v18 or later
- An API key for the LLM endpoint (Siemens LLM API)

## Installation

```bash
git clone https://github.com/your-username/Briefly.git
cd Briefly
npm install
```

## Running the App

```bash
npm start
```

## Configuration

On first launch, open the settings panel and enter your API key. The key is stored locally in the app's user data directory and is used exclusively for generating and translating book summaries.

## Supported File Formats

| Format | Cover Extraction | Summary Generation |
|--------|:----------------:|:------------------:|
| PDF    | ✓                | ✓                  |
| EPUB   | ✓                | ✓                  |
| MOBI   | —                | ✓                  |
| DJVU   | —                | ✓                  |
| CBZ    | —                | —                  |
| CBR    | —                | —                  |

## Tech Stack

| Package | Purpose |
|---------|---------|
| [Electron](https://www.electronjs.org/) | Desktop app framework |
| [adm-zip](https://github.com/cthackers/adm-zip) | EPUB (ZIP) parsing |
| [epub2](https://github.com/julien-c/epub) | EPUB content extraction |
| [pdf-parse](https://github.com/modesty/pdf-parse) | PDF text extraction |
| [pdf-thumbnail](https://github.com/peterchappy/pdf-thumbnail) | PDF cover generation |
| [sharp](https://sharp.pixelplumbing.com/) | Image processing and resizing |

## Data Storage

All library data is stored locally in the Electron user data directory:

| Path | Contents |
|------|----------|
| `library-data.json` | Book metadata, folders, and categories |
| `covers/` | Extracted cover images |
| `summaries/` | Generated and translated summaries |
| `api-key.json` | Saved API key |

## License

ISC
