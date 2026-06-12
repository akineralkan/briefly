// Briefly - Library Application
(function () {
  'use strict';

  let libraryData = { folders: [], books: [], categories: [] };
  let currentView = 'all';
  let currentCategory = null;
  let searchQuery = '';
  let viewMode = 'grid';
  let sortMode = 'title-asc';
  let contextBook = null;
  let editingBook = null;
  let summaryBook = null;
  let summaryDepth = 'medium';
  let isGenerating = false;
  let isTranslating = false;
  let originalSummary = null;
  let translatedSummary = null;
  let showingTranslation = false;
  // Bulk generation state
  let bulkRunning = false;
  let bulkItems = [];   // current in-memory view of items

  const CATEGORY_COLORS = [
    '#7c6aef', '#4ecb71', '#e55555', '#f0a030', '#3b9dff',
    '#ff6b8a', '#00c9a7', '#c77dff', '#ffd166', '#06d6a0',
    '#ef476f', '#118ab2', '#8338ec', '#ff9f1c', '#2ec4b6'
  ];



  const booksGrid = document.getElementById('books-grid');
  const booksContainer = document.getElementById('books-container');
  const emptyState = document.getElementById('empty-state');
  const loadingState = document.getElementById('loading-state');
  const searchInput = document.getElementById('search-input');
  const viewTitle = document.getElementById('view-title');
  const bookCount = document.getElementById('book-count');
  const badgeAll = document.getElementById('badge-all');
  const categoriesList = document.getElementById('categories-list');
  const foldersList = document.getElementById('folders-list');
  const contextMenu = document.getElementById('context-menu');
  const categoryModal = document.getElementById('category-modal');
  const categoryInput = document.getElementById('category-input');
  const sortSelect = document.getElementById('sort-select');
  const summaryView = document.getElementById('summary-view');
  const toolbar = document.querySelector('.toolbar');

  async function init() {
    libraryData = await window.electronAPI.loadLibrary();
    if (!libraryData.categories || libraryData.categories.length === 0) {
      libraryData.categories = ['Fiction', 'Non-Fiction', 'Science', 'Technology', 'History', 'Philosophy', 'Art', 'Biography'];
    }
    if (!libraryData.books) libraryData.books = [];
    if (!libraryData.folders) libraryData.folders = [];
    libraryData.books.forEach(b => { if (b.author === undefined) b.author = ''; });
    renderSidebar();
    renderBooks();
    setupEventListeners();
    setupSummaryListeners();
    setupApiKeyListeners();
    setupBulkListeners();
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Event Listeners
  // ════════════════════════════════════════════════════════════════════════════

  function setupEventListeners() {
    document.getElementById('btn-minimize').addEventListener('click', () => window.electronAPI.windowMinimize());
    document.getElementById('btn-maximize').addEventListener('click', () => window.electronAPI.windowMaximize());
    document.getElementById('btn-close').addEventListener('click', () => window.electronAPI.windowClose());
    document.getElementById('nav-all').addEventListener('click', () => setView('all'));
    document.getElementById('nav-recent').addEventListener('click', () => setView('recent'));
    document.getElementById('nav-favorites').addEventListener('click', () => setView('favorites'));
    document.getElementById('btn-add-folder').addEventListener('click', addFolder);
    document.getElementById('btn-empty-add-folder').addEventListener('click', addFolder);
    searchInput.addEventListener('input', (e) => { searchQuery = e.target.value.toLowerCase().trim(); renderBooks(); });
    document.getElementById('btn-grid-view').addEventListener('click', () => setViewMode('grid'));
    document.getElementById('btn-list-view').addEventListener('click', () => setViewMode('list'));
    sortSelect.addEventListener('change', (e) => { sortMode = e.target.value; renderBooks(); });
    document.getElementById('btn-add-category').addEventListener('click', () => { categoryModal.style.display = 'flex'; categoryInput.value = ''; categoryInput.focus(); });
    document.getElementById('btn-cancel-category').addEventListener('click', () => { categoryModal.style.display = 'none'; });
    document.getElementById('btn-save-category').addEventListener('click', addCategory);
    categoryInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') addCategory(); if (e.key === 'Escape') categoryModal.style.display = 'none'; });
    categoryModal.addEventListener('click', (e) => { if (e.target === categoryModal) categoryModal.style.display = 'none'; });
    document.getElementById('btn-refresh').addEventListener('click', refreshLibrary);
    document.getElementById('btn-bulk-generate').addEventListener('click', openBulkView);

    // Edit modal
    document.getElementById('btn-cancel-edit').addEventListener('click', closeEditModal);
    document.getElementById('btn-save-edit').addEventListener('click', saveEditModal);
    document.getElementById('edit-title-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('edit-author-input').focus(); });
    document.getElementById('edit-author-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveEditModal(); });

    // Rename modal
    document.getElementById('btn-cancel-rename').addEventListener('click', closeRenameModal);
    document.getElementById('btn-save-rename').addEventListener('click', saveRenameModal);
    document.getElementById('rename-modal').addEventListener('click', (e) => { if (e.target === document.getElementById('rename-modal')) closeRenameModal(); });
    document.getElementById('rename-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveRenameModal(); if (e.key === 'Escape') closeRenameModal(); });

    // Context menu
    document.addEventListener('click', (e) => { if (!contextMenu.contains(e.target)) contextMenu.style.display = 'none'; });
    document.getElementById('ctx-open').addEventListener('click', () => { if (contextBook) openBook(contextBook); contextMenu.style.display = 'none'; });
    document.getElementById('ctx-show-folder').addEventListener('click', () => { if (contextBook) window.electronAPI.showFileInFolder(contextBook.filePath); contextMenu.style.display = 'none'; });
    document.getElementById('ctx-rename-file').addEventListener('click', () => { if (contextBook) openRenameModal(contextBook); contextMenu.style.display = 'none'; });
    document.getElementById('ctx-summarize').addEventListener('click', () => { if (contextBook) openSummaryView(contextBook); contextMenu.style.display = 'none'; });
    document.getElementById('ctx-favorite').addEventListener('click', () => { if (contextBook) toggleFavorite(contextBook.id); contextMenu.style.display = 'none'; });
    document.getElementById('ctx-remove').addEventListener('click', () => { if (contextBook) removeBook(contextBook.id); contextMenu.style.display = 'none'; });
    document.getElementById('ctx-category').addEventListener('click', (e) => { e.stopPropagation(); const l = document.getElementById('ctx-category-list'); l.style.display = l.style.display === 'none' ? 'block' : 'none'; });

    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
      if (e.key === 'Escape') { contextMenu.style.display = 'none'; closeRenameModal(); categoryModal.style.display = 'none'; closeSidebarSettings(); }
    });
  }

  // ════════════════════════════════════════════════════════════════════════════
  // API Key — inline sidebar panel
  // ════════════════════════════════════════════════════════════════════════════

  function setupApiKeyListeners() {
    document.getElementById('nav-settings').addEventListener('click', toggleSidebarSettings);
    document.getElementById('btn-save-apikey').addEventListener('click', saveApiKey);
    document.getElementById('apikey-eye').addEventListener('click', () => {
      const input = document.getElementById('apikey-input');
      const isPassword = input.type === 'password';
      input.type = isPassword ? 'text' : 'password';
      document.getElementById('apikey-eye-icon').style.opacity = isPassword ? '0.4' : '1';
    });
    document.getElementById('apikey-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') saveApiKey(); });
  }

  function toggleSidebarSettings() {
    const panel = document.getElementById('sidebar-apikey-panel');
    const chevron = document.getElementById('settings-chevron');
    const isOpen = panel.classList.contains('open');
    if (isOpen) {
      closeSidebarSettings();
    } else {
      panel.classList.add('open');
      chevron.style.transform = 'rotate(180deg)';
      document.getElementById('nav-settings').classList.add('active');
      // Populate current key
      window.electronAPI.loadApiKey().then(key => {
        const input = document.getElementById('apikey-input');
        input.value = key || '';
        input.type = 'password';
        document.getElementById('apikey-eye-icon').style.opacity = '1';
        document.getElementById('apikey-status').textContent = '';
        input.focus();
      });
    }
  }

  function closeSidebarSettings() {
    const panel = document.getElementById('sidebar-apikey-panel');
    panel.classList.remove('open');
    document.getElementById('settings-chevron').style.transform = '';
    document.getElementById('nav-settings').classList.remove('active');
  }

  function openSidebarSettings() {
    const panel = document.getElementById('sidebar-apikey-panel');
    if (!panel.classList.contains('open')) toggleSidebarSettings();
  }

  async function saveApiKey() {
    const key = document.getElementById('apikey-input').value.trim();
    await window.electronAPI.saveApiKey(key);
    const status = document.getElementById('apikey-status');
    status.textContent = key ? '\u2713 Saved' : 'Key cleared';
    status.className = 'sidebar-apikey-status' + (key ? ' saved' : '');
    setTimeout(() => { status.textContent = ''; }, 2500);
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Summary View
  // ════════════════════════════════════════════════════════════════════════════

  function setupSummaryListeners() {
    document.getElementById('btn-summary-back').addEventListener('click', closeSummaryView);

    // Depth buttons
    document.querySelectorAll('.depth-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (isGenerating) return;
        summaryDepth = btn.dataset.depth;
        document.querySelectorAll('.depth-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        // Check if we have a cached summary for this depth
        if (summaryBook) checkCachedSummary();
      });
    });

    document.getElementById('btn-generate-summary').addEventListener('click', startSummaryGeneration);
    document.getElementById('btn-cancel-summary').addEventListener('click', cancelSummaryGeneration);
    document.getElementById('btn-regenerate-summary').addEventListener('click', async () => {
      if (summaryBook) {
        await window.electronAPI.deleteSummary(summaryBook.id, summaryDepth);
        startSummaryGeneration();
      }
    });
    document.getElementById('btn-translate-summary').addEventListener('click', () => {
      if (showingTranslation) {
        showOriginalSummary();
      } else {
        startTranslation();
      }
    });

    // Listen for progress events
    window.electronAPI.onSummaryProgress((data) => {
      if (data.bookId === (summaryBook && summaryBook.id)) {
        updateProgress(data.percent, data.message);
      }
    });
  }

  function openSummaryView(book) {
    if (bulkRunning) return; // prevent conflict with bulk generation
    console.log('[LLM] Opening summary view for book:', book.title, '(ID:', book.id, ')');
    summaryBook = book;
    summaryDepth = 'medium';

    // Hide library views
    toolbar.style.display = 'none';
    booksContainer.style.display = 'none';
    emptyState.style.display = 'none';
    loadingState.style.display = 'none';

    // Show summary view
    summaryView.style.display = 'flex';

    // Set book info
    document.getElementById('summary-book-title').textContent = book.title;
    document.getElementById('summary-book-author').textContent = book.author || 'Unknown author';

    // Reset depth buttons
    document.querySelectorAll('.depth-btn').forEach(b => b.classList.remove('active'));
    document.querySelector('.depth-btn[data-depth="medium"]').classList.add('active');

    // Reset state
    document.getElementById('btn-generate-summary').style.display = 'inline-flex';
    document.getElementById('btn-cancel-summary').style.display = 'none';
    document.getElementById('btn-regenerate-summary').style.display = 'none';
    document.getElementById('summary-progress').style.display = 'none';
    document.getElementById('summary-loading').style.display = 'none';

    checkCachedSummary();
  }

  function closeSummaryView() {
    console.log('[LLM] Closing summary view', isGenerating ? '(cancelling generation)' : '');
    if (isGenerating) {
      window.electronAPI.cancelSummary();
      isGenerating = false;
    }
    if (isTranslating) {
      window.electronAPI.cancelTranslation();
      window.electronAPI.offTranslateProgress();
      isTranslating = false;
    }
    // Reset translation state
    originalSummary = null;
    translatedSummary = null;
    showingTranslation = false;
    document.getElementById('btn-translate-summary').style.display = 'none';
    summaryView.style.display = 'none';
    summaryBook = null;
    toolbar.style.display = 'flex';
    renderBooks();
  }

  async function checkCachedSummary() {
    if (!summaryBook) return;
    console.log('[LLM] Checking cached summary for:', summaryBook.title, '| Depth:', summaryDepth);
    const cached = await window.electronAPI.loadSummary(summaryBook.id, summaryDepth);
    if (cached && cached.summary) {
      console.log('[LLM] Found cached summary, displaying');
      showSummaryResult(cached);
    } else {
      console.log('[LLM] No cached summary found');
      // Show placeholder
      document.getElementById('summary-placeholder').style.display = 'flex';
      document.getElementById('summary-rendered').style.display = 'none';
      document.getElementById('summary-loading').style.display = 'none';
      document.getElementById('btn-generate-summary').style.display = 'inline-flex';
      document.getElementById('btn-regenerate-summary').style.display = 'none';
    }
  }

  async function startSummaryGeneration() {
    if (!summaryBook || isGenerating) return;

    console.log('[LLM] Starting summary generation for:', summaryBook.title, '| Depth:', summaryDepth);

    // Check API key
    const key = await window.electronAPI.loadApiKey();
    if (!key) {
      console.log('[LLM] No API key found, opening settings');
      openSidebarSettings();
      return;
    }
    console.log('[LLM] API key verified');

    isGenerating = true;

    // UI updates
    document.getElementById('btn-generate-summary').style.display = 'none';
    document.getElementById('btn-cancel-summary').style.display = 'inline-flex';
    document.getElementById('btn-regenerate-summary').style.display = 'none';
    document.getElementById('summary-progress').style.display = 'block';
    document.getElementById('summary-placeholder').style.display = 'none';
    document.getElementById('summary-rendered').style.display = 'none';

    // Show loading indicator
    const loadingEl = document.getElementById('summary-loading');
    loadingEl.style.display = 'flex';
    document.getElementById('summary-loading-text').textContent = 'Preparing to analyze your book...';
    updateProgress(0, 'Starting...');
    console.log('[LLM] Sending generate-summary IPC request');

    // Disable depth buttons during generation
    document.querySelectorAll('.depth-btn').forEach(b => b.style.pointerEvents = 'none');

    const result = await window.electronAPI.generateSummary(summaryBook.id, summaryBook.filePath, summaryDepth);

    console.log('[LLM] Generation completed:', result.error ? 'Error - ' + result.error : 'Success');
    isGenerating = false;
    document.querySelectorAll('.depth-btn').forEach(b => b.style.pointerEvents = 'auto');
    document.getElementById('btn-cancel-summary').style.display = 'none';
    document.getElementById('summary-progress').style.display = 'none';
    loadingEl.style.display = 'none';

    if (result.error) {
      if (result.error === 'CANCELLED') {
        console.log('[LLM] Generation was cancelled by user');
        document.getElementById('btn-generate-summary').style.display = 'inline-flex';
        document.getElementById('summary-placeholder').style.display = 'flex';
        updateProgress(0, 'Cancelled.');
        return;
      }
      // Show error
      console.error('[LLM] Generation error:', result.error);
      document.getElementById('summary-placeholder').style.display = 'none';
      const rendered = document.getElementById('summary-rendered');
      rendered.style.display = 'block';
      rendered.innerHTML = '<div style="color:var(--danger);padding:20px;background:rgba(229,85,85,0.08);border-radius:8px;border:1px solid rgba(229,85,85,0.2);"><strong>Error:</strong> ' + escapeHtml(result.error) + '</div>';
      document.getElementById('btn-generate-summary').style.display = 'inline-flex';
      return;
    }

    showSummaryResult(result);
  }

  async function cancelSummaryGeneration() {
    await window.electronAPI.cancelSummary();
  }

  function updateProgress(percent, message) {
    const fill = document.getElementById('progress-fill');
    const text = document.getElementById('progress-text');
    if (fill) fill.style.width = percent + '%';
    if (text) text.textContent = message || '';
    // Also update loading indicator text
    const loadingText = document.getElementById('summary-loading-text');
    if (loadingText && message) loadingText.textContent = message;
    console.log('[LLM] Progress:', percent + '%', '-', message);
  }

  function showSummaryResult(result) {
    console.log('[LLM] Displaying summary result | Depth:', result.depth, '| Chunks:', result.chunks, '| Text:', Math.round(result.textLength / 1000) + 'K chars');
    document.getElementById('summary-placeholder').style.display = 'none';
    document.getElementById('summary-loading').style.display = 'none';
    const rendered = document.getElementById('summary-rendered');
    rendered.style.display = 'block';

    const meta = '<div class="summary-meta">' +
      '<span>Depth: <strong>' + capitalize(result.depth) + '</strong></span>' +
      '<span>Generated: ' + new Date(result.generatedAt).toLocaleDateString() + '</span>' +
      '<span>Book text: ' + Math.round(result.textLength / 1000) + 'K chars</span>' +
      '<span>Sections processed: ' + result.chunks + '</span>' +
      '</div>';

    rendered.innerHTML = meta + renderMarkdown(result.summary);

    // Reset translation state for fresh summary
    originalSummary = result.summary;
    translatedSummary = null;
    showingTranslation = false;

    document.getElementById('btn-generate-summary').style.display = 'none';
    document.getElementById('btn-regenerate-summary').style.display = 'inline-flex';
    const translateBtn = document.getElementById('btn-translate-summary');
    translateBtn.style.display = 'inline-flex';
    translateBtn.disabled = false;
    translateBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg> Translate to Turkish';
  }

  async function startTranslation() {
    if (!originalSummary || isTranslating) return;

    // If we already have a cached translation, just show it
    if (translatedSummary) {
      showTranslatedSummary();
      return;
    }

    isTranslating = true;
    const translateBtn = document.getElementById('btn-translate-summary');
    translateBtn.disabled = true;
    translateBtn.textContent = 'Translating...';
    document.getElementById('btn-regenerate-summary').style.pointerEvents = 'none';
    document.getElementById('summary-progress').style.display = 'block';
    updateProgress(0, 'Starting translation to Turkish...');

    window.electronAPI.onTranslateProgress((data) => {
      updateProgress(data.percent, data.message);
    });

    const result = await window.electronAPI.translateSummary(originalSummary);
    window.electronAPI.offTranslateProgress();

    isTranslating = false;
    document.getElementById('summary-progress').style.display = 'none';
    document.getElementById('btn-regenerate-summary').style.pointerEvents = 'auto';

    if (result.error) {
      if (result.error !== 'CANCELLED') {
        console.error('[Translate] Error:', result.error);
      }
      translateBtn.disabled = false;
      translateBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg> Translate to Turkish';
      return;
    }

    translatedSummary = result.translated;
    showTranslatedSummary();
  }

  function showTranslatedSummary() {
    showingTranslation = true;
    const rendered = document.getElementById('summary-rendered');
    const metaEl = rendered.querySelector('.summary-meta');
    const metaHtml = metaEl ? metaEl.outerHTML : '';
    rendered.innerHTML = metaHtml + renderMarkdown(translatedSummary);
    rendered.scrollTop = 0;
    const translateBtn = document.getElementById('btn-translate-summary');
    translateBtn.disabled = false;
    translateBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg> Show Original';
  }

  function showOriginalSummary() {
    showingTranslation = false;
    const rendered = document.getElementById('summary-rendered');
    const metaEl = rendered.querySelector('.summary-meta');
    const metaHtml = metaEl ? metaEl.outerHTML : '';
    rendered.innerHTML = metaHtml + renderMarkdown(originalSummary);
    rendered.scrollTop = 0;
    const translateBtn = document.getElementById('btn-translate-summary');
    translateBtn.disabled = false;
    translateBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg> Translate to Turkish';
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Edit Book Info Modal
  // ════════════════════════════════════════════════════════════════════════════

  function openEditModal(book) {
    editingBook = book;
    document.getElementById('edit-title-input').value = book.title || '';
    document.getElementById('edit-author-input').value = book.author || '';
    document.getElementById('edit-modal').style.display = 'flex';
    const t = document.getElementById('edit-title-input');
    t.focus(); t.select();
  }

  function closeEditModal() {
    document.getElementById('edit-modal').style.display = 'none';
    editingBook = null;
  }

  function saveEditModal() {
    if (!editingBook) return;
    const newTitle = document.getElementById('edit-title-input').value.trim();
    const newAuthor = document.getElementById('edit-author-input').value.trim();
    if (!newTitle) { document.getElementById('edit-title-input').focus(); return; }
    const book = libraryData.books.find(b => b.id === editingBook.id);
    if (book) { book.title = newTitle; book.author = newAuthor; saveLibrary(); renderBooks(); }
    closeEditModal();
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Rename File Modal
  // ════════════════════════════════════════════════════════════════════════════

  function openRenameModal(book) {
    editingBook = book;
    const parts = book.filePath.replace(/\\\\/g, '/').split('/');
    const filename = parts[parts.length - 1];
    const lastDot = filename.lastIndexOf('.');
    const currentName = lastDot > 0 ? filename.substring(0, lastDot) : filename;
    const input = document.getElementById('rename-input');
    const errorEl = document.getElementById('rename-error');
    input.value = currentName;
    errorEl.style.display = 'none';
    errorEl.textContent = '';
    document.getElementById('rename-modal').style.display = 'flex';
    input.focus(); input.select();
  }

  function closeRenameModal() {
    document.getElementById('rename-modal').style.display = 'none';
    editingBook = null;
  }

  async function saveRenameModal() {
    if (!editingBook) return;
    const newName = document.getElementById('rename-input').value.trim();
    const errorEl = document.getElementById('rename-error');
    errorEl.style.display = 'none';
    if (!newName) { errorEl.textContent = 'Filename cannot be empty.'; errorEl.style.display = 'block'; return; }
    const saveBtn = document.getElementById('btn-save-rename');
    saveBtn.disabled = true; saveBtn.textContent = 'Renaming\u2026';
    const result = await window.electronAPI.renameFile(editingBook.filePath, newName);
    saveBtn.disabled = false; saveBtn.textContent = 'Rename';
    if (!result.success) { errorEl.textContent = result.error || 'Failed to rename file.'; errorEl.style.display = 'block'; return; }
    const book = libraryData.books.find(b => b.id === editingBook.id);
    if (book) { book.filePath = result.newPath; saveLibrary(); renderBooks(); }
    closeRenameModal();
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Views
  // ════════════════════════════════════════════════════════════════════════════

  function setView(view, category) {
    if (isGenerating) return;
    if (summaryView.style.display !== 'none') closeSummaryView();
    currentView = view; currentCategory = category || null;
    document.querySelectorAll('.sidebar-item').forEach(el => el.classList.remove('active'));
    if (view === 'all') { document.getElementById('nav-all').classList.add('active'); viewTitle.textContent = 'All Books'; }
    else if (view === 'recent') { document.getElementById('nav-recent').classList.add('active'); viewTitle.textContent = 'Recently Added'; }
    else if (view === 'favorites') { document.getElementById('nav-favorites').classList.add('active'); viewTitle.textContent = 'Favorites'; }
    else if (view === 'category') {
      const catBtn = document.querySelector('[data-category="' + CSS.escape(category) + '"]');
      if (catBtn) catBtn.classList.add('active');
      viewTitle.textContent = category;
    }
    renderBooks();
  }

  function setViewMode(mode) {
    viewMode = mode;
    document.getElementById('btn-grid-view').classList.toggle('active', mode === 'grid');
    document.getElementById('btn-list-view').classList.toggle('active', mode === 'list');
    booksGrid.classList.toggle('list-view', mode === 'list');
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Folder Management
  // ════════════════════════════════════════════════════════════════════════════

  async function refreshLibrary() {
    if (!libraryData.folders || libraryData.folders.length === 0) return;
    const btn = document.getElementById('btn-refresh');
    btn.classList.add('spinning');
    btn.disabled = true;
    try {
      const existingBooks = new Map(libraryData.books.map(b => [b.id, b]));
      const freshIds = new Set();
      for (const folder of libraryData.folders) {
        const scanned = await window.electronAPI.scanFolder(folder);
        for (const book of scanned) {
          freshIds.add(book.id);
          if (!existingBooks.has(book.id)) {
            // new book found
            libraryData.books.push(book);
            existingBooks.set(book.id, book);
          } else {
            // update coverPath if it was missing before
            const existing = existingBooks.get(book.id);
            if (!existing.coverPath && book.coverPath) existing.coverPath = book.coverPath;
          }
        }
      }
      // Remove books whose files no longer exist in any tracked folder
      libraryData.books = libraryData.books.filter(b => {
        const inTrackedFolder = libraryData.folders.some(f => b.filePath.startsWith(f));
        return !inTrackedFolder || freshIds.has(b.id);
      });
      coverCache.clear();
      await saveLibrary();
      renderSidebar();
      renderBooks();
    } finally {
      btn.classList.remove('spinning');
      btn.disabled = false;
    }
  }

  async function addFolder() {
    const folderPath = await window.electronAPI.selectFolder();
    if (!folderPath || libraryData.folders.includes(folderPath)) return;
    loadingState.style.display = 'flex'; emptyState.style.display = 'none'; booksContainer.style.display = 'none';
    try {
      const newBooks = await window.electronAPI.scanFolder(folderPath);
      libraryData.folders.push(folderPath);
      const existingIds = new Set(libraryData.books.map(b => b.id));
      for (const book of newBooks) { if (!existingIds.has(book.id)) libraryData.books.push(book); }
      await saveLibrary(); renderSidebar(); renderBooks();
    } catch (err) { console.error('Error scanning folder:', err); }
    finally { loadingState.style.display = 'none'; booksContainer.style.display = 'block'; }
  }

  async function removeFolder(folderPath) {
    libraryData.folders = libraryData.folders.filter(f => f !== folderPath);
    libraryData.books = libraryData.books.filter(b => !b.filePath.startsWith(folderPath));
    await saveLibrary(); renderSidebar(); renderBooks();
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Book Operations
  // ════════════════════════════════════════════════════════════════════════════

  function openBook(book) { window.electronAPI.openFile(book.filePath); }

  function toggleFavorite(bookId) {
    const book = libraryData.books.find(b => b.id === bookId);
    if (book) { book.favorite = !book.favorite; saveLibrary(); renderBooks(); }
  }

  function removeBook(bookId) { libraryData.books = libraryData.books.filter(b => b.id !== bookId); saveLibrary(); renderBooks(); }

  function setBookCategory(bookId, category) {
    const book = libraryData.books.find(b => b.id === bookId);
    if (book) { book.category = category; saveLibrary(); renderBooks(); }
  }

  function addCategory() {
    const name = categoryInput.value.trim();
    if (!name || libraryData.categories.includes(name)) return;
    libraryData.categories.push(name); saveLibrary(); renderSidebar(); categoryModal.style.display = 'none';
  }

  function removeCategory(cat) {
    libraryData.categories = libraryData.categories.filter(c => c !== cat);
    libraryData.books.forEach(b => { if (b.category === cat) b.category = 'Uncategorized'; });
    if (currentView === 'category' && currentCategory === cat) setView('all');
    saveLibrary(); renderSidebar(); renderBooks();
  }

  async function saveLibrary() { await window.electronAPI.saveLibrary(libraryData); }

  // ════════════════════════════════════════════════════════════════════════════
  // Rendering
  // ════════════════════════════════════════════════════════════════════════════

  function renderSidebar() {
    categoriesList.innerHTML = '';
    libraryData.categories.forEach((cat, index) => {
      const color = CATEGORY_COLORS[index % CATEGORY_COLORS.length];
      const count = libraryData.books.filter(b => b.category === cat).length;
      const btn = document.createElement('button');
      btn.className = 'sidebar-item' + (currentView === 'category' && currentCategory === cat ? ' active' : '');
      btn.setAttribute('data-category', cat);
      btn.innerHTML =
        '<span class="category-color" style="background:' + color + '"></span>' +
        '<span class="cat-name">' + escapeHtml(cat) + '</span>' +
        (count > 0 ? '<span class="badge">' + count + '</span>' : '') +
        '<button class="cat-remove" title="Remove category"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>';
      btn.querySelector('.cat-remove').addEventListener('click', (e) => { e.stopPropagation(); removeCategory(cat); });
      btn.addEventListener('click', () => setView('category', cat));
      categoriesList.appendChild(btn);
    });

    foldersList.innerHTML = '';
    libraryData.folders.forEach(folder => {
      const div = document.createElement('div');
      div.className = 'folder-item';
      const folderName = folder.split(/[\\\\/]/).pop();
      div.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;color:var(--text-tertiary)"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>' +
        '<span class="folder-name" title="' + escapeHtml(folder) + '">' + escapeHtml(folderName) + '</span>' +
        '<button class="folder-remove" title="Remove folder"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg></button>';
      div.querySelector('.folder-remove').addEventListener('click', () => removeFolder(folder));
      foldersList.appendChild(div);
    });

    badgeAll.textContent = libraryData.books.length;
  }

  function getFilteredBooks() {
    let books = [...libraryData.books];
    if (currentView === 'favorites') books = books.filter(b => b.favorite);
    else if (currentView === 'recent') { books.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded)); books = books.slice(0, 20); }
    else if (currentView === 'category') books = books.filter(b => b.category === currentCategory);
    if (searchQuery) {
      books = books.filter(b =>
        b.title.toLowerCase().includes(searchQuery) ||
        (b.author || '').toLowerCase().includes(searchQuery) ||
        b.format.toLowerCase().includes(searchQuery) ||
        (b.category && b.category.toLowerCase().includes(searchQuery))
      );
    }
    return sortBooks(books);
  }

  function sortBooks(books) {
    switch (sortMode) {
      case 'title-asc':   return books.sort((a, b) => a.title.localeCompare(b.title));
      case 'title-desc':  return books.sort((a, b) => b.title.localeCompare(a.title));
      case 'author-asc':  return books.sort((a, b) => (a.author||'').localeCompare(b.author||'') || a.title.localeCompare(b.title));
      case 'author-desc': return books.sort((a, b) => (b.author||'').localeCompare(a.author||'') || a.title.localeCompare(b.title));
      case 'date-desc':   return books.sort((a, b) => new Date(b.dateAdded) - new Date(a.dateAdded));
      case 'date-asc':    return books.sort((a, b) => new Date(a.dateAdded) - new Date(b.dateAdded));
      case 'format':      return books.sort((a, b) => a.format.localeCompare(b.format) || a.title.localeCompare(b.title));
      default:            return books;
    }
  }

  const coverCache = new Map();

  function renderBooks() {
    const books = getFilteredBooks();
    if (libraryData.books.length === 0) {
      emptyState.style.display = 'flex'; booksContainer.style.display = 'none'; bookCount.textContent = ''; return;
    }
    emptyState.style.display = 'none'; booksContainer.style.display = 'block';
    bookCount.textContent = books.length + ' book' + (books.length !== 1 ? 's' : '');
    booksGrid.innerHTML = '';
    books.forEach(book => booksGrid.appendChild(createBookCard(book)));
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Card Creation
  // ════════════════════════════════════════════════════════════════════════════

  function getCategoryColor(book) {
    const cat = book.category;
    if (!cat || cat === 'Uncategorized') return '#4a4a5a';
    const idx = libraryData.categories.indexOf(cat);
    return idx === -1 ? '#4a4a5a' : CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
  }

  function createBookCard(book) {
    const card = document.createElement('div');
    card.className = 'book-card';
    card.dataset.id = book.id;

    const formatClass = book.format.toLowerCase();
    const isFavorite = !!book.favorite;
    const fileSize = formatFileSize(book.size);
    const author = book.author || '';
    const catColor = getCategoryColor(book);
    const hasCat = book.category && book.category !== 'Uncategorized';

    card.innerHTML =
      '<div class="book-card-accent" style="background:' + catColor + ';"></div>' +
      '<div class="book-card-body">' +
        '<div class="book-card-header">' +
          '<span class="book-format-badge ' + formatClass + '">' + book.format + '</span>' +
          '<div class="book-card-actions">' +
            '<button class="book-favorite-btn' + (isFavorite ? ' is-favorite' : '') + '" title="' + (isFavorite ? 'Remove from favorites' : 'Add to favorites') + '">' +
              '<svg width="12" height="12" viewBox="0 0 24 24" fill="' + (isFavorite ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>' +
            '</button>' +
            '<button class="book-edit-btn" title="Edit title &amp; author">' +
              '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="book-card-title">' + escapeHtml(book.title) + '</div>' +
        '<div class="book-card-author">' + (author ? escapeHtml(author) : '<span class="no-author">Unknown author</span>') + '</div>' +
        '<div class="book-card-footer">' +
          (hasCat ? '<span class="book-category-tag" style="background:' + catColor + '22;color:' + catColor + ';">' + escapeHtml(book.category) + '</span>' : '') +
          '<span class="book-size">' + fileSize + '</span>' +
          '<button class="book-summary-btn" title="AI Summary">' +
            '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>' +
            'AI' +
          '</button>' +
        '</div>' +
      '</div>';

    card.addEventListener('click', (e) => {
      if (e.target.closest('.book-favorite-btn') || e.target.closest('.book-edit-btn') || e.target.closest('.book-summary-btn')) return;
      openBook(book);
    });
    card.querySelector('.book-favorite-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleFavorite(book.id); });
    card.querySelector('.book-edit-btn').addEventListener('click', (e) => { e.stopPropagation(); openEditModal(book); });
    card.querySelector('.book-summary-btn').addEventListener('click', (e) => { e.stopPropagation(); openSummaryView(book); });
    card.addEventListener('contextmenu', (e) => { e.preventDefault(); showContextMenu(e, book); });

    return card;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Context Menu
  // ════════════════════════════════════════════════════════════════════════════

  function showContextMenu(e, book) {
    contextBook = book;
    document.getElementById('ctx-favorite-text').textContent = book.favorite ? 'Remove from Favorites' : 'Add to Favorites';

    const catList = document.getElementById('ctx-category-list');
    catList.style.display = 'none'; catList.innerHTML = '';

    const uncatItem = document.createElement('button');
    uncatItem.className = 'context-item' + (!book.category || book.category === 'Uncategorized' ? ' active-cat' : '');
    uncatItem.textContent = 'Uncategorized';
    uncatItem.addEventListener('click', () => { setBookCategory(book.id, 'Uncategorized'); contextMenu.style.display = 'none'; });
    catList.appendChild(uncatItem);
    libraryData.categories.forEach(cat => {
      const item = document.createElement('button');
      item.className = 'context-item' + (book.category === cat ? ' active-cat' : '');
      item.textContent = cat;
      item.addEventListener('click', () => { setBookCategory(book.id, cat); contextMenu.style.display = 'none'; });
      catList.appendChild(item);
    });

    let x = e.clientX, y = e.clientY;
    if (x + 220 > window.innerWidth) x = window.innerWidth - 228;
    if (y + 380 > window.innerHeight) y = window.innerHeight - 388;
    contextMenu.style.left = x + 'px'; contextMenu.style.top = y + 'px'; contextMenu.style.display = 'block';
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Simple Markdown Renderer
  // ════════════════════════════════════════════════════════════════════════════

  function renderMarkdown(md) {
    if (!md) return '';
    // Strip raw HTML tags the LLM may include (e.g. <a name="..."></a>, anchor links)
    md = md.replace(/<[^>]+>/g, '');
    let html = escapeHtml(md);
    // Headings
    html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');
    // Horizontal rules
    html = html.replace(/^---$/gm, '<hr>');
    // Bold and italic
    html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>');
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    // Inline code
    html = html.replace(/\`([^\`]+)\`/g, '<code>$1</code>');
    // Blockquotes
    html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');
    // Tables: detect blocks of lines that all start and end with |
    html = html.replace(/((?:^\|.+\|\n?)+)/gm, function(tableBlock) {
      const lines = tableBlock.trim().split('\n').map(l => l.trim()).filter(l => l.length > 0);
      if (lines.length < 2) return tableBlock;
      // Check if second line is a separator (|---|---|)
      const isSeparator = (line) => /^\|[-|\s:]+\|$/.test(line);
      let headerLines = [];
      let bodyLines = [];
      let sepFound = false;
      for (let i = 0; i < lines.length; i++) {
        if (!sepFound && isSeparator(lines[i])) { sepFound = true; }
        else if (!sepFound) { headerLines.push(lines[i]); }
        else { bodyLines.push(lines[i]); }
      }
      if (!sepFound) { headerLines = []; bodyLines = lines; }
      const parseRow = (line) =>
        '<tr>' + line.replace(/^\||\|$/g, '').split('|').map(cell => '<td>' + cell.trim() + '</td>').join('') + '</tr>';
      const parseHeaderRow = (line) =>
        '<tr>' + line.replace(/^\||\|$/g, '').split('|').map(cell => '<th>' + cell.trim() + '</th>').join('') + '</tr>';
      let tableHtml = '<div class="table-wrapper"><table>';
      if (headerLines.length) {
        tableHtml += '<thead>' + headerLines.map(parseHeaderRow).join('') + '</thead>';
      }
      if (bodyLines.length) {
        tableHtml += '<tbody>' + bodyLines.map(parseRow).join('') + '</tbody>';
      }
      tableHtml += '</table></div>';
      return tableHtml;
    });
    // Unordered list items
    html = html.replace(/^[\-\*] (.+)$/gm, '<li>$1</li>');
    // Ordered list items
    html = html.replace(/^\d+\. (.+)$/gm, '<li>$1</li>');
    // Wrap consecutive <li> in <ul>
    html = html.replace(/(<li>.*?<\/li>\n?)+/gs, function(match) {
      return '<ul>' + match + '</ul>';
    });
    // Merge consecutive blockquotes
    html = html.replace(/(<blockquote>.*?<\/blockquote>\n?)+/gs, function(match) {
      const inner = match.replace(/<\/?blockquote>/g, '').trim();
      return '<blockquote>' + inner + '</blockquote>';
    });
    // Paragraphs: split by double newlines
    const blocks = html.split(/\n\n+/);
    html = blocks.map(block => {
      block = block.trim();
      if (!block) return '';
      if (/^<(h[1-4]|ul|ol|blockquote|hr|li|div)/.test(block)) return block;
      return '<p>' + block.replace(/\n/g, '<br>') + '</p>';
    }).join('\n');
    return html;
  }

  // ════════════════════════════════════════════════════════════════════════════
  // Utilities
  // ════════════════════════════════════════════════════════════════════════════

  function formatFileSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text || '');
    return div.innerHTML;
  }

  function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }

  // ════════════════════════════════════════════════════════════════════════════
  // Bulk Generation
  // ════════════════════════════════════════════════════════════════════════════

  const bulkView = document.getElementById('bulk-view');
  const DEPTHS = ['shallow', 'medium', 'deep'];

  function setupBulkListeners() {
    document.getElementById('btn-bulk-back').addEventListener('click', closeBulkView);
    document.getElementById('btn-bulk-start').addEventListener('click', startBulkGeneration);
    document.getElementById('btn-bulk-resume').addEventListener('click', startBulkGeneration);
    document.getElementById('btn-bulk-pause').addEventListener('click', pauseBulkGeneration);
    document.getElementById('btn-bulk-cancel').addEventListener('click', cancelBulkGeneration);
    document.getElementById('btn-bulk-clear').addEventListener('click', clearBulkJob);

    window.electronAPI.onBulkProgress((data) => handleBulkProgress(data));
  }

  async function openBulkView() {
    if (isGenerating || isTranslating) return;
    toolbar.style.display = 'none';
    booksContainer.style.display = 'none';
    emptyState.style.display = 'none';
    loadingState.style.display = 'none';
    summaryView.style.display = 'none';
    bulkView.style.display = 'flex';

    // Load current status
    const { job, running } = await window.electronAPI.getBulkStatus();
    bulkRunning = running;

    if (job) {
      bulkItems = job.items.map(it => ({ ...it }));
      renderBulkBookList();
      updateBulkStats();
      updateBulkProgress();
      if (running) {
        setBulkUIState('running');
      } else if (job.completedAt) {
        setBulkUIState('completed');
      } else {
        setBulkUIState('paused');
      }
    } else {
      bulkItems = [];
      setBulkUIState('idle');
      document.getElementById('bulk-progress-text').textContent = 'Ready to start';
      document.getElementById('bulk-book-list').innerHTML = '';
    }

    // Update toolbar badge
    updateBulkBadge(running);
  }

  function closeBulkView() {
    bulkView.style.display = 'none';
    toolbar.style.display = 'flex';
    renderBooks();
  }

  async function startBulkGeneration() {
    const result = await window.electronAPI.startBulkGeneration();
    if (result.error) {
      if (result.error.includes('API key')) { openSidebarSettings(); return; }
      document.getElementById('bulk-progress-text').textContent = 'Error: ' + result.error;
      return;
    }
    bulkRunning = true;
    setBulkUIState('running');
    updateBulkBadge(true);
  }

  async function pauseBulkGeneration() {
    await window.electronAPI.pauseBulkGeneration();
    document.getElementById('bulk-progress-text').textContent = 'Pausing after current operation...';
    document.getElementById('btn-bulk-pause').disabled = true;
  }

  async function cancelBulkGeneration() {
    await window.electronAPI.cancelBulkGeneration();
    document.getElementById('bulk-progress-text').textContent = 'Cancelling...';
    document.getElementById('btn-bulk-cancel').disabled = true;
  }

  async function clearBulkJob() {
    if (bulkRunning) return;
    const result = await window.electronAPI.clearBulkJob();
    if (result.error) { document.getElementById('bulk-progress-text').textContent = result.error; return; }
    bulkItems = [];
    document.getElementById('bulk-book-list').innerHTML = '';
    document.getElementById('bulk-progress-fill').style.width = '0%';
    document.getElementById('bulk-progress-text').textContent = 'Ready to start';
    document.getElementById('bulk-stat-done').textContent = '0 done';
    document.getElementById('bulk-stat-total').textContent = '0 operations';
    document.getElementById('bulk-stat-failed').style.display = 'none';
    document.getElementById('bulk-current-op').style.display = 'none';
    setBulkUIState('idle');
  }

  function handleBulkProgress(data) {
    switch (data.type) {
      case 'started':
        bulkRunning = true;
        if (data.items) { bulkItems = data.items.map(it => ({ ...it })); renderBulkBookList(); }
        document.getElementById('bulk-stat-total').textContent = data.totalOps + ' operations';
        updateBulkStats();
        setBulkUIState('running');
        updateBulkBadge(true);
        break;

      case 'item-start':
        document.getElementById('bulk-current-op').style.display = 'flex';
        document.getElementById('bulk-current-text').textContent = data.message || '';
        // Mark current item as running
        updateBulkItemUI(data.itemIndex, data.depth, data.phase, 'running');
        break;

      case 'item-update':
        if (data.item) {
          const idx = bulkItems.findIndex(it => it.bookId === data.item.bookId && it.depth === data.item.depth);
          if (idx !== -1) bulkItems[idx] = { ...data.item };
          else bulkItems.push({ ...data.item });
          updateBulkItemRow(data.item);
        }
        updateBulkStatsFromData(data.doneCount, data.totalOps);
        updateBulkProgress(data.doneCount, data.totalOps);
        break;

      case 'paused':
        bulkRunning = false;
        if (data.items) { bulkItems = data.items.map(it => ({ ...it })); renderBulkBookList(); }
        document.getElementById('bulk-current-op').style.display = 'none';
        updateBulkStatsFromData(data.doneCount, data.totalOps);
        updateBulkProgress(data.doneCount, data.totalOps);
        document.getElementById('bulk-progress-text').textContent = 'Paused — ' + data.doneCount + ' / ' + data.totalOps + ' operations done';
        setBulkUIState('paused');
        updateBulkBadge(false);
        break;

      case 'cancelled':
        bulkRunning = false;
        if (data.items) { bulkItems = data.items.map(it => ({ ...it })); renderBulkBookList(); }
        document.getElementById('bulk-current-op').style.display = 'none';
        updateBulkStatsFromData(data.doneCount, data.totalOps);
        updateBulkProgress(data.doneCount, data.totalOps);
        document.getElementById('bulk-progress-text').textContent = 'Cancelled — ' + data.doneCount + ' / ' + data.totalOps + ' operations done';
        setBulkUIState('paused');
        updateBulkBadge(false);
        break;

      case 'completed':
        bulkRunning = false;
        if (data.items) { bulkItems = data.items.map(it => ({ ...it })); renderBulkBookList(); }
        document.getElementById('bulk-current-op').style.display = 'none';
        updateBulkStatsFromData(data.doneCount, data.totalOps);
        updateBulkProgress(data.doneCount, data.totalOps);
        document.getElementById('bulk-progress-text').textContent = '✓ All operations completed!';
        setBulkUIState('completed');
        updateBulkBadge(false);
        break;

      case 'error':
        bulkRunning = false;
        document.getElementById('bulk-progress-text').textContent = 'Error: ' + (data.message || 'Unknown error');
        setBulkUIState('idle');
        updateBulkBadge(false);
        break;
    }
  }

  function setBulkUIState(state) {
    const btnStart   = document.getElementById('btn-bulk-start');
    const btnPause   = document.getElementById('btn-bulk-pause');
    const btnResume  = document.getElementById('btn-bulk-resume');
    const btnCancel  = document.getElementById('btn-bulk-cancel');
    const btnClear   = document.getElementById('btn-bulk-clear');

    btnStart.style.display  = state === 'idle' ? 'inline-flex' : 'none';
    btnResume.style.display = state === 'paused' ? 'inline-flex' : 'none';
    btnPause.style.display  = state === 'running' ? 'inline-flex' : 'none';
    btnCancel.style.display = state === 'running' ? 'inline-flex' : 'none';
    btnClear.style.display  = (state === 'idle' || state === 'paused' || state === 'completed') ? 'inline-flex' : 'none';

    // Reset disabled states
    btnPause.disabled  = false;
    btnCancel.disabled = false;
  }

  function updateBulkStats() {
    const totalOps = bulkItems.length * 2;
    const doneCount = bulkItems.reduce((s, it) => s +
      (['done', 'skipped'].includes(it.summaryStatus) ? 1 : 0) +
      (['done', 'skipped'].includes(it.translationStatus) ? 1 : 0), 0);
    const failedCount = bulkItems.reduce((s, it) => s +
      (it.summaryStatus === 'failed' ? 1 : 0) +
      (it.translationStatus === 'failed' ? 1 : 0), 0);
    updateBulkStatsFromData(doneCount, totalOps, failedCount);
    updateBulkProgress(doneCount, totalOps);
  }

  function updateBulkStatsFromData(doneCount, totalOps, failedCount) {
    document.getElementById('bulk-stat-done').textContent = doneCount + ' done';
    document.getElementById('bulk-stat-total').textContent = '/ ' + totalOps + ' operations';
    const failEl = document.getElementById('bulk-stat-failed');
    const fc = failedCount !== undefined ? failedCount :
      bulkItems.reduce((s, it) => s + (it.summaryStatus === 'failed' ? 1 : 0) + (it.translationStatus === 'failed' ? 1 : 0), 0);
    if (fc > 0) { failEl.textContent = fc + ' failed'; failEl.style.display = 'inline'; }
    else { failEl.style.display = 'none'; }
  }

  function updateBulkProgress(doneCount, totalOps) {
    const items = bulkItems;
    const tot = totalOps !== undefined ? totalOps : items.length * 2;
    const done = doneCount !== undefined ? doneCount : items.reduce((s, it) => s +
      (['done', 'skipped'].includes(it.summaryStatus) ? 1 : 0) +
      (['done', 'skipped'].includes(it.translationStatus) ? 1 : 0), 0);
    const pct = tot > 0 ? Math.round((done / tot) * 100) : 0;
    document.getElementById('bulk-progress-fill').style.width = pct + '%';
    if (!bulkRunning && pct === 0) {
      document.getElementById('bulk-progress-text').textContent = 'Ready to start';
    }
  }

  function renderBulkBookList() {
    const container = document.getElementById('bulk-book-list');
    container.innerHTML = '';

    // Group items by bookId
    const books = [];
    const seen = new Set();
    for (const it of bulkItems) {
      if (!seen.has(it.bookId)) {
        seen.add(it.bookId);
        books.push(it.bookId);
      }
    }

    for (const bookId of books) {
      const bookItems = bulkItems.filter(it => it.bookId === bookId);
      const first = bookItems[0];
      const row = createBulkBookRow(bookId, first.title, first.author, bookItems);
      container.appendChild(row);
    }
  }

  function createBulkBookRow(bookId, title, author, items) {
    const row = document.createElement('div');
    row.className = 'bulk-book-item';
    row.dataset.bookId = bookId;

    const infoDiv = document.createElement('div');
    infoDiv.className = 'bulk-book-info';
    infoDiv.innerHTML =
      '<div class="bulk-book-title">' + escapeHtml(title) + '</div>' +
      (author ? '<div class="bulk-book-author">' + escapeHtml(author) + '</div>' : '');

    const badgesDiv = document.createElement('div');
    badgesDiv.className = 'bulk-depth-badges';

    for (const depth of DEPTHS) {
      const item = items.find(it => it.depth === depth);
      badgesDiv.appendChild(createDepthBadge(depth, item));
    }

    row.appendChild(infoDiv);
    row.appendChild(badgesDiv);
    return row;
  }

  function createDepthBadge(depth, item) {
    const badge = document.createElement('div');
    badge.className = 'bulk-depth-badge';
    if (item) badge.dataset.bookId = item.bookId;
    badge.dataset.depth = depth;

    const label = document.createElement('div');
    label.className = 'bulk-depth-label';
    label.textContent = depth === 'shallow' ? 'Brief' : depth === 'medium' ? 'Detailed' : 'Deep';

    const ops = document.createElement('div');
    ops.className = 'bulk-ops';

    const sumDot = document.createElement('div');
    sumDot.className = 'bulk-op-dot' + (item ? ' ' + item.summaryStatus : ' pending');
    sumDot.title = 'Summary: ' + (item ? item.summaryStatus : 'pending');
    if (item && item.summaryStatus === 'failed' && item.summaryError) sumDot.title += ' — ' + item.summaryError;

    const trDot = document.createElement('div');
    trDot.className = 'bulk-op-dot' + (item ? ' ' + item.translationStatus : ' pending');
    trDot.title = 'Translation: ' + (item ? item.translationStatus : 'pending');
    if (item && item.translationStatus === 'failed' && item.translationError) trDot.title += ' — ' + item.translationError;

    ops.appendChild(sumDot);
    ops.appendChild(trDot);
    badge.appendChild(label);
    badge.appendChild(ops);
    return badge;
  }

  function updateBulkItemRow(item) {
    const row = document.querySelector(`.bulk-book-item[data-book-id="${item.bookId}"]`);
    if (!row) return;
    const badge = row.querySelector(`.bulk-depth-badge[data-depth="${item.depth}"]`);
    if (!badge) return;
    const dots = badge.querySelectorAll('.bulk-op-dot');
    if (dots[0]) {
      dots[0].className = 'bulk-op-dot ' + item.summaryStatus;
      dots[0].title = 'Summary: ' + item.summaryStatus;
      if (item.summaryStatus === 'failed' && item.summaryError) dots[0].title += ' — ' + item.summaryError;
    }
    if (dots[1]) {
      dots[1].className = 'bulk-op-dot ' + item.translationStatus;
      dots[1].title = 'Translation: ' + item.translationStatus;
      if (item.translationStatus === 'failed' && item.translationError) dots[1].title += ' — ' + item.translationError;
    }
    // Highlight active row
    const isActive = item.summaryStatus === 'running' || item.translationStatus === 'running';
    row.classList.toggle('is-active', isActive);
  }

  function updateBulkItemUI(itemIndex, depth, phase, status) {
    const item = bulkItems[itemIndex];
    if (!item) return;
    const row = document.querySelector(`.bulk-book-item[data-book-id="${item.bookId}"]`);
    if (!row) return;
    row.classList.add('is-active');
    // Scroll into view
    row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const badge = row.querySelector(`.bulk-depth-badge[data-depth="${depth}"]`);
    if (!badge) return;
    const dots = badge.querySelectorAll('.bulk-op-dot');
    const dotIdx = phase === 'summary' ? 0 : 1;
    if (dots[dotIdx]) dots[dotIdx].className = 'bulk-op-dot running';
  }

  function updateBulkBadge(running) {
    const badge = document.getElementById('bulk-btn-badge');
    const btn = document.getElementById('btn-bulk-generate');
    if (running) {
      badge.style.display = 'inline-block';
      btn.classList.add('running');
    } else {
      badge.style.display = 'none';
      btn.classList.remove('running');
    }
  }

  init();
})();
