const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const AdmZip = require('adm-zip');

let mainWindow;
let cancelGeneration = false;
let cancelTranslation = false;
let isBulkRunning = false;
let bulkPauseRequested = false;
let bulkCancelRequested = false;
const SUPPORTED_EXTENSIONS = ['.pdf', '.epub', '.mobi', '.djvu', '.cbz', '.cbr'];
const DATA_FILE = path.join(app.getPath('userData'), 'library-data.json');
const COVERS_DIR = path.join(app.getPath('userData'), 'covers');
const API_KEY_FILE = path.join(app.getPath('userData'), 'api-key.json');
const SUMMARIES_DIR = path.join(app.getPath('userData'), 'summaries');
const BULK_JOB_FILE = path.join(app.getPath('userData'), 'bulk-job.json');

function ensureCoversDir() {
  if (!fs.existsSync(COVERS_DIR)) {
    fs.mkdirSync(COVERS_DIR, { recursive: true });
  }
}

function loadLibraryData() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    }
  } catch (e) {
    console.error('Error loading library data:', e);
  }
  return { folders: [], books: [], categories: ['Fiction', 'Non-Fiction', 'Science', 'Technology', 'History', 'Philosophy', 'Art', 'Biography'] };
}

function saveLibraryData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

async function extractEpubCover(filePath, bookId) {
  try {
    const zip = new AdmZip(filePath);
    const entries = zip.getEntries();

    // Parse container.xml to find the OPF file
    const containerEntry = entries.find(e => e.entryName.endsWith('container.xml'));
    let opfPath = '';
    if (containerEntry) {
      const containerXml = containerEntry.getData().toString('utf-8');
      const rootfileMatch = containerXml.match(/full-path="([^"]+)"/);
      if (rootfileMatch) {
        opfPath = rootfileMatch[1];
      }
    }

    // Parse OPF to find cover image
    let coverImagePath = '';
    if (opfPath) {
      const opfEntry = entries.find(e => e.entryName === opfPath);
      if (opfEntry) {
        const opfContent = opfEntry.getData().toString('utf-8');
        const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : '';

        // Method 1: Look for meta cover element
        const coverIdMatch = opfContent.match(/<meta[^>]*name="cover"[^>]*content="([^"]+)"/);
        if (coverIdMatch) {
          const coverId = coverIdMatch[1];
          const hrefRegex = new RegExp(`id="${coverId}"[^>]*href="([^"]+)"`, 's');
          const hrefMatch = opfContent.match(hrefRegex);
          if (hrefMatch) {
            coverImagePath = opfDir + hrefMatch[1];
          }
        }

        // Method 2: Look for item with properties="cover-image"
        if (!coverImagePath) {
          const coverPropMatch = opfContent.match(/properties="cover-image"[^>]*href="([^"]+)"/);
          if (coverPropMatch) {
            coverImagePath = opfDir + coverPropMatch[1];
          }
        }

        // Method 3: Look for item with id containing "cover" and image media type
        if (!coverImagePath) {
          const coverItemMatch = opfContent.match(/<item[^>]*id="[^"]*cover[^"]*"[^>]*href="([^"]+)"[^>]*media-type="image\/[^"]+"/i);
          if (coverItemMatch) {
            coverImagePath = opfDir + coverItemMatch[1];
          }
          // Also try reversed attribute order
          if (!coverImagePath) {
            const coverItemMatch2 = opfContent.match(/<item[^>]*href="([^"]+)"[^>]*id="[^"]*cover[^"]*"[^>]*media-type="image\/[^"]+"/i);
            if (coverItemMatch2) {
              coverImagePath = opfDir + coverItemMatch2[1];
            }
          }
        }
      }
    }

    // Method 4: Fallback - find any image with "cover" in its name
    if (!coverImagePath) {
      const coverEntry = entries.find(e =>
        /cover/i.test(e.entryName) && /\.(jpg|jpeg|png|gif|svg)$/i.test(e.entryName)
      );
      if (coverEntry) {
        coverImagePath = coverEntry.entryName;
      }
    }

    // Method 5: Just grab the first image
    if (!coverImagePath) {
      const imageEntry = entries.find(e =>
        /\.(jpg|jpeg|png|gif)$/i.test(e.entryName)
      );
      if (imageEntry) {
        coverImagePath = imageEntry.entryName;
      }
    }

    if (coverImagePath) {
      // Try to find the entry with various path resolutions
      let imageEntry = entries.find(e => e.entryName === coverImagePath);
      if (!imageEntry) {
        // Try without leading path components
        const baseName = coverImagePath.split('/').pop();
        imageEntry = entries.find(e => e.entryName.endsWith(baseName));
      }

      if (imageEntry) {
        const imageBuffer = imageEntry.getData();
        const coverPath = path.join(COVERS_DIR, `${bookId}.jpg`);

        try {
          const sharp = require('sharp');
          await sharp(imageBuffer)
            .resize(300, 420, { fit: 'cover' })
            .jpeg({ quality: 85 })
            .toFile(coverPath);
        } catch (sharpErr) {
          // Fallback: save raw image
          fs.writeFileSync(coverPath, imageBuffer);
        }
        return coverPath;
      }
    }
  } catch (err) {
    console.error('Error extracting epub cover:', err.message);
  }
  return null;
}

async function extractPdfCover(filePath, bookId) {
  // For PDF, we'll try to use pdf-thumbnail if available, otherwise skip
  try {
    const pdfThumbnail = require('pdf-thumbnail');
    const pdfBuffer = fs.readFileSync(filePath);
    const stream = await pdfThumbnail(pdfBuffer, { compress: { type: 'JPEG', quality: 85 } });

    return new Promise((resolve, reject) => {
      const chunks = [];
      stream.on('data', chunk => chunks.push(chunk));
      stream.on('end', async () => {
        try {
          const buffer = Buffer.concat(chunks);
          const coverPath = path.join(COVERS_DIR, `${bookId}.jpg`);
          try {
            const sharp = require('sharp');
            await sharp(buffer)
              .resize(300, 420, { fit: 'cover' })
              .jpeg({ quality: 85 })
              .toFile(coverPath);
          } catch (sharpErr) {
            fs.writeFileSync(coverPath, buffer);
          }
          resolve(coverPath);
        } catch (e) {
          reject(e);
        }
      });
      stream.on('error', reject);
    });
  } catch (err) {
    console.error('PDF cover extraction not available:', err.message);
    return null;
  }
}

