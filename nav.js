/* =========================================================
   墨韻詞林 · 全站導覽列與次級快篩列 (nav.js)
========================================================= */

document.addEventListener('DOMContentLoaded', function () {
    // 確保 favicon 一致
    const existingIcons = document.querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]');
    existingIcons.forEach(el => el.remove());
    const favicon = document.createElement('link');
    favicon.rel = 'icon';
    favicon.href = 'favicon.ico';
    favicon.type = 'image/x-icon';
    document.head.appendChild(favicon);

    const currentPage = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
    const isGamePage = currentPage.includes('game.html');
    const isSearchPage = !isGamePage;

    const navHTML = `
        <div class="nav-wrapper">
            <nav class="global-nav" aria-label="主導覽列">
                <div class="nav-container">
                    <a href="index.html" class="nav-brand">
                        <span class="nav-brand-seal" aria-hidden="true">詞林</span>
                        <span class="nav-brand-text">
                            <span class="nav-brand-title">墨韻詞林</span>
                        </span>
                    </a>

                    <button class="nav-toggle" id="navToggle" aria-label="切換選單" aria-expanded="false">
                        <span></span>
                        <span></span>
                        <span></span>
                    </button>

                    <div class="nav-links" id="navLinks">
                        <a href="index.html" class="${isSearchPage ? 'active' : ''}">成語查詢</a>
                        <a href="game.html" class="${isGamePage ? 'active' : ''}">成語遊戲</a>
                    </div>
                </div>
            </nav>

            ${isSearchPage ? `
            <div class="search-subnav" id="searchSubNav" aria-label="快速定字篩選">
                <div class="subnav-container">
                    <span class="subnav-label">定字快篩</span>
                    <div class="mini-grid">
                        <input type="text" class="input-mini" data-index="0" maxlength="1" aria-label="第一字" autocomplete="off">
                        <input type="text" class="input-mini" data-index="1" maxlength="1" aria-label="第二字" autocomplete="off">
                        <input type="text" class="input-mini" data-index="2" maxlength="1" aria-label="第三字" autocomplete="off">
                        <input type="text" class="input-mini" data-index="3" maxlength="1" aria-label="第四字" autocomplete="off">
                    </div>
                    <button type="button" class="subnav-clear" id="subnavClearBtn">清空</button>
                </div>
            </div>
            ` : ''}
        </div>
    `;

    document.body.insertAdjacentHTML('afterbegin', navHTML);

    // 行動版選單切換
    const navToggle = document.getElementById('navToggle');
    const navLinks = document.getElementById('navLinks');
    if (navToggle && navLinks) {
        navToggle.addEventListener('click', () => {
            const open = navToggle.classList.toggle('is-active');
            navLinks.classList.toggle('is-visible', open);
            navToggle.setAttribute('aria-expanded', String(open));
        });
    }

    // 查詢頁：次級搜尋列連動與滾動顯示
    if (isSearchPage) {
        const subNav = document.getElementById('searchSubNav');
        const miniInputs = document.querySelectorAll('.input-mini');
        const clearBtn = document.getElementById('subnavClearBtn');

        window.addEventListener('scroll', () => {
            const mainSearchSection = document.getElementById('mainSearchSection');
            if (!mainSearchSection || !subNav) return;
            const rect = mainSearchSection.getBoundingClientRect();
            subNav.classList.toggle('visible', rect.bottom < 70);
        }, { passive: true });

        miniInputs.forEach((mini, idx) => {
            let isComposing = false;
            mini.addEventListener('compositionstart', () => { isComposing = true; });
            mini.addEventListener('compositionend', (e) => {
                isComposing = false;
                syncMiniInput(idx, e.target.value, e.target);
                if (e.target.value.trim().length >= 1 && miniInputs[idx + 1]) {
                    miniInputs[idx + 1].focus();
                }
            });
            mini.addEventListener('input', (e) => {
                if (isComposing) return;
                syncMiniInput(idx, e.target.value, e.target);
                if (e.target.value.trim().length >= 1 && miniInputs[idx + 1]) {
                    miniInputs[idx + 1].focus();
                }
            });
            mini.addEventListener('keydown', (e) => {
                if (e.key === 'Backspace' && !mini.value && miniInputs[idx - 1]) {
                    miniInputs[idx - 1].focus();
                }
            });
        });

        function syncMiniInput(idx, val, sourceEl) {
            const char = val.trim().slice(0, 1);
            if (sourceEl.value !== char) sourceEl.value = char;
            document.querySelectorAll(`[data-index="${idx}"]`).forEach(el => {
                if (el !== sourceEl) el.value = char;
            });
            if (typeof window.onPositionSearchInput === 'function') {
                window.onPositionSearchInput();
            }
        }

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                if (typeof window.clearPositionInputs === 'function') {
                    window.clearPositionInputs();
                }
            });
        }
    }
});
