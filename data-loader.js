/* =========================================================
   墨韻詞林 · 共用成語典籍資料庫載入器 (data-loader.js)
   - 主資料：dict_revised_2015_20240927.json（35,629 筆四字詞彙）
   - 典故增強：database.json（5,450 筆教育部《成語典》注音、典故、例句、近反義）
   - 優先讀取同站點相對路徑，失敗時自動回退至遠端備援站點
========================================================= */

(function (global) {
    const PRIMARY_URLS = [
        './dict_revised_2015_20240927.json',
        'https://idiom.strolltimes.com/dict_revised_2015_20240927.json'
    ];
    const RICH_URLS = [
        './database.json',
        'https://idiom.strolltimes.com/database.json'
    ];

    const NUMBER_REGEX = /[一二三四五六七八九十百千萬億兩半]/;
    const NATURE_REGEX = /[風花雪月山水雲雨日星春夏秋冬草木竹松梅蘭菊荷海江河湖]/;
    const ALIAS_DEF_REGEX = /^(?:義參|見|即|猶|同|亦作|或作)[「『]/;

    function cleanText(str) {
        if (!str || typeof str !== 'string') return '';
        return str
            .replace(/<[^>]*>/g, '')
            .replace(/[#＃](語[本出])/g, '$1')
            .replace(/\r\n/g, '\n')
            .trim();
    }

    function shortDefinition(str, maxLen = 110) {
        const cleaned = cleanText(str);
        if (!cleaned) return '暫無釋義。';
        const firstLine = cleaned.split('\n').map(s => s.trim()).find(Boolean) || cleaned;
        return firstLine.length > maxLen ? firstLine.slice(0, maxLen) + '…' : firstLine;
    }

    function parseSplitList(str) {
        if (!str || typeof str !== 'string') return [];
        return str
            .split(/[,，、;\n]+/)
            .map(s => s.trim())
            .filter(Boolean);
    }

    function extractFourZhuyin(zhuyinStr) {
        if (!zhuyinStr || typeof zhuyinStr !== 'string') return [];
        // 移除（變）、（又音）等括號後面的變讀
        const mainPart = zhuyinStr.split(/[（(]/)[0].trim();
        const tokens = mainPart.split(/[\s\u3000]+/).map(t => t.trim()).filter(Boolean);
        return tokens.length === 4 ? tokens : [];
    }

    function matchPattern(word, pattern) {
        if (!word || word.length !== 4) return false;
        const [a, b, c, d] = word;
        switch (pattern) {
            case 'AABB': return a === b && c === d && a !== c;
            case 'ABAC': return a === c && b !== d && a !== b;
            case 'AABC': return a === b && b !== c && c !== d && a !== d;
            case 'ABCC': return c === d && a !== b && b !== c;
            case 'ABCB': return b === d && a !== c && a !== b;
            case 'ABCA': return a === d && b !== c && a !== b;
            case 'NUMBER': return NUMBER_REGEX.test(word);
            case 'NATURE': return NATURE_REGEX.test(word);
            default: return true;
        }
    }

    async function fetchWithFallback(urls, onProgress) {
        let lastErr;
        for (const url of urls) {
            try {
                const res = await fetch(url);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);

                if (onProgress && res.body && res.body.getReader) {
                    const total = parseInt(res.headers.get('content-length') || '0', 10);
                    const reader = res.body.getReader();
                    const chunks = [];
                    let loaded = 0;

                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        chunks.push(value);
                        loaded += value.length;
                        if (total > 0) {
                            onProgress(Math.min(99, Math.round((loaded / total) * 100)));
                        }
                    }

                    const merged = new Uint8Array(loaded);
                    let pos = 0;
                    for (const chunk of chunks) {
                        merged.set(chunk, pos);
                        pos += chunk.length;
                    }
                    onProgress(100);
                    const text = new TextDecoder('utf-8').decode(merged);
                    return JSON.parse(text);
                }

                return await res.json();
            } catch (err) {
                lastErr = err;
            }
        }
        throw lastErr || new Error('資料載入失敗');
    }

    const IdiomDB = {
        all: [],              // 全部四字詞彙（含合併後成語典）
        canonical: [],        // 教育部《成語典》全部四字成語
        canonicalMain: [],    // 精選核心經典成語（含典故與例句、排除異體參見條目）
        byWord: new Map(),    // word -> entry
        byFirstChar: new Map(), // char -> entry[]
        charToZhuyin: new Map(), // char -> Set<syllable>
        zhuyinToChars: new Map(), // syllable -> Set<char>
        byFirstZhuyin: new Map(), // syllable -> entry[]
        primaryLoaded: false,
        richLoaded: false,
        _primaryPromise: null,
        _richPromise: null,
        _richCallbacks: [],

        _indexEntry(entry) {
            this.byWord.set(entry.word, entry);
            const first = entry.word[0];
            if (!this.byFirstChar.has(first)) this.byFirstChar.set(first, []);
            this.byFirstChar.get(first).push(entry);
        },

        _indexZhuyin(entry) {
            if (!entry.charZhuyin || entry.charZhuyin.length !== 4) return;
            for (let i = 0; i < 4; i++) {
                const ch = entry.word[i];
                const zy = entry.charZhuyin[i];
                if (!this.charToZhuyin.has(ch)) this.charToZhuyin.set(ch, new Set());
                this.charToZhuyin.get(ch).add(zy);
                if (!this.zhuyinToChars.has(zy)) this.zhuyinToChars.set(zy, new Set());
                this.zhuyinToChars.get(zy).add(ch);
            }
            const firstZy = entry.charZhuyin[0];
            if (!this.byFirstZhuyin.has(firstZy)) this.byFirstZhuyin.set(firstZy, []);
            this.byFirstZhuyin.get(firstZy).push(entry);
        },

        async loadPrimary(onProgress) {
            if (this.primaryLoaded) {
                if (onProgress) onProgress(100);
                return this.all;
            }
            if (this._primaryPromise) return this._primaryPromise;

            this._primaryPromise = (async () => {
                const raw = await fetchWithFallback(PRIMARY_URLS, onProgress);
                this.all = [];
                this.byWord.clear();
                this.byFirstChar.clear();

                for (const row of raw) {
                    const word = (row['字詞名'] || '').trim();
                    if (word.length !== 4) continue;
                    if (this.byWord.has(word)) continue;

                    const def = cleanText(row['釋義'] || '');
                    const entry = {
                        word,
                        definition: def,
                        shortDef: shortDefinition(def),
                        isCanonical: false,
                        isMainIdiom: false,
                        zhuyin: '',
                        pinyin: '',
                        source: '',
                        origin: '',
                        usageNote: '',
                        usageCategory: '',
                        examples: [],
                        synonyms: [],
                        antonyms: [],
                        charZhuyin: []
                    };
                    this.all.push(entry);
                    this._indexEntry(entry);
                }

                this.primaryLoaded = true;
                return this.all;
            })();

            return this._primaryPromise;
        },

        loadRichInBackground(onReady) {
            if (typeof onReady === 'function') {
                if (this.richLoaded) {
                    onReady(this);
                } else {
                    this._richCallbacks.push(onReady);
                }
            }
            if (this._richPromise) return this._richPromise;

            this._richPromise = (async () => {
                try {
                    // 確保主庫載入完成再合併
                    await this.loadPrimary();
                    const richRaw = await fetchWithFallback(RICH_URLS);
                    this.canonical = [];
                    this.canonicalMain = [];
                    this.charToZhuyin.clear();
                    this.zhuyinToChars.clear();
                    this.byFirstZhuyin.clear();

                    for (const row of richRaw) {
                        const word = (row['成語'] || '').trim();
                        if (word.length !== 4) continue;

                        const zhuyin = cleanText(row['注音'] || '');
                        const charZhuyin = extractFourZhuyin(zhuyin);
                        const def = cleanText(row['釋義'] || '');
                        const source = cleanText((row['典源文獻名稱'] || '').replace(/[#＃※]+/g, '').replace(/\*\d+\*/g, ''));
                        const origin = cleanText(row['典故說明'] || '');
                        const usageNote = cleanText(row['用法-語意說明'] || '').replace(/\s*&\s*/g, '\n');
                        const usageCategory = cleanText(row['用法-使用類別'] || '').replace(/\s*&\s*/g, '　');
                        const examples = cleanText(row['用法-例句'] || '')
                            .split('\n')
                            .map(s => s.trim())
                            .filter(Boolean)
                            .slice(0, 5);
                        const synonyms = parseSplitList(row['近義-同']);
                        const antonyms = parseSplitList(row['近義-反']);

                        let entry = this.byWord.get(word);
                        if (entry) {
                            entry.isCanonical = true;
                            if (def) {
                                entry.definition = def;
                                entry.shortDef = shortDefinition(def);
                            }
                            entry.zhuyin = zhuyin;
                            entry.pinyin = cleanText(row['漢語拼音'] || '');
                            entry.source = source;
                            entry.origin = origin;
                            entry.usageNote = usageNote;
                            entry.usageCategory = usageCategory;
                            entry.examples = examples;
                            entry.synonyms = synonyms;
                            entry.antonyms = antonyms;
                            entry.charZhuyin = charZhuyin;
                        } else {
                            entry = {
                                word,
                                definition: def,
                                shortDef: shortDefinition(def),
                                isCanonical: true,
                                zhuyin,
                                pinyin: cleanText(row['漢語拼音'] || ''),
                                source,
                                origin,
                                usageNote,
                                usageCategory,
                                examples,
                                synonyms,
                                antonyms,
                                charZhuyin
                            };
                            this.all.push(entry);
                            this._indexEntry(entry);
                        }

                        const isMain = Boolean(origin && examples.length > 0 && def && !ALIAS_DEF_REGEX.test(def));
                        entry.isMainIdiom = isMain;
                        this.canonical.push(entry);
                        if (isMain) this.canonicalMain.push(entry);
                        this._indexZhuyin(entry);
                    }

                    // 讓主詞庫裡「經典核心成語」與「成語典」條目排序更靠前（檢索體驗更實用）
                    const rankScore = (x) => (x.isMainIdiom ? 2 : x.isCanonical ? 1 : 0);
                    this.all.sort((a, b) => rankScore(b) - rankScore(a));
                    this.canonical.sort((a, b) => rankScore(b) - rankScore(a));

                    this.richLoaded = true;
                    this._richCallbacks.forEach(cb => {
                        try { cb(this); } catch (e) { console.error(e); }
                    });
                    this._richCallbacks = [];
                    document.dispatchEvent(new CustomEvent('idiomdb:rich-ready', { detail: this }));
                    return this;
                } catch (err) {
                    console.warn('成語典增強資料載入略過（將使用主辭典）：', err);
                    return null;
                }
            })();

            return this._richPromise;
        },

        // 依字或同音查找接龍候選
        findChainCandidates(prevWord, allowHomophone = false, usedSet = null) {
            if (!prevWord || prevWord.length !== 4) return [];
            const tailChar = prevWord[3];
            const resultMap = new Map();

            const exactList = this.byFirstChar.get(tailChar) || [];
            for (const item of exactList) {
                if (!usedSet || !usedSet.has(item.word)) {
                    resultMap.set(item.word, item);
                }
            }

            if (allowHomophone && this.richLoaded) {
                const tailEntry = this.byWord.get(prevWord);
                const tailSyllables = new Set();
                if (tailEntry && tailEntry.charZhuyin && tailEntry.charZhuyin[3]) {
                    tailSyllables.add(tailEntry.charZhuyin[3]);
                }
                const mapped = this.charToZhuyin.get(tailChar);
                if (mapped) mapped.forEach(s => tailSyllables.add(s));

                tailSyllables.forEach(syl => {
                    const list = this.byFirstZhuyin.get(syl) || [];
                    for (const item of list) {
                        if (!usedSet || !usedSet.has(item.word)) {
                            resultMap.set(item.word, item);
                        }
                    }
                    const sameSoundChars = this.zhuyinToChars.get(syl);
                    if (sameSoundChars) {
                        sameSoundChars.forEach(ch => {
                            const charList = this.byFirstChar.get(ch) || [];
                            for (const item of charList) {
                                if (!usedSet || !usedSet.has(item.word)) {
                                    resultMap.set(item.word, item);
                                }
                            }
                        });
                    }
                });
            }

            const arr = Array.from(resultMap.values());
            arr.sort((a, b) => Number(b.isCanonical) - Number(a.isCanonical));
            return arr;
        },

        // 每日一語（依日期決定，也可透過 offset 隨機賞析）
        getDailyIdiom(offset = 0) {
            const pool = this.canonicalMain.length > 0
                ? this.canonicalMain
                : (this.canonical.length > 0
                    ? this.canonical.filter(i => i.origin && i.definition && i.zhuyin)
                    : this.all.filter(i => i.definition && i.definition.length > 25));
            if (pool.length === 0) return null;
            const now = new Date();
            const daySeed = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
            const idx = Math.abs((daySeed * 2654435761 + offset * 97) % pool.length);
            return pool[idx];
        },

        matchPattern,
        cleanText,
        shortDefinition
    };

    // 共用浮動墨韻提示
    let toastTimer = null;
    function showToast(message) {
        let toast = document.getElementById('globalInkToast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'globalInkToast';
            toast.className = 'ink-toast';
            document.body.appendChild(toast);
        }
        toast.textContent = message;
        toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('show');
        }, 2300);
    }

    global.IdiomDB = IdiomDB;
    global.showInkToast = showToast;
})(window);