function generateBookId(filePath) {
  const crypto = require('crypto');
  return crypto.createHash('md5').update(filePath).digest('hex').substring(0, 12);
}

function parseBookFilename(filePath) {
  const basename = path.basename(filePath, path.extname(filePath));
  // Handle "Author - Title" or "Author Name - Book Title" filename pattern
  const dashMatch = basename.match(/^(.+?)\s+-\s+(.+)$/);
  if (dashMatch) {
    return {
      title: dashMatch[2].replace(/_/g, ' ').replace(/\s+/g, ' ').trim(),
      author: dashMatch[1].replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
    };
  }
  return {
    title: basename.replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim(),
    author: ''
  };
}

function getBookTitle(filePath) {
  return parseBookFilename(filePath).title;
}

function getBookAuthor(filePath) {
  return parseBookFilename(filePath).author;
}

async function scanFolder(folderPath) {
  const books = [];
  ensureCoversDir();

  async function scanDir(dir) {
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        await scanDir(fullPath);
      } else if (item.isFile()) {
        const ext = path.extname(item.name).toLowerCase();
        if (SUPPORTED_EXTENSIONS.includes(ext)) {
          const bookId = generateBookId(fullPath);
          const stat = fs.statSync(fullPath);
          let coverPath = path.join(COVERS_DIR, `${bookId}.jpg`);

          // Only extract cover if we don't have one cached
          if (!fs.existsSync(coverPath)) {
            if (ext === '.epub') {
              const extracted = await extractEpubCover(fullPath, bookId);
              coverPath = extracted || null;
            } else if (ext === '.pdf') {
              const extracted = await extractPdfCover(fullPath, bookId);
              coverPath = extracted || null;
            } else {
              coverPath = null;
            }
          }

          const parsed = parseBookFilename(fullPath);
          books.push({
            id: bookId,
            title: parsed.title,
            author: parsed.author,
            filePath: fullPath,
            format: ext.substring(1).toUpperCase(),
            size: stat.size,
            dateAdded: new Date().toISOString(),
            coverPath: coverPath,
            category: 'Uncategorized'
          });
        }
      }
    }
  }

  await scanDir(folderPath);
  return books;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    frame: false,
    backgroundColor: '#0f0f14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    icon: path.join(__dirname, 'assets', 'BrieflyLogo.ico'),
    show: false
  });

  mainWindow.loadFile('renderer/index.html');

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// IPC Handlers
ipcMain.handle('select-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Library Folder'
  });
  if (result.canceled) return null;
  return result.filePaths[0];
});

ipcMain.handle('scan-folder', async (event, folderPath) => {
  return await scanFolder(folderPath);
});

