/* =========================================================
   墨韻詞林 · 雅集遊藝館四款成語小遊戲 (game.js)
   1. 成語擂台挑戰賽（開放式填空闖關 + 防切窗開關 + 錦囊 + 宣紙卷軸）
   2. 飛花成語接龍（人機對弈 + 同字/同音雙模式）
   3. 觀義猜成語（四選一 / 填空）
   4. 字海尋珠拼盤（4×4 十六字盤尋詞）
========================================================= */

document.addEventListener('DOMContentLoaded', () => {
    const NAME_KEY = 'moyun_player_name_v2';

    let activeGame = null; // 'arena' | 'chain' | 'quiz' | 'puzzle'
    let lastEndPayload = null;
    let modalOnConfirm = null;

    // 玩家偏好設定
    const prefs = {
        chainRule: 'exact', // 'exact' | 'homophone'
        quizMode: 'choice'  // 'choice' | 'write'
    };

    // DOM
    const overlay = document.getElementById('loader-overlay');
    const loaderStatus = document.getElementById('loader-status');
    const progressPercent = document.getElementById('progress-percent');
    const playerNameInput = document.getElementById('player-name');

    // ---------------- 共用工具 ----------------
    function getPlayerName() {
        const val = playerNameInput.value.trim();
        if (val) {
            try { localStorage.setItem(NAME_KEY, val); } catch {}
            return val;
        }
        return '無名墨客';
    }

    try {
        const savedName = localStorage.getItem(NAME_KEY);
        if (savedName) playerNameInput.value = savedName;
    } catch {}

    function escapeHTML(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function switchScene(sceneId) {
        stopAllTimers();
        document.querySelectorAll('.scene').forEach(s => s.classList.remove('active'));
        const target = document.getElementById(sceneId);
        if (target) target.classList.add('active');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function stopAllTimers() {
        clearInterval(arena.timerInterval);
        arena.isGameActive = false;
        clearInterval(chain.timerInterval);
        chain.isActive = false;
    }

    function shuffle(arr) {
        const copy = [...arr];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    function getRichPool() {
        if (window.IdiomDB.canonicalMain && window.IdiomDB.canonicalMain.length >= 200) {
            return window.IdiomDB.canonicalMain;
        }
        if (window.IdiomDB.canonical.length >= 200) return window.IdiomDB.canonical;
        return window.IdiomDB.all;
    }

    // 綁定四格米字格（完整 IME 支援）
    function wireMizigeInputs(container, onEnter) {
        const inputs = Array.from(container.querySelectorAll('.mizige-input'));
        if (inputs[0]) setTimeout(() => inputs[0].focus(), 30);

        inputs.forEach((input, idx) => {
            let isComposing = false;
            input.addEventListener('compositionstart', () => { isComposing = true; });
            input.addEventListener('compositionend', () => {
                isComposing = false;
                const ch = input.value.trim().slice(0, 1);
                input.value = ch;
                if (ch && inputs[idx + 1]) inputs[idx + 1].focus();
            });
            input.addEventListener('input', () => {
                if (isComposing) return;
                const ch = input.value.trim().slice(0, 1);
                input.value = ch;
                if (ch && inputs[idx + 1]) inputs[idx + 1].focus();
            });
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Backspace' && !input.value && inputs[idx - 1]) {
                    inputs[idx - 1].focus();
                }
                if (e.key === 'ArrowLeft' && inputs[idx - 1]) inputs[idx - 1].focus();
                if (e.key === 'ArrowRight' && inputs[idx + 1]) inputs[idx + 1].focus();
                if (e.key === 'Enter' && typeof onEnter === 'function') {
                    e.preventDefault();
                    onEnter();
                }
            });
        });
    }

    // 共用解析彈窗
    function openExpModal(title, html, confirmText, onConfirm) {
        document.getElementById('modal-title').textContent = title;
        document.getElementById('exp-body').innerHTML = html;
        document.getElementById('expConfirmBtn').textContent = confirmText || '確定';
        modalOnConfirm = onConfirm || null;
        document.getElementById('modal-explanation').classList.add('open');
    }

    function closeExpModal(runCallback = false) {
        document.getElementById('modal-explanation').classList.remove('open');
        const cb = modalOnConfirm;
        modalOnConfirm = null;
        if (runCallback && typeof cb === 'function') cb();
    }

    document.getElementById('expCloseBtn').addEventListener('click', () => closeExpModal(true));
    document.getElementById('expConfirmBtn').addEventListener('click', () => closeExpModal(true));

    // 返回大廳
    document.querySelectorAll('[data-back-lobby]').forEach(btn => {
        btn.addEventListener('click', () => {
            closeExpModal(false);
            activeGame = null;
            switchScene('scene-lobby');
        });
    });

    // 規則切換按鈕
    document.querySelectorAll('[data-chain-rule]').forEach(btn => {
        btn.addEventListener('click', () => {
            prefs.chainRule = btn.dataset.chainRule;
            document.querySelectorAll('[data-chain-rule]').forEach(b => b.classList.toggle('active', b === btn));
        });
    });

    document.querySelectorAll('[data-quiz-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
            prefs.quizMode = btn.dataset.quizMode;
            document.querySelectorAll('[data-quiz-mode]').forEach(b => b.classList.toggle('active', b === btn));
        });
    });

    // =========================================================
    // 遊戲一：成語擂台挑戰賽（經典升級）
    // =========================================================
    const arena = {
        score: 0,
        hp: 3,
        clocks: 3,
        hints: 3,
        lastRestMilestone: 0,
        antiCheat: true,
        isGameActive: false,
        isTransitioning: false,
        clockUsedThisRound: false,
        hintUsedThisRound: false,
        timerInterval: null,
        endTime: 0,
        duration: 25000,
        startW: window.innerWidth,
        startH: window.innerHeight,
        history: {},
        current: null
    };

    function startArena() {
        if (!window.IdiomDB.primaryLoaded) return window.showInkToast('典籍尚在載入中...');
        activeGame = 'arena';
        arena.score = 0;
        arena.hp = 3;
        arena.clocks = 3;
        arena.hints = 3;
        arena.lastRestMilestone = 0;
        arena.history = {};
        arena.antiCheat = document.getElementById('opt-anticheat').checked;
        arena.startW = window.innerWidth;
        arena.startH = window.innerHeight;

        document.getElementById('arena-display-name').textContent = getPlayerName();
        document.getElementById('arenaAntiCheatBadge').textContent = arena.antiCheat ? '嚴格監考' : '輕鬆練習';
        updateArenaStats();
        switchScene('scene-arena');
        nextArenaQuestion();
    }

    function updateArenaStats() {
        document.getElementById('arena-score').textContent = arena.score;
        document.getElementById('arena-hp').textContent = `❤️ ×${arena.hp}`;
        document.getElementById('arena-clocks').textContent = `⏳×${arena.clocks}`;
        document.getElementById('arena-hints').textContent = `📜×${arena.hints}`;
    }

    function getArenaPatternCode() {
        return Array.from({ length: 4 }, (_, i) =>
            arena.current.holeIndices.includes(i) ? '_' : arena.current.baseWord[i]
        ).join('');
    }

    function nextArenaQuestion() {
        if (arena.hp <= 0) return finishArena();

        arena.isTransitioning = false;
        arena.isGameActive = true;
        arena.clockUsedThisRound = false;
        arena.hintUsedThisRound = false;

        document.getElementById('arena-msg').innerHTML = '';
        document.getElementById('arena-hint-box').style.display = 'none';
        document.getElementById('arena-submit-btn').disabled = false;
        document.getElementById('arena-clock-btn').disabled = arena.clocks <= 0;
        document.getElementById('arena-hint-btn').disabled = arena.hints <= 0;

        let minAnswers = 50, forceHoleCount = 3, randomRange = null, isExtreme = false;
        if (arena.score >= 40) { minAnswers = 1; randomRange = [1, 2, 3]; isExtreme = true; }
        else if (arena.score >= 30) { minAnswers = 10; randomRange = [2, 3]; }
        else if (arena.score >= 20) { minAnswers = 20; forceHoleCount = 3; }
        else if (arena.score >= 10) { minAnswers = 30; forceHoleCount = 3; }

        const all = window.IdiomDB.all;
        let best = null;
        let attempts = 2400;

        while (attempts--) {
            const target = all[Math.floor(Math.random() * all.length)];
            const word = target.word;
            const numHoles = randomRange ? randomRange[Math.floor(Math.random() * randomRange.length)] : forceHoleCount;
            const hIndices = shuffle([0, 1, 2, 3]).slice(0, numHoles).sort((a, b) => a - b);

            const matches = all.filter(item => {
                for (let j = 0; j < 4; j++) {
                    if (!hIndices.includes(j) && item.word[j] !== word[j]) return false;
                }
                return true;
            });

            if (matches.length >= minAnswers) {
                best = { baseWord: word, holeIndices: hIndices, validAnswers: matches };
                break;
            }
            if (!best || matches.length > best.validAnswers.length) {
                if (hIndices.length === numHoles) {
                    best = { baseWord: word, holeIndices: hIndices, validAnswers: matches };
                }
            }
        }

        arena.current = best;
        const potentialCount = best.validAnswers.length;
        const revealCount = 4 - best.holeIndices.length;
        document.getElementById('arena-potential-count').textContent = isExtreme
            ? `極限挑戰：此組合共有 ${potentialCount} 種可能解（提示 ${revealCount} 字）`
            : `此組合共有 ${potentialCount} 種可能成語`;

        const grid = document.getElementById('arena-grid');
        grid.innerHTML = '';
        for (let i = 0; i < 4; i++) {
            const tile = document.createElement('div');
            if (best.holeIndices.includes(i)) {
                tile.className = 'char-tile is-input-wrap';
                tile.innerHTML = `<input type="text" id="arena-ans-${i}" class="mizige-input" maxlength="1" autocomplete="off" aria-label="第${i + 1}字">`;
            } else {
                tile.className = 'char-tile';
                tile.textContent = best.baseWord[i];
            }
            grid.appendChild(tile);
        }
        wireMizigeInputs(grid, submitArenaAnswer);

        arena.duration = 15000 + best.holeIndices.length * 5000;
        arena.endTime = Date.now() + arena.duration;
        clearInterval(arena.timerInterval);
        arena.timerInterval = setInterval(() => {
            const remain = Math.max(0, arena.endTime - Date.now());
            const pct = Math.min(100, (remain / arena.duration) * 100);
            document.getElementById('arena-timer-bar').style.width = `${pct}%`;
            if (remain <= 0) {
                clearInterval(arena.timerInterval);
                handleArenaWrong('⌛ 漏刻已盡，時間到！');
            }
        }, 60);
    }

    function submitArenaAnswer() {
        if (!arena.isGameActive || arena.isTransitioning) return;
        let attempt = '';
        for (let i = 0; i < 4; i++) {
            if (arena.current.holeIndices.includes(i)) {
                const val = (document.getElementById(`arena-ans-${i}`).value || '').trim();
                if (!val) {
                    document.getElementById('arena-msg').innerHTML = `<span style="color:var(--gold)">請先填滿所有空白字格</span>`;
                    return;
                }
                attempt += val;
            } else {
                attempt += arena.current.baseWord[i];
            }
        }

        const found = window.IdiomDB.byWord.get(attempt);
        if (found) {
            const pattern = getArenaPatternCode();
            if (arena.history[pattern] && arena.history[pattern].has(found.word)) {
                document.getElementById('arena-msg').innerHTML = `<span style="color:var(--gold)">⚠️ 在此題型下，「${escapeHTML(found.word)}」已使用過！</span>`;
                return;
            }
            clearInterval(arena.timerInterval);
            arena.isTransitioning = true;
            arena.isGameActive = false;
            arena.score++;
            if (!arena.history[pattern]) arena.history[pattern] = new Set();
            arena.history[pattern].add(found.word);
            updateArenaStats();
            document.getElementById('arena-msg').innerHTML = `<span style="color:var(--celadon)">✨ 妙筆生花：${escapeHTML(found.word)}</span>`;
            showArenaExplanation(found, true);
        } else {
            handleArenaWrong(`✕ 典籍查無「${escapeHTML(attempt)}」`);
        }
    }

    function handleArenaWrong(reason) {
        if (arena.isTransitioning) return;
        clearInterval(arena.timerInterval);
        arena.isTransitioning = true;
        arena.isGameActive = false;
        arena.hp--;
        updateArenaStats();
        document.getElementById('arena-msg').innerHTML = `<span style="color:var(--cinnabar)">${reason}</span>`;
        showArenaExplanation(null, false);
    }

    function showArenaExplanation(userFound, isSuccess) {
        let list = [...arena.current.validAnswers];
        if (userFound) {
            list = [userFound, ...list.filter(a => a.word !== userFound.word)];
        }
        const html = list.slice(0, 12).map(item => `
            <div class="idiom-exp-item">
                <div class="idiom-exp-title">【${escapeHTML(item.word)}】${item.zhuyin ? `<small style="color:var(--celadon); font-weight:400; letter-spacing:0;"> ${escapeHTML(item.zhuyin.split(/[（(]/)[0])}</small>` : ''}</div>
                <div class="idiom-exp-def">${escapeHTML(item.shortDef)}</div>
            </div>
        `).join('');

        openExpModal(
            isSuccess ? '✨ 答題正確 · 詞林解鎖' : '💡 惜敗一著 · 參考解答',
            html,
            arena.hp <= 0 ? '查看成就榜' : '繼續挑戰',
            () => {
                if (arena.hp <= 0) {
                    finishArena();
                } else if (arena.score > 0 && arena.score % 10 === 0 && arena.score !== arena.lastRestMilestone) {
                    arena.lastRestMilestone = arena.score;
                    document.getElementById('rest-milestone').textContent = arena.score;
                    switchScene('scene-rest');
                } else {
                    nextArenaQuestion();
                }
            }
        );
    }

    function finishArena() {
        showEndCanvas({
            gameKey: 'arena',
            banner: '成語擂台成就榜',
            metricLabel: '累積勝場',
            score: arena.score,
            unit: '關',
            rank: getArenaRank(arena.score),
            extra: arena.antiCheat ? '嚴格監考模式' : '自由練習模式',
            replay: startArena
        });
    }

    function getArenaRank(s) {
        if (s >= 50) return { title: '【筆落驚風雨】', desc: '登峰造極，曠古絕倫' };
        if (s >= 40) return { title: '【才高八斗】', desc: '驚才絕豔，翰林名宿' };
        if (s >= 30) return { title: '【胸藏錦繡】', desc: '博古通今，學富五車' };
        if (s >= 20) return { title: '【斐然成章】', desc: '辭藻清麗，才氣初展' };
        if (s >= 10) return { title: '【略通文墨】', desc: '筆耕不輟，漸入佳境' };
        return { title: '【尋章摘句】', desc: '字海浮沈，猶需砥礪' };
    }

    // 擂台防切窗監考
    const triggerAntiCheat = (msg) => {
        if (activeGame === 'arena' && arena.antiCheat && arena.isGameActive && !arena.isTransitioning) {
            handleArenaWrong(msg);
        }
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) triggerAntiCheat('🚫 離開畫面！此題作廢。'); });
    window.addEventListener('blur', () => { triggerAntiCheat('🚫 視窗失去焦點！此題作廢。'); });
    window.addEventListener('resize', () => {
        if (activeGame === 'arena' && arena.antiCheat &&
            (Math.abs(window.innerWidth - arena.startW) > 100 || Math.abs(window.innerHeight - arena.startH) > 100)) {
            triggerAntiCheat('🚫 視窗尺寸大幅變動！此題作廢。');
        }
    });

    document.getElementById('startArenaBtn').addEventListener('click', startArena);
    document.getElementById('arena-submit-btn').addEventListener('click', submitArenaAnswer);
    document.getElementById('arena-clock-btn').addEventListener('click', () => {
        if (!arena.isGameActive || arena.clocks <= 0 || arena.clockUsedThisRound) return;
        arena.clocks--;
        arena.clockUsedThisRound = true;
        arena.endTime += 15000;
        arena.duration += 15000;
        updateArenaStats();
        document.getElementById('arena-clock-btn').disabled = true;
        document.getElementById('arena-msg').innerHTML = `<span style="color:var(--gold)">⏳ 時光流轉，延長 15 秒</span>`;
    });
    document.getElementById('arena-hint-btn').addEventListener('click', () => {
        if (!arena.isGameActive || arena.hints <= 0 || arena.hintUsedThisRound) return;
        arena.hints--;
        arena.hintUsedThisRound = true;
        updateArenaStats();
        document.getElementById('arena-hint-btn').disabled = true;

        const pattern = getArenaPatternCode();
        const used = arena.history[pattern] || new Set();
        const candidate = arena.current.validAnswers.find(a => !used.has(a.word)) || arena.current.validAnswers[0];
        const redactedDef = candidate.shortDef.replaceAll(candidate.word, '「＿＿＿＿」');
        const box = document.getElementById('arena-hint-box');
        box.textContent = `📜 錦囊釋義線索：${redactedDef}`;
        box.style.display = 'block';
    });
    document.getElementById('arena-giveup-btn').addEventListener('click', () => {
        if (arena.isGameActive) handleArenaWrong('已放棄此題');
    });
    document.getElementById('resumeArenaBtn').addEventListener('click', () => {
        arena.hp = Math.min(5, arena.hp + 1);
        arena.clocks++;
        arena.hints++;
        updateArenaStats();
        switchScene('scene-arena');
        nextArenaQuestion();
    });

    // =========================================================
    // 遊戲二：飛花成語接龍（人機對弈）
    // =========================================================
    const chain = {
        allowHomophone: false,
        playerTurns: 0,
        hints: 3,
        used: new Set(),
        trail: [], // { entry, who: 'ai' | 'player' }
        currentEntry: null,
        isActive: false,
        timerInterval: null,
        endTime: 0,
        turnMs: 30000
    };

    function startChain() {
        if (!window.IdiomDB.primaryLoaded) return window.showInkToast('典籍尚在載入中...');
        if (prefs.chainRule === 'homophone' && !window.IdiomDB.richLoaded) {
            window.showInkToast('《成語典》注音尚在背景載入，已先以「嚴格同字」開局');
            chain.allowHomophone = false;
        } else {
            chain.allowHomophone = prefs.chainRule === 'homophone';
        }

        activeGame = 'chain';
        chain.playerTurns = 0;
        chain.hints = 3;
        chain.used = new Set();
        chain.trail = [];

        document.getElementById('chain-rule-badge').textContent = chain.allowHomophone ? '同音' : '同字';

        // 挑選一個容易接續的起手經典成語
        const pool = getRichPool();
        let starter = null;
        for (let t = 0; t < 200; t++) {
            const cand = pool[Math.floor(Math.random() * pool.length)];
            const nexts = window.IdiomDB.findChainCandidates(cand.word, chain.allowHomophone);
            if (nexts.length >= 12) {
                starter = cand;
                break;
            }
        }
        starter = starter || pool[0];

        chain.used.add(starter.word);
        chain.trail.push({ entry: starter, who: 'ai' });
        chain.currentEntry = starter;

        switchScene('scene-chain');
        chain.isActive = true;
        renderChainTurn();
    }

    function renderChainTurn() {
        const cur = chain.currentEntry;
        const tail = cur.word[3];
        document.getElementById('chain-score').textContent = chain.playerTurns;
        document.getElementById('chain-total').textContent = chain.trail.length;
        document.getElementById('chain-hints').textContent = `📜 ×${chain.hints}`;
        document.getElementById('chain-hint-btn').disabled = chain.hints <= 0;
        document.getElementById('chain-msg').innerHTML = '';

        // 顯示墨客出招，末字以硃砂標註
        document.getElementById('chain-current-word').innerHTML =
            `${escapeHTML(cur.word.slice(0, 3))}<span class="tail-glow">${escapeHTML(tail)}</span>`;
        document.getElementById('chain-current-def').textContent = cur.shortDef;

        const tailZy = cur.charZhuyin && cur.charZhuyin[3] ? cur.charZhuyin[3] : '';
        if (chain.allowHomophone) {
            const sampleChars = [];
            if (tailZy && window.IdiomDB.zhuyinToChars.has(tailZy)) {
                for (const ch of window.IdiomDB.zhuyinToChars.get(tailZy)) {
                    if (ch !== tail && (window.IdiomDB.byFirstChar.get(ch) || []).length > 0) {
                        sampleChars.push(ch);
                        if (sampleChars.length >= 5) break;
                    }
                }
            }
            const sampleHint = sampleChars.length > 0 ? `（如：${sampleChars.join('、')}…）` : '';
            document.getElementById('chain-target-cue').textContent =
                `請接「${tail}」${tailZy ? `（${tailZy}）` : ''}同字或同音開頭${sampleHint}`;
        } else {
            document.getElementById('chain-target-cue').textContent =
                `請接「${tail}」字開頭之四字成語`;
        }

        // 渲染輸入格：嚴格同字模式自動鎖定首字，大幅提升打字流暢度
        const grid = document.getElementById('chain-grid');
        grid.innerHTML = '';
        for (let i = 0; i < 4; i++) {
            const tile = document.createElement('div');
            if (i === 0 && !chain.allowHomophone) {
                tile.className = 'char-tile is-fixed-accent';
                tile.textContent = tail;
            } else {
                tile.className = 'char-tile is-input-wrap';
                tile.innerHTML = `<input type="text" id="chain-ans-${i}" class="mizige-input" maxlength="1" autocomplete="off" aria-label="第${i + 1}字">`;
            }
            grid.appendChild(tile);
        }
        wireMizigeInputs(grid, submitChainAnswer);
        renderChainTrail();
        startChainTimer();
    }

    function startChainTimer() {
        clearInterval(chain.timerInterval);
        chain.endTime = Date.now() + chain.turnMs;
        chain.timerInterval = setInterval(() => {
            const remain = Math.max(0, chain.endTime - Date.now());
            const secs = Math.ceil(remain / 1000);
            document.getElementById('chain-time-num').textContent = `${secs}s`;
            document.getElementById('chain-timer-bar').style.width = `${(remain / chain.turnMs) * 100}%`;
            if (remain <= 0) {
                clearInterval(chain.timerInterval);
                finishChain('⌛ 思考逾時，墨客勝出一籌！');
            }
        }, 80);
    }

    function renderChainTrail() {
        const container = document.getElementById('chain-trail');
        container.innerHTML = '';
        chain.trail.forEach((step, idx) => {
            if (idx > 0) {
                const arrow = document.createElement('span');
                arrow.className = 'trail-arrow';
                arrow.textContent = '→';
                container.appendChild(arrow);
            }
            const chip = document.createElement('button');
            chip.type = 'button';
            chip.className = `trail-chip ${step.who === 'player' ? 'is-player' : ''}`;
            chip.textContent = step.entry.word;
            chip.title = '點擊查閱釋義';
            chip.addEventListener('click', () => {
                openExpModal(
                    `【${step.entry.word}】典籍釋義`,
                    `<div class="idiom-exp-item">
                        <div class="idiom-exp-title">${escapeHTML(step.entry.word)} ${step.entry.zhuyin ? `<small style="color:var(--celadon); font-weight:400;">${escapeHTML(step.entry.zhuyin.split(/[（(]/)[0])}</small>` : ''}</div>
                        <div class="idiom-exp-def">${escapeHTML(step.entry.definition || step.entry.shortDef)}</div>
                    </div>`,
                    '回到接龍',
                    null
                );
            });
            container.appendChild(chip);
        });
        container.scrollTop = container.scrollHeight;
    }

    function submitChainAnswer() {
        if (!chain.isActive) return;
        const cur = chain.currentEntry;
        const tail = cur.word[3];
        let attempt = '';

        for (let i = 0; i < 4; i++) {
            if (i === 0 && !chain.allowHomophone) {
                attempt += tail;
            } else {
                const val = (document.getElementById(`chain-ans-${i}`).value || '').trim();
                if (!val) {
                    document.getElementById('chain-msg').innerHTML = `<span style="color:var(--gold)">請填滿四字再落筆</span>`;
                    return;
                }
                attempt += val;
            }
        }

        if (chain.used.has(attempt)) {
            document.getElementById('chain-msg').innerHTML = `<span style="color:var(--gold)">⚠️ 「${escapeHTML(attempt)}」已在本局出現過！</span>`;
            return;
        }

        const validList = window.IdiomDB.findChainCandidates(cur.word, chain.allowHomophone, chain.used);
        const matched = validList.find(item => item.word === attempt);
        if (!matched) {
            const exists = window.IdiomDB.byWord.get(attempt);
            if (!exists) {
                // 檢查是否僅首字寫錯（例如把「緣木求魚」打成「圓木求魚」）
                const rest3 = attempt.slice(1);
                const nearMatch = window.IdiomDB.all.find(item => item.word.slice(1) === rest3 && item.word !== attempt);
                if (nearMatch) {
                    const extraTip = chain.allowHomophone
                        ? `（正確寫法應為「${escapeHTML(nearMatch.word)}」）`
                        : `（「${escapeHTML(nearMatch.word)}」首字為「${escapeHTML(nearMatch.word[0])}」，可於大廳切換「同音」模式）`;
                    document.getElementById('chain-msg').innerHTML = `<span style="color:var(--cinnabar)">✕ 辭典查無「${escapeHTML(attempt)}」${extraTip}</span>`;
                } else {
                    document.getElementById('chain-msg').innerHTML = `<span style="color:var(--cinnabar)">✕ 辭典查無「${escapeHTML(attempt)}」</span>`;
                }
            } else {
                document.getElementById('chain-msg').innerHTML = `<span style="color:var(--cinnabar)">✕ 首字「${escapeHTML(attempt[0])}」與「${escapeHTML(tail)}」不相銜接</span>`;
            }
            return;
        }

        // 玩家接龍成功
        clearInterval(chain.timerInterval);
        chain.used.add(matched.word);
        chain.trail.push({ entry: matched, who: 'player' });
        chain.playerTurns++;

        // AI 墨客尋詞回敬（優先挑選還能讓玩家有路可走的經典成語）
        const aiCandidates = window.IdiomDB.findChainCandidates(matched.word, chain.allowHomophone, chain.used);
        if (aiCandidates.length === 0) {
            renderChainTrail();
            return finishChain('🎉 墨客詞窮認負！閣下完勝此局！');
        }

        const samplePool = shuffle(aiCandidates.slice(0, 60));
        let aiPick = samplePool.find(c => {
            const followUps = window.IdiomDB.findChainCandidates(c.word, chain.allowHomophone, chain.used);
            return followUps.length >= 2;
        }) || samplePool[0];

        chain.used.add(aiPick.word);
        chain.trail.push({ entry: aiPick, who: 'ai' });
        chain.currentEntry = aiPick;
        window.showInkToast(`好句「${matched.word}」！墨客回以「${aiPick.word}」`);
        renderChainTurn();
    }

    function finishChain(reasonText) {
        chain.isActive = false;
        clearInterval(chain.timerInterval);
        const s = chain.playerTurns;
        const rank = s >= 25 ? { title: '【出口成章】', desc: '行雲流水，妙語連珠' }
            : s >= 15 ? { title: '【對答如流】', desc: '思如泉湧，詞鋒犀利' }
            : s >= 8 ? { title: '【文思敏捷】', desc: '信手拈來，接續自如' }
            : { title: '【初試啼聲】', desc: '再接再厲，更上一層' };

        showEndCanvas({
            gameKey: 'chain',
            banner: '飛花成語接龍榜',
            metricLabel: '成功接龍',
            score: s,
            unit: '句',
            rank,
            extra: `${chain.allowHomophone ? '同音通接' : '嚴格同字'} · ${reasonText || '收卷結算'}`,
            replay: startChain
        });
    }

    document.getElementById('startChainBtn').addEventListener('click', startChain);
    document.getElementById('chain-submit-btn').addEventListener('click', submitChainAnswer);
    document.getElementById('chain-end-btn').addEventListener('click', () => finishChain('雅興已盡，主動收卷'));
    document.getElementById('chain-hint-btn').addEventListener('click', () => {
        if (!chain.isActive || chain.hints <= 0) return;
        const cands = window.IdiomDB.findChainCandidates(chain.currentEntry.word, chain.allowHomophone, chain.used);
        if (cands.length === 0) {
            window.showInkToast('此字已無後續成語，建議收卷！');
            return;
        }
        chain.hints--;
        document.getElementById('chain-hints').textContent = `📜 ×${chain.hints}`;
        document.getElementById('chain-hint-btn').disabled = chain.hints <= 0;

        const pick = cands[Math.floor(Math.random() * Math.min(10, cands.length))];
        for (let i = 0; i < 4; i++) {
            const inp = document.getElementById(`chain-ans-${i}`);
            if (inp) inp.value = pick.word[i];
        }
        document.getElementById('chain-msg').innerHTML = `<span style="color:var(--celadon)">📜 文友贈言：「${escapeHTML(pick.word)}」（點擊落筆即可送出）</span>`;
    });

    // =========================================================
    // 遊戲三：觀義猜成語（四選一 / 填空）
    // =========================================================
    const quiz = {
        mode: 'choice',
        score: 0,
        streak: 0,
        maxStreak: 0,
        hp: 3,
        hints: 3,
        round: 0,
        used: new Set(),
        current: null,
        revealIndices: [],
        answered: false
    };

    function startQuiz() {
        if (!window.IdiomDB.primaryLoaded) return window.showInkToast('典籍尚在載入中...');
        activeGame = 'quiz';
        quiz.mode = prefs.quizMode;
        quiz.score = 0;
        quiz.streak = 0;
        quiz.maxStreak = 0;
        quiz.hp = 3;
        quiz.hints = 3;
        quiz.round = 0;
        quiz.used = new Set();

        document.getElementById('quiz-mode-badge').textContent = quiz.mode === 'choice' ? '四選一' : '填空';
        switchScene('scene-quiz');
        nextQuizQuestion();
    }

    function redactDefinition(item) {
        let text = item.shortDef || item.definition || '';
        text = text.replaceAll(item.word, '「＿＿＿＿」');
        // 避免例句直接露餡
        text = text.replace(/△.*$/g, '').trim();
        return text;
    }

    function nextQuizQuestion() {
        if (quiz.hp <= 0) return finishQuiz();
        quiz.round++;
        quiz.answered = false;

        document.getElementById('quiz-score').textContent = quiz.score;
        document.getElementById('quiz-streak').textContent = quiz.streak;
        document.getElementById('quiz-hp').textContent = `❤️ ×${quiz.hp}`;
        document.getElementById('quiz-round').textContent = `第 ${quiz.round} 題`;
        document.getElementById('quiz-explain-box').style.display = 'none';

        const pool = getRichPool().filter(i => i.shortDef && i.shortDef.length >= 10 && !quiz.used.has(i.word));
        const target = pool[Math.floor(Math.random() * pool.length)] || window.IdiomDB.all[0];
        quiz.used.add(target.word);
        quiz.current = target;

        document.getElementById('quiz-source-badge').textContent = target.source
            ? `典源出處：${target.source}`
            : '釋義線索';
        document.getElementById('quiz-clue-text').textContent = redactDefinition(target);
        document.getElementById('quiz-usage-text').textContent = target.usageCategory
            ? `語境提示：${target.usageCategory}`
            : '';

        const optGrid = document.getElementById('quiz-options-grid');
        const writeArea = document.getElementById('quiz-write-area');

        if (quiz.mode === 'choice') {
            optGrid.style.display = 'grid';
            writeArea.style.display = 'none';

            // 挑選 3 個干擾項（盡量挑選同來自經典成語典、且略帶相似感）
            const distractors = [];
            const srcPool = getRichPool();
            let guard = 0;
            while (distractors.length < 3 && guard++ < 500) {
                const cand = srcPool[Math.floor(Math.random() * srcPool.length)];
                if (cand.word !== target.word && !distractors.some(d => d.word === cand.word)) {
                    distractors.push(cand);
                }
            }

            const options = shuffle([target, ...distractors]);
            optGrid.innerHTML = '';
            options.forEach(opt => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'quiz-opt-btn';
                btn.textContent = opt.word;
                btn.addEventListener('click', () => handleQuizChoice(opt, btn));
                optGrid.appendChild(btn);
            });
        } else {
            optGrid.style.display = 'none';
            writeArea.style.display = 'block';
            // 填空模式預設揭示 2 字（填 2 格），並提供 3 次「提示一字」降低門檻
            quiz.revealIndices = shuffle([0, 1, 2, 3]).slice(0, 2);
            renderQuizWriteGrid();
            updateQuizHintBtn();
        }
    }

    function updateQuizHintBtn() {
        const btn = document.getElementById('quiz-write-hint');
        if (!btn) return;
        const hiddenCount = 4 - quiz.revealIndices.length;
        btn.textContent = `📜 提示一字 (${quiz.hints})`;
        btn.disabled = quiz.hints <= 0 || hiddenCount <= 1 || quiz.answered;
    }

    function renderQuizWriteGrid(preserveValues = false) {
        const prevVals = {};
        if (preserveValues) {
            for (let i = 0; i < 4; i++) {
                const el = document.getElementById(`quiz-ans-${i}`);
                if (el) prevVals[i] = el.value;
            }
        }
        const writeGrid = document.getElementById('quiz-write-grid');
        writeGrid.innerHTML = '';
        for (let i = 0; i < 4; i++) {
            const tile = document.createElement('div');
            if (quiz.revealIndices.includes(i)) {
                tile.className = 'char-tile is-fixed-accent';
                tile.textContent = quiz.current.word[i];
            } else {
                tile.className = 'char-tile is-input-wrap';
                const valAttr = prevVals[i] ? ` value="${escapeHTML(prevVals[i])}"` : '';
                tile.innerHTML = `<input type="text" id="quiz-ans-${i}" class="mizige-input" maxlength="1" autocomplete="off" aria-label="第${i + 1}字"${valAttr}>`;
            }
            writeGrid.appendChild(tile);
        }
        wireMizigeInputs(writeGrid, handleQuizWriteSubmit);
    }

    function handleQuizChoice(chosen, btnEl) {
        if (quiz.answered) return;
        quiz.answered = true;
        const isCorrect = chosen.word === quiz.current.word;

        document.querySelectorAll('.quiz-opt-btn').forEach(b => {
            b.disabled = true;
            if (b.textContent === quiz.current.word) b.classList.add('correct');
        });
        if (!isCorrect) btnEl.classList.add('wrong');

        resolveQuizAnswer(isCorrect);
    }

    function handleQuizWriteSubmit() {
        if (quiz.answered) return;
        let attempt = '';
        for (let i = 0; i < 4; i++) {
            if (quiz.revealIndices.includes(i)) {
                attempt += quiz.current.word[i];
            } else {
                const val = (document.getElementById(`quiz-ans-${i}`).value || '').trim();
                if (!val) return window.showInkToast('請先填滿空白字格');
                attempt += val;
            }
        }
        quiz.answered = true;
        updateQuizHintBtn();
        // 寬容判定：完全相符，或為教育部《成語典》收錄之近義成語亦算答對
        const isSynonymMatch = Array.isArray(quiz.current.synonyms) && quiz.current.synonyms.includes(attempt);
        resolveQuizAnswer(attempt === quiz.current.word || isSynonymMatch, attempt);
    }

    function resolveQuizAnswer(isCorrect, userAttempt = '') {
        if (isCorrect) {
            quiz.score++;
            quiz.streak++;
            quiz.maxStreak = Math.max(quiz.maxStreak, quiz.streak);
        } else {
            quiz.hp--;
            quiz.streak = 0;
        }

        document.getElementById('quiz-score').textContent = quiz.score;
        document.getElementById('quiz-streak').textContent = quiz.streak;
        document.getElementById('quiz-hp').textContent = `❤️ ×${quiz.hp}`;

        const item = quiz.current;
        const head = document.getElementById('quiz-explain-head');
        head.style.color = isCorrect ? 'var(--celadon)' : 'var(--cinnabar)';
        head.textContent = isCorrect
            ? `✨ 答對了！【${item.word}】`
            : `💡 正確答案為【${item.word}】${userAttempt ? `（您作答：${userAttempt}）` : ''}`;

        const body = document.getElementById('quiz-explain-body');
        const zy = item.zhuyin ? `注音：${item.zhuyin.split(/[（(]/)[0].trim()}<br>` : '';
        const originSnippet = item.origin ? `<br><strong>典故：</strong>${escapeHTML(item.origin.slice(0, 140))}${item.origin.length > 140 ? '…' : ''}` : '';
        body.innerHTML = `${zy}<strong>釋義：</strong>${escapeHTML(item.shortDef)}${originSnippet}`;

        document.getElementById('quiz-next-btn').textContent = quiz.hp <= 0 ? '查看成就榜' : '下一題 →';
        document.getElementById('quiz-explain-box').style.display = 'block';
    }

    function finishQuiz() {
        const s = quiz.score;
        const rank = s >= 25 ? { title: '【博古通今】', desc: '典故如數家珍，學識淵博' }
            : s >= 15 ? { title: '【目識心記】', desc: '辨義精準，涵養深厚' }
            : s >= 8 ? { title: '【溫故知新】', desc: '辭章日進，頗有所得' }
            : { title: '【文海初探】', desc: '博覽群書，必有大成' };

        showEndCanvas({
            gameKey: 'quiz',
            banner: '觀義猜成語成就榜',
            metricLabel: '累計答對',
            score: s,
            unit: '題',
            rank,
            extra: `${quiz.mode === 'choice' ? '四選一' : '填空'} · 最高連勝 ${quiz.maxStreak} 題`,
            replay: startQuiz
        });
    }

    document.getElementById('startQuizBtn').addEventListener('click', startQuiz);
    document.getElementById('quiz-write-submit').addEventListener('click', handleQuizWriteSubmit);
    document.getElementById('quiz-write-hint').addEventListener('click', () => {
        if (quiz.answered || quiz.hints <= 0) return;
        const hidden = [0, 1, 2, 3].filter(i => !quiz.revealIndices.includes(i));
        if (hidden.length <= 1) return;
        quiz.hints--;
        quiz.revealIndices.push(hidden[0]);
        renderQuizWriteGrid(true);
        updateQuizHintBtn();
    });
    document.getElementById('quiz-write-skip').addEventListener('click', () => {
        if (!quiz.answered) {
            quiz.answered = true;
            updateQuizHintBtn();
            resolveQuizAnswer(false);
        }
    });
    document.getElementById('quiz-next-btn').addEventListener('click', () => {
        if (quiz.hp <= 0) finishQuiz();
        else nextQuizQuestion();
    });

    // =========================================================
    // 遊戲四：字海尋珠拼盤（4×4 十六字盤）
    // =========================================================
    const puzzle = {
        stage: 0,
        clearedStages: 0,
        totalWordsFound: 0,
        hints: 3,
        targets: [],       // 4 entries
        foundWords: new Set(),
        tiles: [],         // 16 { id, char, word, charIdx, solved }
        selectedIds: [],
        hintedId: null
    };

    function startPuzzle() {
        if (!window.IdiomDB.primaryLoaded) return window.showInkToast('典籍尚在載入中...');
        activeGame = 'puzzle';
        puzzle.stage = 0;
        puzzle.clearedStages = 0;
        puzzle.totalWordsFound = 0;
        puzzle.hints = 3;
        switchScene('scene-puzzle');
        nextPuzzleStage();
    }

    function nextPuzzleStage() {
        puzzle.stage++;
        puzzle.foundWords = new Set();
        puzzle.selectedIds = [];
        puzzle.hintedId = null;

        document.getElementById('puzzle-stage-badge').textContent = `第 ${puzzle.stage} 盤`;
        document.getElementById('puzzle-next-stage-btn').style.display = 'none';
        document.getElementById('puzzle-msg').innerHTML = '';
        document.getElementById('puzzle-found-list').innerHTML = '';

        // 挑選 4 則彼此字元盡量不重複的經典成語（讓 16 字盤清晰不歧義）
        const pool = getRichPool();
        const chosen = [];
        const usedChars = new Set();
        let guard = 0;

        while (chosen.length < 4 && guard++ < 2500) {
            const cand = pool[Math.floor(Math.random() * pool.length)];
            const chars = Array.from(cand.word);
            if (new Set(chars).size < 4) continue; // 避免疊字造成選取困惑
            if (chars.some(c => usedChars.has(c))) continue;
            chosen.push(cand);
            chars.forEach(c => usedChars.add(c));
        }

        // 保底補滿 4 則
        while (chosen.length < 4) {
            const cand = pool[Math.floor(Math.random() * pool.length)];
            if (!chosen.some(c => c.word === cand.word)) chosen.push(cand);
        }

        puzzle.targets = chosen;
        let idCounter = 0;
        const rawTiles = [];
        chosen.forEach(entry => {
            Array.from(entry.word).forEach((ch, charIdx) => {
                rawTiles.push({
                    id: idCounter++,
                    char: ch,
                    word: entry.word,
                    charIdx,
                    solved: false
                });
            });
        });

        puzzle.tiles = shuffle(rawTiles);
        updatePuzzleStats();
        renderPuzzleBoard();
    }

    function updatePuzzleStats() {
        document.getElementById('puzzle-cleared').textContent = puzzle.clearedStages;
        document.getElementById('puzzle-progress').textContent = `${puzzle.foundWords.size} / 4`;
        document.getElementById('puzzle-words-total').textContent = puzzle.totalWordsFound;
        document.getElementById('puzzle-hints').textContent = `📜 ×${puzzle.hints}`;
        document.getElementById('puzzle-hint-btn').disabled = puzzle.hints <= 0 || puzzle.foundWords.size >= 4;
    }

    function renderPuzzleBoard() {
        const previewSlots = document.querySelectorAll('#puzzle-preview-row .preview-slot');
        previewSlots.forEach((slot, idx) => {
            const tileId = puzzle.selectedIds[idx];
            const tile = puzzle.tiles.find(t => t.id === tileId);
            slot.textContent = tile ? tile.char : '';
            slot.classList.toggle('filled', Boolean(tile));
        });

        const matrix = document.getElementById('puzzle-matrix');
        matrix.innerHTML = '';
        puzzle.tiles.forEach(tile => {
            const btn = document.createElement('button');
            btn.type = 'button';
            const selIdx = puzzle.selectedIds.indexOf(tile.id);
            btn.className = 'puzzle-tile';
            if (tile.solved) btn.classList.add('solved');
            if (selIdx >= 0) btn.classList.add('selected');
            if (puzzle.hintedId === tile.id && !tile.solved) btn.classList.add('hinted');
            btn.disabled = tile.solved;
            btn.innerHTML = `${escapeHTML(tile.char)}${selIdx >= 0 ? `<span class="sel-order">${selIdx + 1}</span>` : ''}`;
            btn.addEventListener('click', () => handlePuzzleTileClick(tile.id));
            matrix.appendChild(btn);
        });
    }

    function handlePuzzleTileClick(tileId) {
        const existingIdx = puzzle.selectedIds.indexOf(tileId);
        if (existingIdx >= 0) {
            puzzle.selectedIds.splice(existingIdx, 1);
            renderPuzzleBoard();
            return;
        }
        if (puzzle.selectedIds.length >= 4) return;

        puzzle.selectedIds.push(tileId);
        renderPuzzleBoard();

        if (puzzle.selectedIds.length === 4) {
            const attempt = puzzle.selectedIds.map(id => puzzle.tiles.find(t => t.id === id).char).join('');
            const targetMatch = puzzle.targets.find(t => t.word === attempt && !puzzle.foundWords.has(t.word));

            if (targetMatch) {
                // 尋得目標成語！
                puzzle.foundWords.add(targetMatch.word);
                puzzle.totalWordsFound++;
                puzzle.selectedIds.forEach(id => {
                    const t = puzzle.tiles.find(x => x.id === id);
                    if (t) t.solved = true;
                });
                puzzle.selectedIds = [];
                puzzle.hintedId = null;

                document.getElementById('puzzle-msg').innerHTML = `<span style="color:var(--celadon)">✨ 尋得佳珠：【${escapeHTML(targetMatch.word)}】</span>`;
                appendFoundPuzzleCard(targetMatch);

                if (puzzle.foundWords.size === 4) {
                    puzzle.clearedStages++;
                    if (puzzle.clearedStages % 2 === 0) puzzle.hints++; // 每破 2 盤補 1 錦囊
                    document.getElementById('puzzle-msg').innerHTML = `<span style="color:var(--cinnabar)">🎉 第 ${puzzle.stage} 盤全數破局！</span>`;
                    document.getElementById('puzzle-next-stage-btn').style.display = 'inline-flex';
                }

                updatePuzzleStats();
                renderPuzzleBoard();
            } else {
                const matrix = document.getElementById('puzzle-matrix');
                matrix.classList.remove('shake');
                void matrix.offsetWidth;
                matrix.classList.add('shake');
                const validOther = window.IdiomDB.byWord.get(attempt);
                document.getElementById('puzzle-msg').innerHTML = validOther
                    ? `<span style="color:var(--gold)">「${escapeHTML(attempt)}」雖是成語，但非本盤預設拆解組合，請再試試！</span>`
                    : `<span style="color:var(--cinnabar)">「${escapeHTML(attempt)}」未能成詞，請重新點選</span>`;
                setTimeout(() => {
                    puzzle.selectedIds = [];
                    renderPuzzleBoard();
                }, 420);
            }
        }
    }

    function appendFoundPuzzleCard(entry) {
        const list = document.getElementById('puzzle-found-list');
        const card = document.createElement('div');
        card.className = 'puzzle-found-item';
        card.innerHTML = `
            <div class="puzzle-found-word">【${escapeHTML(entry.word)}】${entry.zhuyin ? `<small style="color:var(--ink-light); font-weight:400; letter-spacing:0;"> ${escapeHTML(entry.zhuyin.split(/[（(]/)[0])}</small>` : ''}</div>
            <div class="puzzle-found-def">${escapeHTML(entry.shortDef)}</div>
        `;
        list.prepend(card);
    }

    function finishPuzzle() {
        const s = puzzle.clearedStages;
        const rank = s >= 10 ? { title: '【慧眼識珠】', desc: '字海明察秋毫，無往不利' }
            : s >= 5 ? { title: '【珠聯璧合】', desc: '點字成章，妙手偶得' }
            : s >= 2 ? { title: '【明辨秋毫】', desc: '眼光獨到，漸入佳境' }
            : { title: '【沙裡淘金】', desc: '字海初遊，樂在其中' };

        showEndCanvas({
            gameKey: 'puzzle',
            banner: '字海尋珠成就榜',
            metricLabel: '破局字盤',
            score: s,
            unit: '盤',
            rank,
            extra: `累計尋得 ${puzzle.totalWordsFound} 則經典成語`,
            replay: startPuzzle
        });
    }

    document.getElementById('startPuzzleBtn').addEventListener('click', startPuzzle);
    document.getElementById('puzzle-clear-sel').addEventListener('click', () => {
        puzzle.selectedIds = [];
        renderPuzzleBoard();
    });
    document.getElementById('puzzle-shuffle-btn').addEventListener('click', () => {
        puzzle.selectedIds = [];
        puzzle.tiles = shuffle(puzzle.tiles);
        renderPuzzleBoard();
    });
    document.getElementById('puzzle-hint-btn').addEventListener('click', () => {
        if (puzzle.hints <= 0 || puzzle.foundWords.size >= 4) return;
        const remaining = puzzle.targets.find(t => !puzzle.foundWords.has(t.word));
        if (!remaining) return;
        const firstTile = puzzle.tiles.find(t => t.word === remaining.word && t.charIdx === 0 && !t.solved);
        if (!firstTile) return;
        puzzle.hints--;
        puzzle.hintedId = firstTile.id;
        puzzle.selectedIds = [firstTile.id];
        document.getElementById('puzzle-msg').innerHTML = `<span style="color:var(--gold)">📜 錦囊提示：以「${escapeHTML(firstTile.char)}」為首（${escapeHTML(remaining.shortDef.replaceAll(remaining.word, '＿＿').slice(0, 34))}…）</span>`;
        updatePuzzleStats();
        renderPuzzleBoard();
    });
    document.getElementById('puzzle-next-stage-btn').addEventListener('click', nextPuzzleStage);
    document.getElementById('puzzle-finish-btn').addEventListener('click', finishPuzzle);

    // =========================================================
    // 宣紙水墨成就卷軸 Canvas 繪製與下載
    // =========================================================
    function showEndCanvas(payload) {
        lastEndPayload = payload;
        document.getElementById('end-heading').textContent = payload.banner;
        switchScene('scene-end');
        drawAchievementScroll(payload);
    }

    function drawAchievementScroll(p) {
        const canvas = document.getElementById('result-canvas');
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height;
        const player = getPlayerName();
        const now = new Date();
        const dateStr = `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`;

        // 1. 宣紙溫潤漸層底色
        const bgGrad = ctx.createLinearGradient(0, 0, W, H);
        bgGrad.addColorStop(0, '#faf5e9');
        bgGrad.addColorStop(0.5, '#f5eee0');
        bgGrad.addColorStop(1, '#ede3cf');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // 2. 底部淡墨遠山輪廓
        ctx.fillStyle = 'rgba(57, 87, 84, 0.08)';
        ctx.beginPath();
        ctx.moveTo(0, H - 70);
        ctx.quadraticCurveTo(160, H - 145, 340, H - 95);
        ctx.quadraticCurveTo(540, H - 45, W, H - 115);
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = 'rgba(74, 62, 48, 0.06)';
        ctx.beginPath();
        ctx.moveTo(0, H - 40);
        ctx.quadraticCurveTo(220, H - 105, 470, H - 65);
        ctx.quadraticCurveTo(610, H - 40, W, H - 75);
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.closePath();
        ctx.fill();

        // 3. 雙層線裝書邊框
        ctx.strokeStyle = 'rgba(174, 133, 61, 0.65)';
        ctx.lineWidth = 2;
        ctx.strokeRect(20, 20, W - 40, H - 40);
        ctx.strokeStyle = 'rgba(74, 62, 48, 0.28)';
        ctx.lineWidth = 1;
        ctx.strokeRect(28, 28, W - 56, H - 56);

        // 四角硃砂小回紋
        ctx.strokeStyle = 'rgba(155, 48, 38, 0.55)';
        ctx.lineWidth = 2;
        const corners = [
            [28, 28, 1, 1], [W - 28, 28, -1, 1],
            [28, H - 28, 1, -1], [W - 28, H - 28, -1, -1]
        ];
        corners.forEach(([x, y, dx, dy]) => {
            ctx.beginPath();
            ctx.moveTo(x, y + dy * 18);
            ctx.lineTo(x, y);
            ctx.lineTo(x + dx * 18, y);
            ctx.stroke();
        });

        // 4. 頂部標題
        ctx.textAlign = 'center';
        ctx.fillStyle = '#395754';
        ctx.font = "600 18px 'Noto Serif TC', serif";
        ctx.fillText('墨 韻 詞 林  ·  漫 步 時 光', W / 2, 74);

        ctx.fillStyle = '#24201c';
        ctx.font = "900 32px 'Noto Serif TC', serif";
        ctx.fillText(p.banner, W / 2, 118);

        // 細線裝飾
        ctx.strokeStyle = 'rgba(155, 48, 38, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 110, 136);
        ctx.lineTo(W / 2 + 110, 136);
        ctx.stroke();

        // 5. 核心成績大字
        ctx.fillStyle = '#9b3026';
        ctx.font = "900 108px 'Noto Serif TC', serif";
        ctx.fillText(`${p.score}`, W / 2, 250);

        ctx.fillStyle = '#6c6358';
        ctx.font = "600 18px 'Noto Serif TC', serif";
        ctx.fillText(`${p.metricLabel}（${p.unit}）`, W / 2, 284);

        // 6. 評等稱號與評語
        ctx.fillStyle = '#24201c';
        ctx.font = "900 34px 'Noto Serif TC', serif";
        ctx.fillText(p.rank.title, W / 2, 348);

        ctx.fillStyle = '#6c6358';
        ctx.font = "400 20px 'LXGW WenKai TC', 'Noto Serif TC', serif";
        ctx.fillText(p.rank.desc, W / 2, 386);

        if (p.extra) {
            ctx.fillStyle = '#395754';
            ctx.font = "400 15px 'Noto Sans TC', sans-serif";
            ctx.fillText(p.extra, W / 2, 420);
        }

        // 7. 落款與日期
        ctx.textAlign = 'left';
        ctx.fillStyle = '#3e3832';
        ctx.font = "600 18px 'Noto Serif TC', serif";
        ctx.fillText(`雅士名號：${player}`, 56, H - 52);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#8c8377';
        ctx.font = "400 15px 'Noto Serif TC', serif";
        ctx.fillText(`歲次 ${dateStr}`, W - 110, H - 52);

        // 8. 右下角硃砂方印落款
        const sx = W - 92, sy = H - 86, sw = 40, sh = 40;
        ctx.fillStyle = '#9b3026';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.strokeStyle = 'rgba(253, 250, 243, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(sx + 3, sy + 3, sw - 6, sh - 6);
        ctx.fillStyle = '#fdf9f2';
        ctx.textAlign = 'center';
        ctx.font = "900 13px 'Noto Serif TC', serif";
        ctx.fillText('墨韻', sx + sw / 2, sy + 18);
        ctx.fillText('詞林', sx + sw / 2, sy + 33);
    }

    document.getElementById('downloadResultBtn').addEventListener('click', () => {
        const link = document.createElement('a');
        link.download = `墨韻詞林_${lastEndPayload ? lastEndPayload.gameKey : 'rank'}_${getPlayerName()}.png`;
        link.href = document.getElementById('result-canvas').toDataURL('image/png');
        link.click();
    });

    document.getElementById('playAgainBtn').addEventListener('click', () => {
        if (lastEndPayload && typeof lastEndPayload.replay === 'function') {
            lastEndPayload.replay();
        }
    });

    // =========================================================
    // 整張遊戲卡片皆可點擊直接開局（點擊選項開關時不誤觸）
    // =========================================================
    const launchers = {
        arena: startArena,
        chain: startChain,
        quiz: startQuiz,
        puzzle: startPuzzle
    };
    document.querySelectorAll('.game-mode-card[data-launch]').forEach(card => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('button, input, label, .seg-group')) return;
            const fn = launchers[card.dataset.launch];
            if (typeof fn === 'function') fn();
        });
    });

    // =========================================================
    // 初始化載入資料庫
    // =========================================================

    (async function init() {
        try {
            await window.IdiomDB.loadPrimary((pct) => {
                progressPercent.textContent = `${pct}%`;
                if (pct >= 99) loaderStatus.textContent = '正在整編題庫...';
            });
            loaderStatus.textContent = '筆墨已備！';

            setTimeout(() => {
                overlay.classList.add('hidden');
            }, 220);

            window.IdiomDB.loadRichInBackground(() => {});
        } catch (err) {
            console.error(err);
            loaderStatus.textContent = '典籍載入失敗，請重新整理。';
            progressPercent.textContent = '';
        }
    })();
});
