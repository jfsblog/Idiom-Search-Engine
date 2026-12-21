/* =========================================================
   墨韻詞林 · 典籍查詢互動邏輯 (index.js)
========================================================= */

document.addEventListener('DOMContentLoaded', () => {
    const PAGE_SIZE = 48;
    const BASE_TITLE = document.title;
    const POETIC_CHARS = ['風', '花', '雪', '月', '山', '水', '雲', '雨', '心', '夢', '春', '秋', '龍', '天', '海', '日', '星', '竹', '松', '情'];

    const state = {
        mode: 'position',       // 'position' | 'keyword' | 'pattern'
        view: 'cards',          // 'cards' | 'table'
        canonicalOnly: false,
        activePattern: '',
        filtered: [],
        shownCount: 0,
        dailyOffset: 0,
        currentDaily: null,
        currentDetail: null,
        pendingShareWord: new URLSearchParams(window.location.search).get('word')?.trim() || ''
    };

    // DOM 參考
    const overlay = document.getElementById('loader-overlay');
    const statusText = document.getElementById('loader-status');
    const progressText = document.getElementById('progress-percent');
    const mainContainer = document.getElementById('mainContainer');
    const dbStatusBadge = document.getElementById('dbStatusBadge');

    const mainInputs = Array.from(document.querySelectorAll('.main-input'));
    const keywordInput = document.getElementById('keywordInput');
    const patternCharFilter = document.getElementById('patternCharFilter');
    const canonicalOnlyCheckbox = document.getElementById('canonicalOnlyCheckbox');
    const statisticsText = document.getElementById('statisticsText');

    const dailyShowcase = document.getElementById('dailyShowcase');
    const resultsSection = document.getElementById('resultsSection');
    const resultsCards = document.getElementById('resultsCards');
    const resultsTableWrap = document.getElementById('resultsTableWrap');
    const resultsTableBody = document.getElementById('resultsTableBody');
    const paginationBar = document.getElementById('paginationBar');
    const btnLoadMore = document.getElementById('btnLoadMore');
    const emptyState = document.getElementById('emptyState');

    // ---------------- 分享連結與剪貼簿工具 ----------------
    function buildShareUrl(word) {
        const url = new URL(window.location.href);
        url.searchParams.set('word', word);
        return url.toString();
    }

    function syncUrlWord(word) {
        try {
            if (!window.history || !window.history.replaceState) return;
            const url = new URL(window.location.href);
            if (word) {
                url.searchParams.set('word', word);
                document.title = `【${word}】｜${BASE_TITLE}`;
            } else {
                url.searchParams.delete('word');
                document.title = BASE_TITLE;
            }
            window.history.replaceState(null, '', url.toString());
        } catch {
            // file:// 環境下略過網址改寫
        }
    }

    async function copyToClipboard(text) {
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
                return true;
            }
        } catch {}
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            ta.remove();
            return ok;
        } catch {
            return false;
        }
    }

    async function copyShareLink(word) {
        if (!word) return;
        const ok = await copyToClipboard(buildShareUrl(word));
        window.showInkToast(ok ? `已複製「${word}」專屬分享連結` : '無法自動複製，請直接複製網址列');
    }

    // ---------------- 工具函式 ----------------
    function escapeHTML(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function formatHighlightWord(word, highlightIndices = [], kw = '') {
        return Array.from(word).map((ch, idx) => {
            const hitPos = highlightIndices.includes(idx);
            const hitKw = kw && kw.includes(ch);
            if (hitPos || hitKw) {
                return `<span class="hl-char">${escapeHTML(ch)}</span>`;
            }
            return escapeHTML(ch);
        }).join('');
    }

    function openModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.add('open');
    }

    function closeModal(id) {
        const el = document.getElementById(id);
        if (el) el.classList.remove('open');
        if (id === 'detailModal') {
            state.currentDetail = null;
            syncUrlWord('');
        }
    }

    function bindModal(modalId, closeBtnId, triggerIds = []) {
        const modal = document.getElementById(modalId);
        const closeBtn = document.getElementById(closeBtnId);
        if (!modal) return;
        triggerIds.forEach(tid => {
            const btn = document.getElementById(tid);
            if (btn) btn.addEventListener('click', () => openModal(modalId));
        });
        if (closeBtn) closeBtn.addEventListener('click', () => closeModal(modalId));
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeModal(modalId);
        });
    }

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            document.querySelectorAll('.modal-backdrop.open').forEach(m => closeModal(m.id));
        }
    });

    // ---------------- 每日一語 ----------------
    function renderDailyIdiom() {
        const item = window.IdiomDB.getDailyIdiom(state.dailyOffset);
        if (!item) return;
        state.currentDaily = item;

        const now = new Date();
        const dateStr = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日 · 雅賞`;
        document.getElementById('dailyDateLabel').textContent = state.dailyOffset === 0 ? dateStr : '隨機典籍賞析';
        document.getElementById('dailyWord').textContent = item.word;
        document.getElementById('dailyZhuyin').textContent = item.zhuyin ? item.zhuyin.split(/[（(]/)[0].trim() : '';
        document.getElementById('dailySource').textContent = item.source ? `典源：${item.source}` : '收錄自教育部國語辭典';
        document.getElementById('dailyDef').textContent = item.shortDef;
    }

    // ---------------- 模式切換 ----------------
    function setMode(newMode) {
        state.mode = newMode;
        document.querySelectorAll('.mode-tab').forEach(tab => {
            const active = tab.dataset.mode === newMode;
            tab.classList.toggle('active', active);
            tab.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('.mode-panel').forEach(panel => {
            panel.classList.toggle('active', panel.id === `panel-${newMode}`);
        });
        runSearch();
    }

    // ---------------- 同步米字格 ----------------
    function setPositionValues(chars = ['', '', '', '']) {
        for (let i = 0; i < 4; i++) {
            const val = (chars[i] || '').trim().slice(0, 1);
            document.querySelectorAll(`[data-index="${i}"]`).forEach(el => {
                el.value = val;
            });
        }
        if (state.mode !== 'position') {
            setMode('position');
        } else {
            runSearch();
        }
    }

    window.clearPositionInputs = () => {
        setPositionValues(['', '', '', '']);
        if (mainInputs[0]) mainInputs[0].focus();
    };

    window.onPositionSearchInput = () => {
        if (state.mode !== 'position') setMode('position');
        else runSearch();
    };

    function chainFromChar(ch) {
        if (!ch) return;
        setPositionValues([ch, '', '', '']);
        closeModal('detailModal');
        document.getElementById('mainSearchSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
        window.showInkToast(`已為您搜尋「${ch}」字開頭之接龍詞彙`);
    }

    // ---------------- 核心檢索邏輯 ----------------
    function getActiveSourcePool() {
        if (state.canonicalOnly) {
            return window.IdiomDB.canonical.length > 0
                ? window.IdiomDB.canonical
                : window.IdiomDB.all.filter(i => i.isCanonical);
        }
        return window.IdiomDB.all;
    }

    function runSearch() {
        if (!window.IdiomDB.primaryLoaded) return;

        const pool = getActiveSourcePool();
        let hasCondition = false;
        let filtered = [];
        let highlightIndices = [];
        let highlightKw = '';

        if (state.mode === 'position') {
            const chars = mainInputs.map(i => i.value.trim().slice(0, 1));
            hasCondition = chars.some(Boolean);
            if (hasCondition) {
                chars.forEach((c, idx) => { if (c) highlightIndices.push(idx); });
                filtered = pool.filter(item =>
                    chars.every((c, idx) => !c || item.word[idx] === c)
                );
            }
        } else if (state.mode === 'keyword') {
            const kw = keywordInput.value.trim();
            hasCondition = kw.length > 0;
            if (hasCondition) {
                highlightKw = kw;
                const scopeEl = document.querySelector('input[name="kwScope"]:checked');
                const scope = scopeEl ? scopeEl.value : 'all';
                const terms = kw.split(/\s+/).filter(Boolean);

                filtered = pool.filter(item => {
                    return terms.every(term => {
                        if (scope === 'word') return item.word.includes(term);
                        if (scope === 'meaning') {
                            return item.definition.includes(term) ||
                                item.usageNote.includes(term) ||
                                item.usageCategory.includes(term);
                        }
                        return item.word.includes(term) ||
                            item.definition.includes(term) ||
                            item.origin.includes(term) ||
                            item.source.includes(term) ||
                            item.usageCategory.includes(term) ||
                            item.usageNote.includes(term);
                    });
                });

                // 字面完全包含者排序更靠前
                filtered.sort((a, b) => {
                    const aHit = a.word.includes(kw) ? 1 : 0;
                    const bHit = b.word.includes(kw) ? 1 : 0;
                    if (aHit !== bHit) return bHit - aHit;
                    return Number(b.isCanonical) - Number(a.isCanonical);
                });
            }
        } else if (state.mode === 'pattern') {
            const pat = state.activePattern;
            const subChar = patternCharFilter.value.trim();
            hasCondition = Boolean(pat);
            if (hasCondition) {
                highlightKw = subChar;
                filtered = pool.filter(item => {
                    if (!window.IdiomDB.matchPattern(item.word, pat)) return false;
                    if (subChar && !item.word.includes(subChar)) return false;
                    return true;
                });
            }
        }

        state.filtered = filtered;
        state.shownCount = 0;
        state._hlIndices = highlightIndices;
        state._hlKw = highlightKw;

        if (!hasCondition) {
            statisticsText.textContent = '';
            dailyShowcase.style.display = 'block';
            resultsSection.style.display = 'none';
            emptyState.style.display = 'none';
            return;
        }

        dailyShowcase.style.display = 'none';

        if (filtered.length === 0) {
            statisticsText.textContent = '0 筆';
            resultsSection.style.display = 'none';
            emptyState.style.display = 'block';
            return;
        }

        statisticsText.textContent = `${filtered.length.toLocaleString()} 筆`;
        emptyState.style.display = 'none';
        resultsSection.style.display = 'block';
        resultsCards.innerHTML = '';
        resultsTableBody.innerHTML = '';
        renderNextBatch();
    }

    function renderNextBatch() {
        const nextSlice = state.filtered.slice(state.shownCount, state.shownCount + PAGE_SIZE);
        const hlIndices = state._hlIndices || [];
        const hlKw = state._hlKw || '';

        const cardFrag = document.createDocumentFragment();
        const rowFrag = document.createDocumentFragment();

        nextSlice.forEach(item => {
            const wordHTML = formatHighlightWord(item.word, hlIndices, hlKw);
            const canonicalBadge = item.isCanonical ? '<span class="seal-mini" title="收錄於教育部《成語典》，含典故與注音">典</span>' : '';
            const shortZhuyin = item.zhuyin ? item.zhuyin.split(/[（(]/)[0].trim() : '';

            // 卡片
            const card = document.createElement('article');
            card.className = 'idiom-card';
            card.innerHTML = `
                <div class="idiom-card-head">
                    <div>
                        <div class="idiom-card-title-wrap">
                            <span class="idiom-card-word">${wordHTML}</span>
                            ${canonicalBadge}
                        </div>
                        ${shortZhuyin ? `<span class="idiom-card-zhuyin">${escapeHTML(shortZhuyin)}</span>` : ''}
                    </div>
                </div>
                <p class="idiom-card-def">${escapeHTML(item.shortDef)}</p>
                <div class="idiom-card-foot">
                    <span class="card-source-tag">${item.source ? escapeHTML(item.source) : '教育部國語辭典'}</span>
                    <div class="card-mini-actions">
                        <button type="button" class="card-mini-btn" data-share-word="${escapeHTML(item.word)}">分享</button>
                        <button type="button" class="card-mini-btn" data-chain-char="${escapeHTML(item.word[3])}">接龍</button>
                        <button type="button" class="card-mini-btn" data-detail-word="${escapeHTML(item.word)}">詳解</button>
                    </div>
                </div>
            `;

            card.addEventListener('click', (e) => {
                const shareBtn = e.target.closest('[data-share-word]');
                if (shareBtn) {
                    e.stopPropagation();
                    copyShareLink(item.word);
                    return;
                }
                const chainBtn = e.target.closest('[data-chain-char]');
                if (chainBtn) {
                    e.stopPropagation();
                    chainFromChar(item.word[3]);
                    return;
                }
                openDetailModal(item);
            });
            cardFrag.appendChild(card);

            // 表格列
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>
                    <button type="button" class="table-word-btn">${wordHTML}</button>
                    ${canonicalBadge}
                    ${shortZhuyin ? `<div class="idiom-card-zhuyin">${escapeHTML(shortZhuyin)}</div>` : ''}
                </td>
                <td class="table-def">${escapeHTML(item.shortDef)}</td>
                <td>
                    <div style="display:flex; gap:6px; align-items:center;">
                        <button type="button" class="card-mini-btn" data-share-word="${escapeHTML(item.word)}">分享</button>
                        <button type="button" class="card-mini-btn" data-chain-char="${escapeHTML(item.word[3])}">接龍</button>
                    </div>
                </td>
            `;
            tr.querySelector('.table-word-btn').addEventListener('click', () => openDetailModal(item));
            tr.querySelector('[data-share-word]').addEventListener('click', () => copyShareLink(item.word));
            tr.querySelector('[data-chain-char]').addEventListener('click', () => chainFromChar(item.word[3]));
            rowFrag.appendChild(tr);
        });

        resultsCards.appendChild(cardFrag);
        resultsTableBody.appendChild(rowFrag);
        state.shownCount += nextSlice.length;

        const remaining = state.filtered.length - state.shownCount;
        if (remaining > 0) {
            paginationBar.style.display = 'block';
            btnLoadMore.textContent = `展開更多詞彙（尚餘 ${remaining.toLocaleString()} 筆）`;
        } else {
            paginationBar.style.display = 'none';
        }

        applyViewMode();
    }

    function applyViewMode() {
        const isCards = state.view === 'cards';
        resultsCards.style.display = isCards ? 'grid' : 'none';
        resultsTableWrap.style.display = isCards ? 'none' : 'block';
        document.querySelectorAll('.view-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.view === state.view);
        });
    }

    // ---------------- 成語詳解彈窗 ----------------
    function openDetailModal(item) {
        if (!item) return;
        state.currentDetail = item;
        syncUrlWord(item.word);

        document.getElementById('detailWordTitle').textContent = item.word;
        const phoneticParts = [];
        if (item.zhuyin) phoneticParts.push(item.zhuyin);
        if (item.pinyin) phoneticParts.push(item.pinyin);
        document.getElementById('detailPhonetic').textContent = phoneticParts.join('  ｜  ');

        const body = document.getElementById('detailModalBody');
        let html = '';

        // 標籤列
        const tags = [];
        if (item.isCanonical) tags.push(`<span class="meta-pill gold">教育部《成語典》精選</span>`);
        if (item.source) tags.push(`<span class="meta-pill">典源：${escapeHTML(item.source)}</span>`);
        if (item.usageCategory) tags.push(`<span class="meta-pill">${escapeHTML(item.usageCategory)}</span>`);
        if (tags.length > 0) {
            html += `<div class="detail-meta-tags">${tags.join('')}</div>`;
        }

        // 完整釋義
        html += `
            <div class="detail-section-block">
                <h3>詞彙釋義</h3>
                <p style="margin:0; white-space:pre-line;">${escapeHTML(item.definition || '暫無釋義。')}</p>
            </div>
        `;

        // 用法說明
        if (item.usageNote) {
            html += `
                <div class="detail-section-block">
                    <h3>語意與用法</h3>
                    <p style="margin:0; white-space:pre-line;">${escapeHTML(item.usageNote)}</p>
                </div>
            `;
        }

        // 典故說明
        if (item.origin) {
            html += `
                <div class="detail-section-block">
                    <h3>典故說明</h3>
                    <p style="margin:0; white-space:pre-line; text-align:justify;">${escapeHTML(item.origin)}</p>
                </div>
            `;
        }

        // 例句
        if (item.examples && item.examples.length > 0) {
            html += `
                <div class="detail-section-block">
                    <h3>實用例句</h3>
                    <ul class="example-list">
                        ${item.examples.map(ex => `<li>${escapeHTML(ex)}</li>`).join('')}
                    </ul>
                </div>
            `;
        }

        // 近義詞 / 反義詞
        if ((item.synonyms && item.synonyms.length) || (item.antonyms && item.antonyms.length)) {
            html += `<div class="detail-section-block"><h3>近義與反義</h3>`;
            if (item.synonyms && item.synonyms.length) {
                html += `<div style="margin-bottom:8px;"><strong style="color:var(--celadon);">近義：</strong><div class="related-chips">
                    ${item.synonyms.map(w => `<button type="button" class="related-chip" data-jump-word="${escapeHTML(w)}">${escapeHTML(w)}</button>`).join('')}
                </div></div>`;
            }
            if (item.antonyms && item.antonyms.length) {
                html += `<div><strong style="color:var(--cinnabar);">反義：</strong><div class="related-chips">
                    ${item.antonyms.map(w => `<button type="button" class="related-chip" data-jump-word="${escapeHTML(w)}">${escapeHTML(w)}</button>`).join('')}
                </div></div>`;
            }
            html += `</div>`;
        }

        body.innerHTML = html;

        // 點擊近/反義詞跳轉
        body.querySelectorAll('[data-jump-word]').forEach(chip => {
            chip.addEventListener('click', () => {
                const targetWord = chip.dataset.jumpWord;
                const found = window.IdiomDB.byWord.get(targetWord);
                if (found) {
                    openDetailModal(found);
                } else {
                    closeModal('detailModal');
                    keywordInput.value = targetWord;
                    setMode('keyword');
                }
            });
        });

        const tailChar = item.word[3];
        document.getElementById('detailChainBtn').textContent = `以「${tailChar}」字接龍`;
        document.getElementById('detailMoeLink').href = item.isCanonical
            ? `https://dict.idioms.moe.edu.tw/idiomList.jsp?idiom=${encodeURIComponent(item.word)}`
            : `https://dict.revised.moe.edu.tw/search.jsp?md=1&word=${encodeURIComponent(item.word)}`;

        openModal('detailModal');
    }

    // ---------------- 事件綁定 ----------------
    // 分頁切換
    document.querySelectorAll('.mode-tab').forEach(tab => {
        tab.addEventListener('click', () => setMode(tab.dataset.mode));
    });

    // 四格米字格（完整支援中文輸入法組字）
    mainInputs.forEach((input, idx) => {
        let isComposing = false;
        input.addEventListener('compositionstart', () => { isComposing = true; });
        input.addEventListener('compositionend', (e) => {
            isComposing = false;
            handleMainInput(idx, e.target.value, e.target, true);
        });
        input.addEventListener('input', (e) => {
            if (isComposing) return;
            handleMainInput(idx, e.target.value, e.target, true);
        });
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Backspace' && !input.value && mainInputs[idx - 1]) {
                mainInputs[idx - 1].focus();
            }
            if (e.key === 'ArrowLeft' && mainInputs[idx - 1]) mainInputs[idx - 1].focus();
            if (e.key === 'ArrowRight' && mainInputs[idx + 1]) mainInputs[idx + 1].focus();
        });
    });

    function handleMainInput(idx, rawVal, sourceEl, autoNext) {
        const ch = rawVal.trim().slice(0, 1);
        if (sourceEl.value !== ch) sourceEl.value = ch;
        document.querySelectorAll(`[data-index="${idx}"]`).forEach(el => {
            if (el !== sourceEl) el.value = ch;
        });
        if (autoNext && ch && mainInputs[idx + 1]) {
            mainInputs[idx + 1].focus();
        }
        runSearch();
    }

    // 定字工具列按鈕
    document.getElementById('btnClearPos').addEventListener('click', window.clearPositionInputs);

    document.getElementById('btnShiftChain').addEventListener('click', () => {
        const vals = mainInputs.map(i => i.value.trim());
        const lastChar = vals[3] || vals[2] || vals[1] || vals[0];
        if (!lastChar) {
            window.showInkToast('請先於米字格輸入欲接龍之文字');
            return;
        }
        setPositionValues([lastChar, '', '', '']);
        window.showInkToast(`已將「${lastChar}」移至首格`);
    });

    document.getElementById('btnRandomChar').addEventListener('click', () => {
        const ch = POETIC_CHARS[Math.floor(Math.random() * POETIC_CHARS.length)];
        const pos = Math.random() < 0.7 ? 0 : Math.floor(Math.random() * 4);
        const arr = ['', '', '', ''];
        arr[pos] = ch;
        setPositionValues(arr);
    });

    // 快捷範例 chips
    document.querySelectorAll('[data-pos]').forEach(btn => {
        btn.addEventListener('click', () => {
            setPositionValues(btn.dataset.pos.split(','));
        });
    });

    document.querySelectorAll('[data-kw]').forEach(btn => {
        btn.addEventListener('click', () => {
            keywordInput.value = btn.dataset.kw;
            setMode('keyword');
        });
    });

    // 關鍵字防抖搜尋
    let kwDebounce = null;
    keywordInput.addEventListener('input', () => {
        clearTimeout(kwDebounce);
        kwDebounce = setTimeout(runSearch, 180);
    });

    document.getElementById('btnClearKeyword').addEventListener('click', () => {
        keywordInput.value = '';
        runSearch();
        keywordInput.focus();
    });

    document.querySelectorAll('input[name="kwScope"]').forEach(r => {
        r.addEventListener('change', runSearch);
    });

    // 結構篩選
    document.querySelectorAll('.pattern-card').forEach(card => {
        card.addEventListener('click', () => {
            const pat = card.dataset.pattern;
            state.activePattern = state.activePattern === pat ? '' : pat;
            document.querySelectorAll('.pattern-card').forEach(c => {
                c.classList.toggle('active', c.dataset.pattern === state.activePattern);
            });
            runSearch();
        });
    });

    patternCharFilter.addEventListener('input', () => {
        clearTimeout(kwDebounce);
        kwDebounce = setTimeout(runSearch, 180);
    });

    // 來源與檢視切換
    canonicalOnlyCheckbox.addEventListener('change', (e) => {
        state.canonicalOnly = e.target.checked;
        runSearch();
    });

    document.querySelectorAll('.view-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            state.view = btn.dataset.view;
            applyViewMode();
        });
    });

    btnLoadMore.addEventListener('click', renderNextBatch);

    // 每日一語互動
    document.getElementById('btnNextDaily').addEventListener('click', () => {
        state.dailyOffset += 1;
        renderDailyIdiom();
    });
    document.getElementById('btnDailyDetail').addEventListener('click', () => {
        if (state.currentDaily) openDetailModal(state.currentDaily);
    });
    document.getElementById('btnDailyChain').addEventListener('click', () => {
        if (state.currentDaily) chainFromChar(state.currentDaily.word[3]);
    });

    // 詳解彈窗按鈕
    document.getElementById('detailShareBtn').addEventListener('click', () => {
        if (state.currentDetail) copyShareLink(state.currentDetail.word);
    });
    document.getElementById('detailCopyBtn').addEventListener('click', async () => {
        const item = state.currentDetail;
        if (!item) return;
        const text = `【${item.word}】${item.zhuyin ? `（${item.zhuyin.split(/[（(]/)[0].trim()}）` : ''}\n釋義：${item.definition}${item.source ? `\n典源：${item.source}` : ''}`;
        const ok = await copyToClipboard(text);
        window.showInkToast(ok ? '已複製成語與釋義至剪貼簿' : '瀏覽器不支援自動複製，請手動選取');
    });
    document.getElementById('detailChainBtn').addEventListener('click', () => {
        if (state.currentDetail) chainFromChar(state.currentDetail.word[3]);
    });

    // 綁定彈窗開關
    bindModal('detailModal', 'closeDetailModal');
    bindModal('tutorialModal', 'closeTutorial', ['showTutorial', 'footerTutorial']);
    bindModal('instructionModal', 'closeModal', ['showInstructions', 'footerInstructions']);

    function tryOpenSharedWord(isFinalCheck = false) {
        if (!state.pendingShareWord) return;
        const found = window.IdiomDB.byWord.get(state.pendingShareWord);
        if (found) {
            state.pendingShareWord = '';
            openDetailModal(found);
        } else if (isFinalCheck) {
            const w = state.pendingShareWord;
            state.pendingShareWord = '';
            window.showInkToast(`典籍查無「${w}」`);
        }
    }

    // ---------------- 初始化載入資料庫 ----------------
    (async function init() {
        try {
            await window.IdiomDB.loadPrimary((percent) => {
                progressText.textContent = `${percent}%`;
                if (percent >= 99) statusText.textContent = '正在整編詞卷索引...';
            });

            statusText.textContent = '書卷已展！';
            dbStatusBadge.textContent = `· ${window.IdiomDB.all.length.toLocaleString()} 詞`;

            mainInputs.forEach(inp => { inp.disabled = false; });
            keywordInput.disabled = false;

            renderDailyIdiom();
            tryOpenSharedWord(false);

            setTimeout(() => {
                overlay.classList.add('hidden');
                mainContainer.classList.add('loaded');
            }, 260);

            // 背景載入《成語典》豐富典故、注音與近反義詞
            window.IdiomDB.loadRichInBackground((db) => {
                dbStatusBadge.textContent = `· 共 ${db.all.length.toLocaleString()} 詞`;
                renderDailyIdiom();
                // 若使用者透過分享連結進入、或已展開該成語詳解，立即更新為完整典故內容
                if (state.pendingShareWord) {
                    tryOpenSharedWord(true);
                } else if (state.currentDetail) {
                    const refreshed = db.byWord.get(state.currentDetail.word);
                    if (refreshed) openDetailModal(refreshed);
                }
                // 若使用者已輸入搜尋條件，即時補上「典」標記與注音
                if (resultsSection.style.display !== 'none') {
                    runSearch();
                }
            });
        } catch (err) {
            console.error(err);
            statusText.textContent = '典籍載入失敗，請重新整理頁面。';
            progressText.textContent = '';
            dbStatusBadge.textContent = '資料載入異常';
        }
    })();
});