ipcMain.handle('open-file', async (event, filePath) => {
  try {
    await shell.openPath(filePath);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('load-library', async () => {
  return loadLibraryData();
});

ipcMain.handle('save-library', async (event, data) => {
  saveLibraryData(data);
  return { success: true };
});

ipcMain.handle('get-cover-path', async (event, coverPath) => {
  if (coverPath && fs.existsSync(coverPath)) {
    return coverPath;
  }
  return null;
});

ipcMain.handle('load-cover-data-url', async (event, coverPath) => {
  try {
    // Only allow paths within COVERS_DIR to prevent path traversal
    const safePath = path.resolve(coverPath);
    if (!safePath.startsWith(COVERS_DIR)) return null;
    if (!fs.existsSync(safePath)) return null;
    const data = fs.readFileSync(safePath);
    return 'data:image/jpeg;base64,' + data.toString('base64');
  } catch (e) {
    return null;
  }
});

ipcMain.handle('window-minimize', () => {
  mainWindow.minimize();
});

ipcMain.handle('window-maximize', () => {
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
});

ipcMain.handle('window-close', () => {
  mainWindow.close();
});

ipcMain.handle('show-file-in-folder', async (event, filePath) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle('rename-file', async (event, filePath, newName) => {
  try {
    const dir = path.dirname(filePath);
    const ext = path.extname(filePath);
    // Sanitize: strip path separators and null bytes from the new name
    const safeName = newName.replace(/[\\/:\*\?"<>|\x00]/g, '').trim();
    if (!safeName) return { success: false, error: 'Invalid filename' };
    const newPath = path.join(dir, safeName + ext);
    if (newPath === filePath) return { success: true, newPath };
    if (fs.existsSync(newPath)) return { success: false, error: 'A file with that name already exists' };
    fs.renameSync(filePath, newPath);
    return { success: true, newPath };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ═══════════════════════════════════════════════════════════════════════════════
// LLM Summary Engine
// ═══════════════════════════════════════════════════════════════════════════════

function loadApiKey() {
  try {
    if (fs.existsSync(API_KEY_FILE)) {
      return JSON.parse(fs.readFileSync(API_KEY_FILE, 'utf-8')).key || '';
    }
  } catch (e) {}
  return '';
}

function saveApiKey(key) {
  fs.writeFileSync(API_KEY_FILE, JSON.stringify({ key }), 'utf-8');
}

function ensureSummariesDir() {
  if (!fs.existsSync(SUMMARIES_DIR)) fs.mkdirSync(SUMMARIES_DIR, { recursive: true });
}

function loadSummary(bookId, depth) {
  ensureSummariesDir();
  const file = path.join(SUMMARIES_DIR, `${bookId}-${depth}.json`);
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {}
  return null;
}

function saveSummaryFile(bookId, depth, data) {
  ensureSummariesDir();
  fs.writeFileSync(path.join(SUMMARIES_DIR, `${bookId}-${depth}.json`), JSON.stringify(data), 'utf-8');
}

function loadTranslation(bookId, depth) {
  ensureSummariesDir();
  const file = path.join(SUMMARIES_DIR, `${bookId}-${depth}-tr.json`);
  try {
    if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {}
  return null;
}

function saveTranslationFile(bookId, depth, data) {
  ensureSummariesDir();
  fs.writeFileSync(path.join(SUMMARIES_DIR, `${bookId}-${depth}-tr.json`), JSON.stringify(data), 'utf-8');
}

// ── Text Extraction ─────────────────────────────────────────────────────────

function extractTextFromEpub(filePath) {
  const zip = new AdmZip(filePath);
  const entries = zip.getEntries();

  const containerEntry = entries.find(e => e.entryName.endsWith('container.xml'));
  if (!containerEntry) throw new Error('Invalid EPUB: no container.xml');
  const containerXml = containerEntry.getData().toString('utf-8');
  const rootfileMatch = containerXml.match(/full-path="([^"]+)"/);
  if (!rootfileMatch) throw new Error('Invalid EPUB: no rootfile');

  const opfPath = rootfileMatch[1];
  const opfEntry = entries.find(e => e.entryName === opfPath);
  if (!opfEntry) throw new Error('Invalid EPUB: OPF not found');
  const opfContent = opfEntry.getData().toString('utf-8');
  const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : '';

  // Build manifest map
  const manifestItems = {};
  const mRe = /<item\s[^>]*?id="([^"]+)"[^>]*?href="([^"]+)"[^>]*?\/?>/g;
  let mm;
  while ((mm = mRe.exec(opfContent)) !== null) manifestItems[mm[1]] = opfDir + mm[2];
  // Also handle reversed id/href order
  const mRe2 = /<item\s[^>]*?href="([^"]+)"[^>]*?id="([^"]+)"[^>]*?\/?>/g;
  while ((mm = mRe2.exec(opfContent)) !== null) { if (!manifestItems[mm[2]]) manifestItems[mm[2]] = opfDir + mm[1]; }

  const spineMatches = [...opfContent.matchAll(/<itemref\s+idref="([^"]+)"[^>]*\/?>/g)];

  let fullText = '';
  for (const sp of spineMatches) {
    const href = manifestItems[sp[1]];
    if (!href) continue;
    const entry = entries.find(e => e.entryName === href || decodeURIComponent(e.entryName) === decodeURIComponent(href));
    if (!entry) continue;
    let html = entry.getData().toString('utf-8');
    let text = html
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#\d+;/g, '')
      .replace(/\s+/g, ' ').trim();
    if (text) fullText += text + '\n\n';
  }
  return fullText.trim();
}

async function extractTextFromPdf(filePath) {
  const { PDFParse } = require('pdf-parse');
  const buffer = fs.readFileSync(filePath);
  const parser = new PDFParse({ data: buffer });
  const result = await parser.getText();
  return result.text || '';
}

async function extractBookText(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.epub') return extractTextFromEpub(filePath);
  if (ext === '.pdf') return await extractTextFromPdf(filePath);
  throw new Error('Text extraction not supported for ' + ext.toUpperCase() + ' files. Only EPUB and PDF are supported.');
}

// ── Rate Limiter (30 req/min with buffer) ───────────────────────────────────

class RateLimiter {
  constructor(maxReq, windowMs) {
    this.maxReq = maxReq;
    this.windowMs = windowMs;
    this.timestamps = [];
  }
  async wait() {
    while (true) {
      const now = Date.now();
      this.timestamps = this.timestamps.filter(t => now - t < this.windowMs);
      if (this.timestamps.length < this.maxReq) { this.timestamps.push(now); return; }
      const waitMs = this.windowMs - (now - this.timestamps[0]) + 150;
      await new Promise(r => setTimeout(r, waitMs));
    }
  }
}
const rateLimiter = new RateLimiter(27, 60000);

// ── LLM API Caller ─────────────────────────────────────────────────────────

// logMode: 'response-only' = log only the response (used for chunks)
//           'full'          = log request messages + response (used for compile/final calls)
async function callLLM(apiKey, messages, maxTokens, logMode = 'response-only') {
  await rateLimiter.wait();
  if (cancelGeneration) throw new Error('CANCELLED');

  // Enforce character-based input limit
  const inputChars = messages.reduce((sum, m) => sum + (m.content || '').length, 0);
  console.log('[LLM] callLLM: input chars:', inputChars, '| max output tokens:', maxTokens);
  if (inputChars > MAX_INPUT_CHARS) {
    console.warn('[LLM] WARNING: Input exceeds char limit (' + inputChars + ' > ' + MAX_INPUT_CHARS + '). Truncating.');
    const lastMsg = messages[messages.length - 1];
    const overhead = messages.slice(0, -1).reduce((sum, m) => sum + (m.content || '').length, 0);
    const allowedChars = MAX_INPUT_CHARS - overhead;
    if (allowedChars > 1000) {
      lastMsg.content = lastMsg.content.substring(0, allowedChars);
      console.log('[LLM] Truncated last message to', allowedChars, 'chars');
    }
  }

  if (logMode === 'full') {
    console.log('[LLM] ── REQUEST ─────────────────────────────────────────');
    console.log('[LLM] Model: gpt-oss-120b | max_tokens:', maxTokens);
    messages.forEach((m, i) => {
      console.log('[LLM] Message[' + i + '] role=' + m.role + ' (' + (m.content || '').length + ' chars):');
      console.log(m.content);
    });
    console.log('[LLM] ─────────────────────────────────────────────────────');
  }

  const https = require('https');
  const body = JSON.stringify({ model: 'gpt-oss-120b', max_tokens: maxTokens, messages });

  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'api.siemens.com',
      path: '/llm/v1/chat/completions',
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Authorization': 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      }
    }, (res) => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed.error) {
            console.error('[LLM] API error:', parsed.error.message || JSON.stringify(parsed.error));
            return reject(new Error(parsed.error.message || JSON.stringify(parsed.error)));
          }
          if (parsed.choices && parsed.choices[0] && parsed.choices[0].message) {
            const content = parsed.choices[0].message.content || '';
            console.log('[LLM] ── RESPONSE ────────────────────────────────────────');
            if (parsed.usage) {
              console.log('[LLM] Token usage - prompt:', parsed.usage.prompt_tokens, '| completion:', parsed.usage.completion_tokens, '| total:', parsed.usage.total_tokens);
            }
            console.log('[LLM] Response (' + content.length + ' chars):');
            console.log(content);
            console.log('[LLM] ─────────────────────────────────────────────────────');
            return resolve(content);
          }
          console.error('[LLM] Unexpected API response structure:', data.substring(0, 500));
          reject(new Error('Unexpected API response'));
        } catch (e) {
          console.error('[LLM] Failed to parse response:', data.substring(0, 300));
          reject(new Error('Failed to parse response: ' + data.substring(0, 300)));
        }
      });
    });
    req.on('error', reject);
    req.setTimeout(180000, () => { req.destroy(); reject(new Error('Request timeout (180s)')); });
    req.write(body);
    req.end();
  });
}

// ── Summary Generation ──────────────────────────────────────────────────────

// Character-based limits: model has 64K token context (~256K chars)
// Keep total input under ~220K chars to leave room for output
const MAX_INPUT_CHARS = 220000;

const TABLE_RULE = ' When presenting comparative or structured data, always use proper markdown tables (| Col | Col | with a |---|---| separator row). Never use ASCII art, plain-text spacing, or code blocks to draw tables.';

const DEPTH_CONFIG = {
  shallow: {
    chunkSize: 200000,               // Large chunks → few API calls → brief overview
    chunkMaxOutputTokens: 600,       // Short per-chunk summary
    compileMaxOutputTokens: 2500,    // Compact final summary (~5-10K chars)
    batchSize: 99,
    chunkPrompt: 'Write a brief, high-level summary of this book section in 2-4 short paragraphs. Focus ONLY on the single most important thesis, main argument, or plot development. Omit all minor details, examples, supporting arguments, and secondary characters. Be extremely concise.',
    compilePrompt: 'Compile the following section summaries into a single BRIEF, compact summary of the entire book. The summary MUST be approximately 1500-3000 words — short, concise, and to the point. Use markdown with only ## headers for 3-5 major topics. Keep it tight and readable in a few minutes. Do NOT add any disclaimers about partial coverage.' + TABLE_RULE
  },
  medium: {
    chunkSize: 60000,                // Medium chunks → moderate detail
    chunkMaxOutputTokens: 2000,      // Medium per-chunk summary
    compileMaxOutputTokens: 10000,   // Detailed final summary (~20-40K chars)
    batchSize: 5,
    chunkPrompt: 'Provide a detailed summary of this book section. Include key arguments, important examples, character developments, evidence, and notable nuances. Aim for a thorough but focused summary that captures the substance of the section.',
    compilePrompt: 'Compile ALL provided section summaries into a well-structured, detailed summary of the entire book, approximately 5000-10000 words. Preserve important details, arguments, and key examples. Use markdown with ## and ### headers. Organize thematically or chronologically. Do NOT add any disclaimers about partial coverage.' + TABLE_RULE
  },
  deep: {
    chunkSize: 20000,                // Small chunks → many chunks → maximum granularity
    chunkMaxOutputTokens: 4000,      // Long, detailed per-chunk summary
    compileMaxOutputTokens: 16000,   // Very long, comprehensive final analysis (~40-64K chars)
    batchSize: 3,
    chunkPrompt: 'Provide an extremely thorough and comprehensive summary of this book section. Capture ALL significant arguments, evidence, examples, character developments, themes, subthemes, and nuances. Preserve the author\'s reasoning chain, key quotes or paraphrases, and analytical depth. Do not omit any meaningful content.',
    compilePrompt: 'Compile ALL provided section summaries into an extremely comprehensive, in-depth analysis of the entire book, targeting 15000-30000 words or more. This must be exhaustive — preserve ALL significant details, arguments, examples, evidence, character arcs, themes, and nuances. Use markdown with extensive ## and ### headers to organize the analysis. This should read as the most thorough possible written analysis of the book. Do NOT add any disclaimers about partial coverage.' + TABLE_RULE
  }
};

function splitIntoChunks(text, chunkSize) {
  const chunks = [];
  const paras = text.split(/\n\n+/);
  let buf = '';
  for (const p of paras) {
    if (buf.length + p.length > chunkSize && buf.length > 0) { chunks.push(buf.trim()); buf = ''; }
    buf += p + '\n\n';
  }
  if (buf.trim()) chunks.push(buf.trim());
  // Force-split oversized chunks
  const out = [];
  for (const c of chunks) {
    if (c.length > chunkSize * 1.5) {
      for (let i = 0; i < c.length; i += chunkSize) out.push(c.substring(i, i + chunkSize));
    } else out.push(c);
  }
  console.log('[LLM] Split text into', out.length, 'chunks (avg', Math.round(text.length / out.length), 'chars each)');
  return out;
}

function sendProgress(bookId, depth, percent, message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('summary-progress', { bookId, depth, percent, message });
  }
}

async function generateBookSummary(bookId, filePath, depth, apiKey) {
  const cfg = DEPTH_CONFIG[depth];
  if (!cfg) throw new Error('Invalid depth level');
  cancelGeneration = false;

  console.log('[LLM] ════════════════════════════════════════════════');
  console.log('[LLM] Starting summary generation');
  console.log('[LLM] Book ID:', bookId);
  console.log('[LLM] File:', filePath);
  console.log('[LLM] Depth:', depth);
  console.log('[LLM] ════════════════════════════════════════════════');

  // Check cache
  const cached = loadSummary(bookId, depth);
  if (cached) {
    console.log('[LLM] Found cached summary, returning');
    return cached;
  }

  console.log('[LLM] Step 1: Extracting text from book...');
  sendProgress(bookId, depth, 5, 'Extracting text from book...');
  let text;
  try { text = await extractBookText(filePath); }
  catch (err) {
    console.error('[LLM] Text extraction failed:', err.message);
    throw new Error('Text extraction failed: ' + err.message);
  }
  if (!text || text.length < 200) {
    console.error('[LLM] Insufficient text extracted:', text ? text.length : 0, 'chars');
    throw new Error('Could not extract enough text from this book.');
  }

  console.log('[LLM] Step 2: Text extracted:', text.length, 'chars');
  sendProgress(bookId, depth, 10, 'Extracted ' + Math.round(text.length / 1000) + 'K characters. Chunking...');
  // Use character-based chunk size from depth config
  const chunkSize = cfg.chunkSize;
  const chunks = splitIntoChunks(text, chunkSize);
  const total = chunks.length;
  console.log('[LLM] Step 3: Chunked into', total, 'sections');
  sendProgress(bookId, depth, 12, 'Processing ' + total + ' sections with ' + depth + ' depth...');

  // Phase 1: Chunk summaries
  console.log('[LLM] Step 4: Phase 1 - Summarizing individual chunks...');
  const chunkSummaries = [];
  for (let i = 0; i < total; i++) {
    if (cancelGeneration) throw new Error('CANCELLED');
    const pct = 12 + Math.round((i / total) * 58);
    sendProgress(bookId, depth, pct, 'Summarizing section ' + (i + 1) + ' / ' + total + '...');
    console.log('[LLM] Summarizing chunk', (i + 1), '/', total, '| chunk size:', chunks[i].length, 'chars');

    // Ensure chunk content fits within token limit (safety guard)
    let chunkContent = chunks[i];
    if (chunkContent.length > chunkSize) {
      console.warn('[LLM] Chunk', (i + 1), 'too large (' + chunkContent.length + ' chars), truncating to', chunkSize);
      chunkContent = chunkContent.substring(0, chunkSize);
    }

    const result = await callLLM(apiKey, [
      { role: 'system', content: 'You are a highly skilled literary analyst. Produce clear, thorough summaries in markdown.' },
      { role: 'user', content: cfg.chunkPrompt + '\n\n--- SECTION ' + (i + 1) + ' OF ' + total + ' ---\n\n' + chunkContent }
    ], cfg.chunkMaxOutputTokens, 'response-only');
    if (!result || !result.trim()) {
      throw new Error('Empty response from API for section ' + (i + 1) + '. The model returned no content.');
    }
    chunkSummaries.push(result);
    console.log('[LLM] Chunk', (i + 1), 'summary generated:', result.length, 'chars');
  }

  // Phase 2: Compilation
  console.log('[LLM] Step 5: Phase 2 - Compiling summaries...');
  sendProgress(bookId, depth, 72, 'Compiling summary...');
  let finalSummary;

  if (depth === 'shallow' || chunkSummaries.length <= 3) {
    // Single compile pass
    console.log('[LLM] Single compile pass (' + chunkSummaries.length + ' chunk summaries)');
    let joined = chunkSummaries.map((s, i) => '### Part ' + (i + 1) + '\n' + s).join('\n\n');
    // Ensure joined text fits within token limit
    const compilePromptOverhead = cfg.compilePrompt.length + 300;
    const maxJoinedChars = MAX_INPUT_CHARS - compilePromptOverhead;
    if (joined.length > maxJoinedChars) {
      console.warn('[LLM] Compile input too large (' + joined.length + ' chars), truncating to', maxJoinedChars);
      joined = joined.substring(0, maxJoinedChars);
    }
    if (cancelGeneration) throw new Error('CANCELLED');
    finalSummary = await callLLM(apiKey, [
      { role: 'system', content: 'You are a skilled literary analyst creating polished book summaries in markdown. ' + cfg.compilePrompt },
      { role: 'user', content: 'Here are ALL section-by-section summaries for the complete book (every section from beginning to end is included below). Compile them into a single cohesive summary of the entire book:\n\n' + joined }
    ], cfg.compileMaxOutputTokens, 'full');
  } else {
    // Multi-pass compilation - batch summaries to stay within token limits
    const maxBatchChars = MAX_INPUT_CHARS - cfg.compilePrompt.length - 600;
    const batches = [];
    let currentBatch = [];
    let currentBatchSize = 0;
    for (let i = 0; i < chunkSummaries.length; i++) {
      const entryText = '### Part ' + (i + 1) + '\n' + chunkSummaries[i];
      if (currentBatchSize + entryText.length > maxBatchChars && currentBatch.length > 0) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBatchSize = 0;
      }
      currentBatch.push({ index: i, text: entryText });
      currentBatchSize += entryText.length;
    }
    if (currentBatch.length > 0) batches.push(currentBatch);

    console.log('[LLM] Multi-pass compilation:', batches.length, 'batches from', chunkSummaries.length, 'chunk summaries');

    const sectionResults = [];
    const batchCount = batches.length;
    for (let b = 0; b < batchCount; b++) {
      if (cancelGeneration) throw new Error('CANCELLED');
      const batchText = batches[b].map(e => e.text).join('\n\n');
      const pct = 72 + Math.round(((b + 1) / batchCount) * 18);
      sendProgress(bookId, depth, pct, 'Compiling batch ' + (b + 1) + ' / ' + batchCount + '...');
      console.log('[LLM] Compiling batch', (b + 1), '/', batchCount, '| input size:', batchText.length, 'chars');
      const compiled = await callLLM(apiKey, [
        { role: 'system', content: 'You are a skilled literary analyst creating detailed book analyses in markdown. Create a detailed, structured summary from the provided section summaries (group ' + (b + 1) + ' of ' + batchCount + ' of the complete book). Preserve important details. Use markdown headers. Do not describe or claim what portion of the book this covers.' },
        { role: 'user', content: 'Here are the section summaries for group ' + (b + 1) + ' of ' + batchCount + ' (these are consecutive sections of the complete book):\n\n' + batchText }
      ], cfg.compileMaxOutputTokens, 'full');
      sectionResults.push(compiled);
      console.log('[LLM] Batch', (b + 1), 'compiled:', compiled.length, 'chars');
    }

    if (sectionResults.length === 1) {
      finalSummary = sectionResults[0];
    } else if (depth === 'deep') {
      // For deep: keep all sections, add executive overview
      console.log('[LLM] Deep mode: generating executive overview...');
      sendProgress(bookId, depth, 94, 'Writing executive overview...');
      if (cancelGeneration) throw new Error('CANCELLED');
      const overviewInput = sectionResults[0].substring(0, Math.min(8000, MAX_INPUT_CHARS - 1000));
      const overview = await callLLM(apiKey, [
        { role: 'system', content: 'You are a skilled literary analyst.' },
        { role: 'user', content: 'Write an executive overview (800-1200 words) for this comprehensive book analysis, summarizing the overarching themes, structure, and significance. Use markdown.\n\nHere is the beginning of the detailed analysis:\n\n' + overviewInput }
      ], 2500, 'full');
      finalSummary = '## Executive Overview\n\n' + overview + '\n\n---\n\n' + sectionResults.map((s, i) => '## Part ' + (i + 1) + '\n\n' + s).join('\n\n---\n\n');
    } else {
      // Medium: final compile - ensure it fits within token limits
      console.log('[LLM] Medium mode: final compilation pass...');
      sendProgress(bookId, depth, 94, 'Final compilation...');
      if (cancelGeneration) throw new Error('CANCELLED');
      let allSections = sectionResults.map((s, i) => '## Group ' + (i + 1) + '\n\n' + s).join('\n\n');
      const maxFinalChars = MAX_INPUT_CHARS - cfg.compilePrompt.length - 300;
      if (allSections.length > maxFinalChars) {
        console.warn('[LLM] Final compile input too large (' + allSections.length + ' chars), truncating to', maxFinalChars);
        allSections = allSections.substring(0, maxFinalChars);
      }
      finalSummary = await callLLM(apiKey, [
        { role: 'system', content: 'You are a skilled literary analyst creating polished book summaries in markdown. ' + cfg.compilePrompt },
        { role: 'user', content: 'Here are ALL compiled section groups covering the complete book from start to finish. Synthesize them into a single cohesive summary of the entire book — do NOT add any disclaimers about partial coverage:\n\n' + allSections }
      ], cfg.compileMaxOutputTokens, 'full');
    }
  }

  console.log('[LLM] Step 6: Summary generation complete! Final summary:', finalSummary.length, 'chars');
  sendProgress(bookId, depth, 100, 'Done!');
  const result = { bookId, depth, summary: finalSummary, generatedAt: new Date().toISOString(), textLength: text.length, chunks: total };
  saveSummaryFile(bookId, depth, result);
  console.log('[LLM] Summary saved to disk');
  return result;
}

// ── Summary IPC Handlers ────────────────────────────────────────────────────

ipcMain.handle('load-api-key', () => loadApiKey());
ipcMain.handle('save-api-key', (event, key) => { saveApiKey(key); return { success: true }; });

ipcMain.handle('generate-summary', async (event, bookId, filePath, depth) => {
  console.log('[LLM] IPC: generate-summary received | bookId:', bookId, '| depth:', depth);
  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error('[LLM] No API key configured');
    return { error: 'API key not configured. Open Settings to add your API key.' };
  }
  try {
    return await generateBookSummary(bookId, filePath, depth, apiKey);
  } catch (err) {
    if (err.message === 'CANCELLED') {
      console.log('[LLM] Generation cancelled');
      return { error: 'CANCELLED' };
    }
    console.error('[LLM] Generation error:', err.message);
    return { error: err.message };
  }
});

ipcMain.handle('cancel-summary', () => { cancelGeneration = true; return { success: true }; });

ipcMain.handle('load-summary', (event, bookId, depth) => loadSummary(bookId, depth));

ipcMain.handle('delete-summary', (event, bookId, depth) => {
  ensureSummariesDir();
  const f = path.join(SUMMARIES_DIR, bookId + '-' + depth + '.json');
  if (fs.existsSync(f)) fs.unlinkSync(f);
  return { success: true };
});

// ── Translation IPC Handlers ────────────────────────────────────────────────

ipcMain.handle('translate-summary', async (event, summaryText) => {
  const apiKey = loadApiKey();
  if (!apiKey) return { error: 'API key not configured. Open Settings to add your API key.' };
  cancelTranslation = false;

  try {
    // Split on ## headers so each chunk is a coherent section
    const TRANSLATE_CHUNK_SIZE = 28000; // ~7000 tokens input, leaves room for output
    const sections = summaryText.split(/(?=\n## )/);
    const chunks = [];
    let current = '';
    for (const sec of sections) {
      if (current.length + sec.length > TRANSLATE_CHUNK_SIZE && current.length > 0) {
        chunks.push(current);
        current = sec;
      } else {
        current += sec;
      }
    }
    if (current.trim()) chunks.push(current);

    const total = chunks.length;
    console.log('[Translate] Translating', total, 'chunk(s) to Turkish');

    const translated = [];
    for (let i = 0; i < total; i++) {
      if (cancelTranslation) throw new Error('CANCELLED');
      const pct = Math.round(((i + 1) / total) * 95);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('translate-progress', { percent: pct, message: 'Translating section ' + (i + 1) + ' / ' + total + '...' });
      }
      console.log('[Translate] Chunk', (i + 1), '/', total, '| size:', chunks[i].length, 'chars');
      const result = await callLLM(apiKey, [
        { role: 'system', content: 'You are a professional translator. Translate the provided markdown text to Turkish. Preserve ALL markdown formatting exactly (headers, tables with | syntax, bullet points, bold, italic, horizontal rules). Translate only the text content — never change or omit any content, and never add explanations. Produce an exact word-for-word translation of every sentence and heading.' },
        { role: 'user', content: 'Translate the following markdown text to Turkish:\n\n' + chunks[i] }
      ], 8000);
      if (!result || !result.trim()) throw new Error('Empty translation response for section ' + (i + 1));
      translated.push(result);
      console.log('[Translate] Chunk', (i + 1), 'done:', result.length, 'chars');
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('translate-progress', { percent: 100, message: 'Translation complete!' });
    }
    return { translated: translated.join('\n\n') };
  } catch (err) {
    if (err.message === 'CANCELLED') { console.log('[Translate] Cancelled'); return { error: 'CANCELLED' }; }
    console.error('[Translate] Error:', err.message);
    return { error: err.message };
  }
});

ipcMain.handle('cancel-translation', () => { cancelTranslation = true; return { success: true }; });

ipcMain.handle('load-translation', (event, bookId, depth) => loadTranslation(bookId, depth));

// ═══════════════════════════════════════════════════════════════════════════════
// Bulk Generation Engine
// ═══════════════════════════════════════════════════════════════════════════════

async function performTranslationBulk(summaryText, apiKey) {
  const TRANSLATE_CHUNK_SIZE = 28000;
  const sections = summaryText.split(/(?=\n## )/);
  const chunks = [];
  let current = '';
  for (const sec of sections) {
    if (current.length + sec.length > TRANSLATE_CHUNK_SIZE && current.length > 0) {
      chunks.push(current); current = sec;
    } else {
      current += sec;
    }
  }
  if (current.trim()) chunks.push(current);

  const total = chunks.length;
  const translated = [];
  for (let i = 0; i < total; i++) {
    if (bulkCancelRequested) throw new Error('CANCELLED');
    console.log('[Bulk/Translate] Chunk', (i + 1), '/', total);
    const result = await callLLM(apiKey, [
      { role: 'system', content: 'You are a professional translator. Translate the provided markdown text to Turkish. Preserve ALL markdown formatting exactly (headers, tables with | syntax, bullet points, bold, italic, horizontal rules). Translate only the text content — never change or omit any content, and never add explanations. Produce an exact word-for-word translation of every sentence and heading.' },
      { role: 'user', content: 'Translate the following markdown text to Turkish:\n\n' + chunks[i] }
    ], 8000);
    if (!result || !result.trim()) throw new Error('Empty translation response for section ' + (i + 1));
    translated.push(result);
  }
  return translated.join('\n\n');
}

function loadBulkJob() {
  try {
    if (fs.existsSync(BULK_JOB_FILE)) return JSON.parse(fs.readFileSync(BULK_JOB_FILE, 'utf-8'));
  } catch (e) {}
  return null;
}

function saveBulkJob(job) {
  fs.writeFileSync(BULK_JOB_FILE, JSON.stringify(job), 'utf-8');
}

function createOrUpdateBulkJob(books) {
  const DEPTHS = ['shallow', 'medium', 'deep'];
  const existing = loadBulkJob();
  const existingMap = new Map();
  if (existing) {
    for (const it of existing.items) existingMap.set(`${it.bookId}-${it.depth}`, it);
  }

  const items = [];
  for (const book of books) {
    for (const depth of DEPTHS) {
      const key = `${book.id}-${depth}`;
      if (existingMap.has(key)) {
        const ex = existingMap.get(key);
        // Keep existing status; refresh path/title
        items.push({ ...ex, filePath: book.filePath, title: book.title, author: book.author || '' });
      } else {
        // New book — check disk to avoid re-generating cached results
        const summaryExists = !!loadSummary(book.id, depth);
        const translationExists = !!loadTranslation(book.id, depth);
        items.push({
          bookId: book.id,
          filePath: book.filePath,
          title: book.title,
          author: book.author || '',
          depth,
          summaryStatus: summaryExists ? 'done' : 'pending',
          translationStatus: translationExists ? 'done' : 'pending',
          summaryError: null,
          translationError: null
        });
      }
    }
  }

  const job = {
    version: 1,
    createdAt: (existing && existing.createdAt) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    completedAt: null,
    items
  };
  saveBulkJob(job);
  return job;
}

function countBulkDoneOps(items) {
  return items.reduce((sum, it) => {
    return sum +
      (['done', 'skipped'].includes(it.summaryStatus) ? 1 : 0) +
      (['done', 'skipped'].includes(it.translationStatus) ? 1 : 0);
  }, 0);
}

function cleanBulkItem(item) {
  return {
    bookId: item.bookId,
    title: item.title,
    author: item.author,
    depth: item.depth,
    summaryStatus: item.summaryStatus,
    translationStatus: item.translationStatus,
    summaryError: item.summaryError,
    translationError: item.translationError
  };
}

function sendBulkProgress(data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('bulk-progress', data);
  }
}

async function processBulkQueue() {
  if (isBulkRunning) return;
  isBulkRunning = true;
  bulkCancelRequested = false;
  bulkPauseRequested = false;

  const apiKey = loadApiKey();
  if (!apiKey) {
    isBulkRunning = false;
    sendBulkProgress({ type: 'error', message: 'API key not configured. Open Settings to add your API key.' });
    return;
  }

  const job = loadBulkJob();
  if (!job) {
    isBulkRunning = false;
    sendBulkProgress({ type: 'error', message: 'No bulk job found.' });
    return;
  }

  const items = job.items;
  const totalOps = items.length * 2;
  sendBulkProgress({ type: 'started', totalOps, items: items.map(cleanBulkItem) });
  console.log('[Bulk] Starting processing:', items.length, 'items (' + totalOps + ' total operations)');

  for (let i = 0; i < items.length; i++) {
    // Check pause/cancel before starting a new item
    if (bulkCancelRequested || bulkPauseRequested) break;

    const item = items[i];

    // ── SUMMARY PHASE ────────────────────────────────────────────────────────
    if (item.summaryStatus !== 'done' && item.summaryStatus !== 'skipped') {
      // Double-check disk cache — may have been generated individually
      const cached = loadSummary(item.bookId, item.depth);
      if (cached && cached.summary) {
        item.summaryStatus = 'done';
        item.summaryError = null;
        console.log('[Bulk] Summary already cached:', item.title, item.depth);
      } else {
        sendBulkProgress({
          type: 'item-start', itemIndex: i, totalOps,
          bookTitle: item.title, depth: item.depth, phase: 'summary',
          message: 'Generating ' + item.depth + ' summary for "' + item.title + '"...'
        });
        console.log('[Bulk] Generating summary:', item.title, '|', item.depth);

        cancelGeneration = false;
        try {
          await generateBookSummary(item.bookId, item.filePath, item.depth, apiKey);
          item.summaryStatus = 'done';
          item.summaryError = null;
          console.log('[Bulk] Summary done:', item.title, '|', item.depth);
        } catch (err) {
          if (bulkCancelRequested) {
            // Do not mark failed; keep pending for resume
          } else if (bulkPauseRequested || err.message === 'CANCELLED') {
            bulkPauseRequested = true;
          } else {
            item.summaryStatus = 'failed';
            item.summaryError = err.message;
            console.error('[Bulk] Summary failed:', item.title, '|', item.depth, '|', err.message);
          }
        }

        job.updatedAt = new Date().toISOString();
        saveBulkJob(job);

        const doneAfterSummary = countBulkDoneOps(items);
        sendBulkProgress({
          type: 'item-update', itemIndex: i, totalOps, doneCount: doneAfterSummary,
          item: cleanBulkItem(item)
        });

        if (bulkCancelRequested || bulkPauseRequested) break;
      }
    }

    // ── TRANSLATION PHASE ────────────────────────────────────────────────────
    if (item.summaryStatus === 'done' && item.translationStatus !== 'done' && item.translationStatus !== 'skipped') {
      // Double-check disk cache
      const cachedTr = loadTranslation(item.bookId, item.depth);
      if (cachedTr) {
        item.translationStatus = 'done';
        item.translationError = null;
        console.log('[Bulk] Translation already cached:', item.title, item.depth);
      } else {
        const summaryData = loadSummary(item.bookId, item.depth);
        if (!summaryData || !summaryData.summary) {
          item.translationStatus = 'skipped';
        } else {
          sendBulkProgress({
            type: 'item-start', itemIndex: i, totalOps,
            bookTitle: item.title, depth: item.depth, phase: 'translation',
            message: 'Translating ' + item.depth + ' summary for "' + item.title + '"...'
          });
          console.log('[Bulk] Translating:', item.title, '|', item.depth);

          try {
            const translated = await performTranslationBulk(summaryData.summary, apiKey);
            saveTranslationFile(item.bookId, item.depth, {
              bookId: item.bookId,
              depth: item.depth,
              translated,
              generatedAt: new Date().toISOString()
            });
            item.translationStatus = 'done';
            item.translationError = null;
            console.log('[Bulk] Translation done:', item.title, '|', item.depth);
          } catch (err) {
            if (bulkCancelRequested) {
              // Keep pending for resume
            } else {
              item.translationStatus = 'failed';
              item.translationError = err.message;
              console.error('[Bulk] Translation failed:', item.title, '|', item.depth, '|', err.message);
            }
          }

          job.updatedAt = new Date().toISOString();
          saveBulkJob(job);

          if (bulkCancelRequested) break;
        }
      }
    }

    const doneCount = countBulkDoneOps(items);
    sendBulkProgress({
      type: 'item-update', itemIndex: i, totalOps, doneCount,
      item: cleanBulkItem(item)
    });
  }

  isBulkRunning = false;
  cancelGeneration = false;

  const finalDone = countBulkDoneOps(items);
  job.updatedAt = new Date().toISOString();

  if (bulkCancelRequested) {
    saveBulkJob(job);
    console.log('[Bulk] Cancelled. Done:', finalDone, '/', job.items.length * 2);
    sendBulkProgress({ type: 'cancelled', doneCount: finalDone, totalOps: job.items.length * 2, items: items.map(cleanBulkItem) });
  } else if (bulkPauseRequested) {
    saveBulkJob(job);
    console.log('[Bulk] Paused. Done:', finalDone, '/', job.items.length * 2);
    sendBulkProgress({ type: 'paused', doneCount: finalDone, totalOps: job.items.length * 2, items: items.map(cleanBulkItem) });
  } else {
    const allFinished = items.every(it =>
      ['done', 'failed', 'skipped'].includes(it.summaryStatus) &&
      ['done', 'failed', 'skipped'].includes(it.translationStatus)
    );
    if (allFinished) job.completedAt = new Date().toISOString();
    saveBulkJob(job);
    console.log('[Bulk] Completed. Done:', finalDone, '/', job.items.length * 2);
    sendBulkProgress({ type: allFinished ? 'completed' : 'paused', doneCount: finalDone, totalOps: job.items.length * 2, items: items.map(cleanBulkItem) });
  }
}

// ── Bulk IPC Handlers ────────────────────────────────────────────────────────

ipcMain.handle('start-bulk-generation', async () => {
  if (isBulkRunning) return { error: 'Already running', running: true };
  const apiKey = loadApiKey();
  if (!apiKey) return { error: 'API key not configured. Open Settings to add your API key.', running: false };
  const libraryData = loadLibraryData();
  const books = libraryData.books || [];
  if (books.length === 0) return { error: 'No books in library.', running: false };
  const job = createOrUpdateBulkJob(books);
  processBulkQueue().catch(err => console.error('[Bulk] Fatal error:', err));
  return { success: true, total: job.items.length, running: true };
});

ipcMain.handle('pause-bulk-generation', () => {
  bulkPauseRequested = true;
  return { success: true };
});

ipcMain.handle('cancel-bulk-generation', () => {
  bulkCancelRequested = true;
  cancelGeneration = true; // interrupt any in-progress LLM call
  return { success: true };
});

ipcMain.handle('get-bulk-status', () => {
  const job = loadBulkJob();
  return { job, running: isBulkRunning };
});

ipcMain.handle('clear-bulk-job', () => {
  if (isBulkRunning) return { error: 'Cannot clear while running.' };
  if (fs.existsSync(BULK_JOB_FILE)) fs.unlinkSync(BULK_JOB_FILE);
  return { success: true };
});
