// 비망록 창 — 요술봉 메뉴의 「비망록」으로 엽니다. 기록 / 인연 / 상태 / 이름 / 미리보기 / 설정.
// 툴팁(title)은 쓰지 않고, 필요한 설명은 항목 아래에 글로 둡니다.
import { icon } from './icons.js';
import { VERSION } from './settings.js';
import { listProfiles, profileName } from './scribe.js';
import { parseRules } from './clean.js';
import { FACT_LABEL } from './bonds.js';
import { logline } from './reading.js';
import { THREAD_KINDS, THREAD_LABEL } from './plot.js';
import { MODELS } from './search.js';
import { CHANGE_KIND, ITEM_LABEL, REVERTIBLE } from './carry.js';
import { PROPOSAL_MAX, ROSTER_MAX, proposalCount, seedCanBulk } from './names.js';

const MENU_ID = 'bimangrok_wand_item';
const PANEL_ID = 'bimangrok_settings_panel';
const PENDING_PAGE = 50; // 이름 제안은 이만큼씩 보여 줍니다(가져온 제안이 수백 개여도 창이 무겁지 않게)

function h(tag, attrs = {}, ...kids) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
        else if (k === 'value') n.value = v;
        else if (k === 'checked') n.checked = !!v;
        else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
}
const btn = (label, onClick, { cls = '', ic = null, disabled = false } = {}) =>
    h('button', { type: 'button', class: `bmr-btn ${cls}`, onclick: onClick, disabled }, ic ? icon(ic, 16) : null, label ? h('span', {}, label) : null);
async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* 아래 방식 */ }
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove();
    if (!ok) throw new Error('클립보드에 복사하지 못했습니다');
}
function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const fmt = n => Number(n || 0).toLocaleString('ko-KR');
const when = t => { try { return new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };

export class DiaryWindow {
    constructor(app) { this.app = app; this.root = null; this.tab = 'story'; this.recapEl = null; this.editing = null; this.previewData = null; this.dirty = new WeakSet(); this.composing = false; this.refreshLater = false; }

    /** 요술봉 메뉴 항목 + 확장 설정 패널 항목. 둘 다 못 찾으면 알립니다(조용히 포기하지 않음). */
    registerMenu(tries = 0) {
        const menu = document.getElementById('extensionsMenu');
        const panel = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
        if (menu && !document.getElementById(MENU_ID)) {
            const item = h('div', { id: MENU_ID, class: 'list-group-item flex-container flexGap5 interactable', tabindex: '0' },
                h('div', { class: 'extensionsMenuExtensionButton bmr-menu-icon' }, icon('book', 16)), h('span', {}, '비망록'));
            let touched = 0;
            item.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') return; touched = Date.now(); this.safeOpen(); try { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); } catch { /* 무시 */ } });
            item.addEventListener('click', () => { if (Date.now() - touched < 800) return; this.safeOpen(); try { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true })); } catch { /* 무시 */ } });
            item.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.click(); } });
            menu.append(h('div', { class: 'extension_container interactable', id: `${MENU_ID}_box` }, item));
        }
        // 확장 설정 패널(확장 → 설치된 확장 목록)에도 접이식 항목을 둡니다.
        if (panel && !document.getElementById(PANEL_ID)) {
            panel.append(h('div', { id: PANEL_ID, class: 'extension_container' },
                h('div', { class: 'inline-drawer' },
                    h('div', { class: 'inline-drawer-toggle inline-drawer-header' }, h('b', {}, `비망록 · DIARY v${VERSION}`), h('div', { class: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
                    h('div', { class: 'inline-drawer-content' },
                        h('div', { class: 'flex-container' }, h('input', { type: 'button', class: 'menu_button', value: '비망록 창 열기', onclick: () => this.safeOpen() })),
                        h('small', {}, '장기 기억·요약. 채팅 입력창 왼쪽 요술봉 메뉴의 「비망록」으로도 열 수 있습니다.')))));
        }
        if ((!menu || !panel || !document.getElementById(MENU_ID) || !document.getElementById(PANEL_ID)) && tries < 60) { setTimeout(() => this.registerMenu(tries + 1), 500); return; }
        if (!document.getElementById(MENU_ID) && !document.getElementById(PANEL_ID)) globalThis.toastr?.error?.('요술봉 메뉴와 확장 설정 패널을 찾지 못해 비망록 창을 열 곳이 없습니다. 콘솔에서 __bimangrok를 확인하세요.', '비망록');
    }

    get isOpen() { return !!this.root; }

    /** 메뉴·버튼에서 부르는 안전한 열기: 예외를 삼키지 않고 알림과 콘솔로 남깁니다. */
    safeOpen(tab) {
        try {
            console.info('[비망록] 창 열기 요청');
            this.open(tab);
            const r = this.root, rect = r?.isConnected ? r.getBoundingClientRect() : null;
            if (!rect || rect.width < 10 || rect.height < 10) {
                console.error('[비망록] 창이 화면에 붙지 않았습니다', { connected: r?.isConnected, rect });
                globalThis.toastr?.error?.('비망록 창을 화면에 붙이지 못했습니다. 콘솔(F12)의 [비망록] 로그를 확인하세요.', '비망록');
            }
        } catch (e) {
            console.error('[비망록] 창 열기 실패', e);
            try { this.root?.remove(); } catch { /* 무시 */ }
            this.root = null;
            globalThis.toastr?.error?.(`비망록 창을 열지 못했습니다: ${e?.message || e}`, '비망록');
        }
    }

    open(tab) {
        if (tab) this.tab = tab;
        if (this.root && !this.root.isConnected) { document.removeEventListener('keydown', this.onKey, true); this.root = null; }
        if (this.root) { this.render(); return; }
        // 바깥 클릭 닫기는 누름과 뗌이 모두 바깥일 때만(입력칸에서 드래그하다 바깥에서 떼면 닫히던 문제),
        // 열린 직후의 터치 잔상 클릭도 무시합니다.
        this.openedAt = Date.now(); this.downOnBackdrop = false;
        this.root = h('div', { class: 'bmr-overlay', onclick: e => { if (e.target === this.root && this.downOnBackdrop && Date.now() - this.openedAt > 500) this.close(); this.downOnBackdrop = false; } });
        this.root.addEventListener('pointerdown', e => { this.downOnBackdrop = e.target === this.root; });
        // 쓰던 글 지키기(refresh): 손댄 칸을 표시해 두고, 한글 조합 중에는 다시 그리기를 미룹니다.
        this.root.addEventListener('input', e => this.dirty.add(e.target), true);
        this.root.addEventListener('change', e => this.dirty.delete(e.target), true);
        this.root.addEventListener('compositionstart', () => { this.composing = true; });
        this.root.addEventListener('compositionend', () => { this.composing = false; if (this.refreshLater) setTimeout(() => this.refresh()); });
        this.syncViewport = () => {
            const v = globalThis.visualViewport, r = this.root; if (!r) return;
            r.style.setProperty('--bmr-vw', `${Math.round(v?.width || innerWidth)}px`);
            r.style.setProperty('--bmr-vh', `${Math.round(v?.height || innerHeight)}px`);
            r.style.setProperty('--bmr-vl', `${Math.round(v?.offsetLeft || 0)}px`);
            r.style.setProperty('--bmr-vt', `${Math.round(v?.offsetTop || 0)}px`);
        };
        this.syncViewport();
        addEventListener('resize', this.syncViewport, { passive: true });
        globalThis.visualViewport?.addEventListener('resize', this.syncViewport, { passive: true });
        globalThis.visualViewport?.addEventListener('scroll', this.syncViewport, { passive: true });
        this.onKey = e => { if (e.key === 'Escape' && this.root) { e.stopPropagation(); this.close(); } };
        document.addEventListener('keydown', this.onKey, true);
        document.body.append(this.root);
        this.render();
        this.app.refreshPending?.();
    }

    close() {
        document.removeEventListener('keydown', this.onKey, true);
        if (this.syncViewport) {
            removeEventListener('resize', this.syncViewport);
            globalThis.visualViewport?.removeEventListener('resize', this.syncViewport);
            globalThis.visualViewport?.removeEventListener('scroll', this.syncViewport);
        }
        this.root?.remove(); this.root = null; this.editing = null; this.composing = false; this.refreshLater = false;
    }

    /** 탭 하나가 깨져도 창 전체가 비지 않도록 오류를 그 자리에 보여 줍니다. */
    safeTab(fn) {
        try { return fn(); } catch (e) {
            console.error('[비망록] 탭 그리기 실패', e);
            return h('div', { class: 'bmr-empty' }, `이 탭을 그리지 못했습니다: ${e?.message || e}`);
        }
    }

    /**
     * 기록·번역·막 묶기가 끝날 때처럼 사용자가 누르지 않은 다시 그리기. 쓰던 글·커서 위치를 새로 그린 칸으로 옮깁니다.
     * (버튼으로 저장한 뒤에는 render()를 바로 부르므로 이미 저장한 글이 되살아나지 않습니다.)
     */
    refresh() {
        if (!this.root) return;
        if (this.composing) { this.refreshLater = true; return; }
        this.refreshLater = false;
        const all = () => [...this.root.querySelectorAll('.bmr-body textarea, .bmr-body input:not([type=checkbox]):not([type=file])')];
        // 같은 자리인지: 종류·안내 글이 같은 칸 중 몇 번째인지, 그리고 그 수가 그대로인지
        const tag = () => { const seen = {}, list = all().map(n => { const k = `${n.tagName}|${n.type}|${n.placeholder}`; seen[k] = (seen[k] || 0) + 1; return { n, k, i: seen[k] }; }); return { list, seen }; };
        const active = document.activeElement, was = tag();
        const keep = was.list.filter(x => this.dirty.has(x.n) || x.n === active).map(x => {
            let sel = null; try { sel = [x.n.selectionStart, x.n.selectionEnd]; } catch { /* number 칸 */ }
            return { ...x, dirty: this.dirty.has(x.n), value: x.n.value, sel, focus: x.n === active, top: x.n.scrollTop };
        });
        this.render();
        if (!keep.length || !this.root) return;
        const now = tag();
        for (const k of keep) {
            if (now.seen[k.k] !== was.seen[k.k]) continue;
            const n = now.list.find(x => x.k === k.k && x.i === k.i)?.n; if (!n) continue;
            if (k.dirty && n.value !== k.value) {
                n.value = k.value;
                n.dispatchEvent(new Event('input', { bubbles: true }));
                // 값을 코드로 넣으면 칸을 떠날 때 change가 나지 않아 설정 칸이 저장되지 않습니다.
                n.addEventListener('blur', () => { if (this.dirty.has(n)) n.dispatchEvent(new Event('change', { bubbles: true })); }, { once: true });
            }
            if (k.focus) { n.focus({ preventScroll: true }); try { if (k.sel?.[0] != null) n.setSelectionRange(...k.sel); } catch { /* number 칸 */ } n.scrollTop = k.top; }
        }
    }

    render() {
        if (!this.root) return;
        const s = this.app.settings();
        const win = h('div', { class: 'bmr-win', 'data-theme': s.ui.theme, role: 'dialog', 'aria-label': '비망록' },
            h('header', { class: 'bmr-head' },
                h('div', { class: 'bmr-title' }, icon('book', 20), h('strong', {}, '비망록'), h('span', { class: 'bmr-sub' }, `DIARY · v${VERSION}`)),
                h('div', { class: 'bmr-head-actions' },
                    h('button', { type: 'button', class: `bmr-btn bmr-ko${s.ui.ko ? ' on' : ''}`, 'aria-pressed': String(!!s.ui.ko), onclick: () => this.toggleKo() }, icon('languages', 16), h('span', {}, s.ui.ko ? '한국어' : 'English')),
                    btn('', () => this.close(), { cls: 'bmr-icon-btn', ic: 'x' }))),
            h('nav', { class: 'bmr-tabs' },
                ...[['story', '이야기', 'bookOpen'], ['records', '기록', 'list'], ['bonds', '인연', 'heart'], ['status', '상태', 'activity'], ['names', '이름', 'users'], ['preview', '미리보기', 'eye'], ['settings', '설정', 'sliders']].map(([id, label, ic]) =>
                    h('button', { type: 'button', class: `bmr-tab${this.tab === id ? ' on' : ''}`, onclick: () => { this.tab = id; this.render(); const b = this.root?.querySelector('.bmr-body'); if (b) b.scrollTop = 0; if (id === 'preview') this.runPreview(); } }, icon(ic, 16), h('span', {}, label)))),
            h('div', { class: 'bmr-body' }, this.safeTab(() => this.tab === 'story' ? this.storyTab() : this.tab === 'records' ? this.records() : this.tab === 'bonds' ? this.bondsTab() : this.tab === 'status' ? this.statusTab() : this.tab === 'names' ? this.namesTab() : this.tab === 'preview' ? this.preview() : this.settingsTab())));
        const scroll = this.root.querySelector('.bmr-body')?.scrollTop || 0;
        this.root.replaceChildren(win);
        const body = this.root.querySelector('.bmr-body');
        if (body) body.scrollTop = scroll;
        this.autoTranslate(this.app.visibleTexts?.() || []);
    }

    // ---------- 한국어 보기 ----------
    get koOn() { return !!this.app.settings().ui.ko; }
    /** 한국어 보기면 번역 캐시, 없으면 영어 그대로 */
    t(en) { if (!en || !this.koOn) return en; return this.app.ko(en) ?? en; }
    toggleKo() { const s = this.app.settings(); s.ui.ko = !s.ui.ko; this.app.ctx().saveSettingsDebounced(); this.render(); }
    autoTranslate(texts, force = false) {
        if (!force && (!this.koOn || !this.app.settings().read.autoTranslate)) return;
        if (this.app.translating() || !this.app.status().ready) return;
        const n = texts.filter(x => x && this.app.ko(x) === null).length;
        if (n) this.app.translateMissing(texts, { retry: force }).catch(() => {});
    }
    /** 번역 상태 줄(한국어 보기에서 아직 번역 안 된 글이 있을 때) */
    koBar() {
        if (!this.koOn) return null;
        const texts = this.app.visibleTexts();
        const n = new Set(texts.filter(x => x && this.app.ko(x) === null)).size;
        if (!n) return null;
        if (this.app.translating()) return h('p', { class: 'bmr-note' }, `번역 중… 남은 글 ${n}개. 끝나면 바로 바뀝니다.`);
        return h('div', { class: 'bmr-actions' }, btn(`번역하기 (${n}개)`, () => this.autoTranslate(texts, true), { ic: 'languages' }),
            h('span', { class: 'bmr-note' }, this.app.settings().read.autoTranslate ? '번역에 실패한 글이 있습니다. 다시 시도하세요.' : '자동 번역이 꺼져 있습니다.'));
    }

    // ---------- 이야기(A. 다시 열기) ----------
    storyTab() {
        const st = this.app.status();
        if (!st.chatId) return h('p', { class: 'bmr-empty' }, '채팅을 열면 그 채팅의 지난 이야기가 여기에 보입니다.');
        if (!st.ready) return h('p', { class: 'bmr-empty' }, st.message || '불러오는 중입니다.');
        const wrap = h('div', { class: 'bmr-stack' });
        const bar = this.koBar(); if (bar) wrap.append(bar);
        const r = this.app.recap();
        if (!r) { wrap.append(h('p', { class: 'bmr-empty' }, '아직 기록이 없습니다. 기록이 쌓이면 지난 이야기와 회차 목록이 여기에 생깁니다.')); return wrap; }
        wrap.append(this.recapBody(r, { inWindow: true }));

        wrap.append(this.episodeList(), this.plotCard());

        const brief = h('section', { class: 'bmr-card' }, h('h3', {}, '전략 브리핑'),
            h('p', { class: 'bmr-note' }, `지금 장면·상태창 확정값·인연록(못박기·관계선 포함)·최근 기록 ${this.app.settings().read.briefRecent}개·이름 명부를 마크다운 하나로 묶습니다. 다른 AI에 붙여 넣고 다음 전개를 상의할 때 씁니다. 한국어판은 번역 안 된 글을 먼저 번역합니다.`),
            h('div', { class: 'bmr-actions' },
                btn('한국어 복사·내려받기', () => this.exportBriefing('ko'), { ic: 'download', disabled: !!this.briefBusy }),
                btn('영어 원문 복사·내려받기', () => this.exportBriefing('en'), { ic: 'download', disabled: !!this.briefBusy })),
            this.briefBusy ? h('p', { class: 'bmr-note' }, '브리핑을 만드는 중입니다.') : null);
        wrap.append(brief);
        return wrap;
    }

    /** 회차 목록 — 권 > 막 > 회. 막에 아직 들지 않은 최근 회는 '진행 중' */
    episodeList() {
        const groups = this.app.groups(), eps = this.app.episodes(), li = this.app.layerInfo(), L = this.app.settings().layers;
        const card = h('section', { class: 'bmr-card' }, h('h3', {}, `회차 ${eps.length}개${li?.acts ? ` · 막 ${li.acts}개` : ''}${li?.volumes ? ` · 권 ${li.volumes}개` : ''}`),
            h('p', { class: 'bmr-note' }, L.enabled
                ? `기록 하나가 한 회입니다. 회 ${L.actMin}~${L.actMax}개를 장소·시간이 바뀌는 곳에서 끊어 막으로, 막 ${L.volSize}개를 권으로 묶습니다. 누르면 그 회가 시작하는 메시지로 이동합니다.`
                : '기록 하나가 한 회입니다. 막·권 묶기가 꺼져 있습니다(설정 → 계층 요약).'));
        if (L.enabled) {
            const busy = this.app.layersBusy();
            card.append(...[h('div', { class: 'bmr-actions small' },
                btn(busy ? '묶는 중…' : '지금 막·권 묶기', () => this.app.buildLayers(), { ic: 'refresh', disabled: busy || !(li?.nextActs || li?.nextVolumes) }),
                h('span', { class: 'bmr-note' }, li?.nextActs || li?.nextVolumes ? `묶을 수 있는 막 ${li.nextActs}개 · 권 ${li.nextVolumes}개` : '기록이 확정될 때 자동으로 묶습니다.')),
            li?.overlap ? h('div', { class: 'bmr-actions' },
                btn(busy ? '묶는 중…' : `최근 회와 겹친 막 ${li.overlap}개 다시 묶기`, () => this.app.regroupOverlap(), { ic: 'refresh', disabled: busy }),
                h('span', { class: 'bmr-note' }, '①에서 장 그대로 넣는 최근 회가 섞인 막은 통째로 접히지 못해 예산을 더 씁니다. 최근 회를 빼고 다시 묶습니다(서기 호출).')) : null].filter(Boolean));
        }
        const epItem = ep => h('li', { class: `bmr-ep${ep.stale ? ' stale' : ''}` },
            h('button', { type: 'button', class: 'bmr-ep-btn', onclick: () => this.app.jump(ep.from) },
                h('span', { class: 'bmr-ep-no' }, `${ep.no}화`),
                h('span', { class: 'bmr-ep-text' }, h('strong', {}, this.t(ep.title)), h('span', { class: 'bmr-note' }, this.t(ep.logline))),
                h('span', { class: 'bmr-meta' }, `#${ep.from}–#${ep.to}${ep.stale ? ' · 원문이 바뀜' : ''}`)));
        const layerHead = (label, x) => {
            const open = this.editing === x.id;
            const head = h('div', { class: 'bmr-layer-head' },
                h('span', { class: 'bmr-ep-no' }, label),
                h('span', { class: 'bmr-ep-text' }, h('strong', {}, this.t(x.title)), h('span', { class: 'bmr-note' }, this.t(logline(x)))),
                h('span', { class: 'bmr-meta' }, `#${x.from.i}–#${x.to.i}${x.edited ? ' · 고침' : ''}`));
            const tools = h('div', { class: 'bmr-actions small' },
                btn('', () => { this.editing = open ? null : x.id; this.render(); }, { cls: 'bmr-icon-btn', ic: 'pen' }),
                btn('', () => this.app.dropLayer(x.id), { cls: 'bmr-icon-btn', ic: 'trash' }));
            if (!open) return h('div', {}, head, h('details', { class: 'bmr-layer-sum' }, h('summary', {}, '요약 보기'), h('p', { class: 'bmr-summary' }, this.t(x.summary)), tools));
            const ta = h('textarea', { class: 'bmr-input', rows: '7' }); ta.value = this.koOn ? this.t(x.summary) : x.summary;
            return h('div', {}, head, ta, h('div', { class: 'bmr-actions small' },
                btn('저장', async () => { this.editing = null; if (this.koOn && this.app.ko(x.summary) !== null) await this.app.editKo({ type: 'entry', id: x.id }, ta.value); else await this.app.editLayer(x.id, ta.value); }, { ic: 'check' }),
                btn('취소', () => { this.editing = null; this.render(); }, { ic: 'x' })),
                h('p', { class: 'bmr-note' }, '지우면 그 막(권)은 다시 묶음 대기로 돌아가 다음 기록 확정 때 새로 묶습니다.'));
        };
        const actBlock = g => h('li', { class: 'bmr-layer act' }, layerHead(`${g.no}막`, g.item), h('ol', { class: 'bmr-episodes' }, ...[...g.eps].reverse().map(epItem)));
        const ol = h('ol', { class: 'bmr-layers' });
        for (const g of [...groups].reverse()) {
            if (g.kind === 'volume') ol.append(h('li', { class: 'bmr-layer volume' }, layerHead(`${g.no}권`, g.item), h('ol', { class: 'bmr-layers' }, ...[...g.children].reverse().map(actBlock))));
            else if (g.kind === 'act') ol.append(actBlock(g));
            else ol.append(h('li', { class: 'bmr-layer open' }, h('div', { class: 'bmr-layer-head' }, h('span', { class: 'bmr-ep-no' }, '진행 중'), h('span', { class: 'bmr-note' }, '아직 막으로 묶지 않은 회')), h('ol', { class: 'bmr-episodes' }, ...[...g.eps].reverse().map(epItem))));
        }
        card.append(ol);
        return card;
    }

    /** 약속·복선과 원작과 달라진 점 */
    plotCard() {
        const P = this.app.plot(), s = this.app.settings();
        const card = h('section', { class: 'bmr-card' }, h('h3', {}, '약속·복선 · 원작과 달라진 점'));
        if (!s.plot.enabled) { card.append(h('p', { class: 'bmr-note' }, '꺼져 있습니다(설정 → 약속·복선). 켜면 다음 기록부터 서기가 함께 적습니다.')); return card; }
        if (!P) return card;
        const open = P.threads.filter(t => t.status === 'open'), done = P.threads.filter(t => t.status === 'resolved');
        card.append(h('p', { class: 'bmr-note' }, `열림 ${open.length}개 · 풀림 ${done.length}개 · 달라진 점 ${P.divergences.length}개. 서기가 장마다 새로 생긴 것과 풀린 것을 적습니다. 열린 것과 달라진 점은 ① 덩어리 끝에 들어갑니다${s.plot.inject ? '' : '(지금은 넣지 않음)'}.`));
        const row = (x, kind) => {
            const isT = kind === 'thread';
            return h('li', { class: `bmr-plot${x.status === 'resolved' ? ' done' : ''}` },
                isT ? h('span', { class: 'bmr-chip' }, THREAD_LABEL[x.kind] || x.kind) : null,
                h('span', { class: 'bmr-plot-text' }, this.t(x.text), h('span', { class: 'bmr-meta' }, ` #${x.from}${x.resolvedAt != null ? `→#${x.resolvedAt}` : ''}${x.user ? ' · 직접 추가' : ''}${x.edited ? ' · 고침' : ''}`)),
                h('span', { class: 'bmr-actions small' },
                    isT ? btn(x.status === 'open' ? '풀림' : '다시 열기', () => this.app.editPlot(x.id, { status: x.status === 'open' ? 'resolved' : 'open' }), { ic: x.status === 'open' ? 'check' : 'refresh' }) : null,
                    btn('', async () => {
                        const c = this.app.ctx();
                        const cur = this.koOn ? this.t(x.text) : x.text;
                        const v = await c.callGenericPopup?.('고칠 내용', c.POPUP_TYPE?.INPUT ?? 3, cur);
                        if (typeof v !== 'string' || !v.trim() || v.trim() === cur) return;
                        if (this.koOn) await this.app.editKo({ type: 'plot', id: x.id }, v); else await this.app.editPlot(x.id, { text: v.trim() });
                    }, { cls: 'bmr-icon-btn', ic: 'pen' }),
                    btn('', () => this.app.editPlot(x.id, { hidden: true }), { cls: 'bmr-icon-btn', ic: 'eyeOff' })));
        };
        card.append(h('h4', {}, '열린 약속·복선'), open.length ? h('ul', { class: 'bmr-plots' }, ...[...open].reverse().map(t => row(t, 'thread'))) : h('p', { class: 'bmr-note' }, '없음'));
        if (done.length) card.append(h('details', {}, h('summary', {}, `풀린 것 ${done.length}개`), h('ul', { class: 'bmr-plots' }, ...[...done].reverse().map(t => row(t, 'thread')))));
        card.append(h('h4', {}, '원작과 달라진 점'), P.divergences.length ? h('ul', { class: 'bmr-plots' }, ...P.divergences.map(x => row(x, 'div'))) : h('p', { class: 'bmr-note' }, '없음(원작이 있는 캐릭터·세계일 때만 서기가 적습니다)'));
        card.append(h('h4', {}, '세계 사실'), P.world?.length ? h('ul', { class: 'bmr-plots' }, ...P.world.map(x => row(x, 'div'))) : h('p', { class: 'bmr-note' }, '없음(가져오기·인계로 들어오거나 직접 추가합니다)'));
        const kind = h('select', { class: 'bmr-input bmr-narrow' }, ...[...THREAD_KINDS.map(k => [k, THREAD_LABEL[k]]), ['divergence', '달라진 점'], ['world', '세계 사실']].map(([v, l]) => h('option', { value: v }, l)));
        const text = h('input', { class: 'bmr-input', type: 'text', placeholder: '영어로 쓰면 그대로, 한국어로 써도 됩니다' });
        card.append(h('div', { class: 'bmr-add' }, kind, text, btn('추가', () => {
            const v = text.value.trim(); if (!v) return;
            this.app.addPlot(['divergence', 'world'].includes(kind.value) ? kind.value : 'thread', kind.value, v);
        }, { ic: 'plus' })), h('div', { class: 'bmr-actions small' }, btn('고친 것 모두 되돌리기', () => this.app.restorePlot(), { ic: 'refresh' })),
        h('p', { class: 'bmr-note' }, '숨긴 항목은 목록과 주입에서 빠지고, 서기 기록을 다시 써도 남습니다. [되돌리기]는 숨김·풀림 표시·고친 글을 모두 서기 기록대로 돌립니다(직접 추가한 것은 남음).'));
        return card;
    }

    async exportBriefing(lang) {
        this.briefBusy = true; this.render();
        try {
            const text = await this.app.briefing(lang);
            let copied = true;
            try { await copyText(text); } catch { copied = false; }
            download(`bimangrok-briefing-${lang}-${new Date().toISOString().slice(0, 10)}.md`, text);
            globalThis.toastr?.success?.(copied ? '복사했고 파일로도 내려받았습니다.' : '파일로 내려받았습니다(클립보드 복사는 막혔습니다).', '비망록');
        } catch (e) { globalThis.toastr?.error?.(String(e?.message || e), '비망록'); }
        finally { this.briefBusy = false; this.render(); }
    }

    /** 지난 이야기 본문 — 창과 채팅 위 카드가 같이 씁니다. 카드는 항상 한국어(번역이 있으면). */
    recapBody(r, { inWindow = false } = {}) {
        const ko = x => (x ? this.app.ko(x) ?? x : x);
        const sc = r.scene;
        const box = h('section', { class: 'bmr-card bmr-recap-body' }, h('h3', {}, '지난 이야기'));
        if (sc) {
            const rows = [['장소', ko(sc.location)], ['작중 시간', ko(sc.time)], ['함께 있음', sc.present.join(', ')], ['진행 중', ko(sc.ongoing)]].filter(([, v]) => v);
            for (const [k, v] of rows) box.append(h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, k), h('span', {}, v)));
            for (const t of sc.transient) box.append(h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, `지금 · ${t.who}`), h('span', {}, ko(t.what))));
        }
        for (const e of r.entries) box.append(h('div', { class: 'bmr-field' },
            h('div', { class: 'bmr-entry-head' }, h('span', { class: 'bmr-range' }, `#${e.from.i}–#${e.to.i}`), h('strong', {}, ko(e.title))),
            h('p', { class: 'bmr-summary' }, ko(e.summary))));
        const missing = [sc?.location, sc?.ongoing, ...r.entries.flatMap(e => [e.title, e.summary])].filter(x => x && this.app.ko(x) === null).length;
        box.append(h('p', { class: 'bmr-meta' }, `전체 기록 ${r.total}개 중 최근 ${r.entries.length}개${sc ? ` · #${sc.at}까지` : ''}${missing ? (this.app.translating() ? ' · 번역 중' : ' · 일부는 아직 영어') : ''}`));
        if (!inWindow) box.append(h('div', { class: 'bmr-actions small' },
            btn('회차 목록', () => { this.closeRecap(); this.open('story'); }, { ic: 'list' }),
            missing && !this.app.translating() ? btn('번역하기', () => this.app.translateMissing(this.app.recapTexts(), { retry: true }), { ic: 'languages' }) : null,
            btn('닫기', () => this.closeRecap(), { ic: 'x' })));
        return box;
    }

    // 채팅을 열면 뜨는 작은 카드(창이 아닌 떠 있는 상자). 바깥을 눌러도 닫히지 않고 [닫기]로만 닫습니다.
    showRecap() {
        const r = this.app.recap();
        if (!r || !document.body?.append) return;
        this.closeRecap();
        this.recapEl = h('div', { class: 'bmr-recap', 'data-theme': this.app.settings().ui.theme, role: 'dialog', 'aria-label': '지난 이야기' });
        document.body.append(this.recapEl);
        this.refreshRecap();
    }
    refreshRecap() {
        if (!this.recapEl) return;
        const r = this.app.recap();
        if (!r) { this.closeRecap(); return; }
        this.recapEl.replaceChildren(this.recapBody(r));
    }
    closeRecap() { this.recapEl?.remove?.(); this.recapEl = null; }

    // ---------- 기록 ----------
    records() {
        const st = this.app.status();
        const wrap = h('div', { class: 'bmr-stack' });
        if (!st.chatId) return h('p', { class: 'bmr-empty' }, '채팅을 열면 그 채팅의 기록이 여기에 보입니다.');
        if (!st.ready) return h('p', { class: 'bmr-empty' }, st.message || '기록을 불러오는 중입니다.');
        const s = this.app.settings();
        const card = h('section', { class: 'bmr-card bmr-status' },
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '기록'), h('span', {}, `${st.entries}개${st.stale ? ` · 원문이 바뀐 기록 ${st.stale}개` : ''}`)),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '아직 기록 안 됨'), h('span', {}, st.pending ? `메시지 ${fmt(st.pending.count)}개 · 약 ${fmt(st.pending.tokens)}토큰(어림)` : '계산 중')),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '원문 유지'), h('span', {}, s.keep.tokens ? `최근 ${fmt(s.keep.tokens)}토큰 · 숨긴 원문 ${fmt(st.hidden)}개${s.keep.paused ? ' · 숨김 멈춤' : ''}` : `미설정 — 숨기지 않습니다${st.hidden ? ` (남은 숨김 ${fmt(st.hidden)}개는 곧 풉니다)` : ''}`)),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '서기'), h('span', {}, profileName(this.app.ctx(), s.scribe.profileId) + (s.scribe.fallbackProfileId ? ` → ${profileName(this.app.ctx(), s.scribe.fallbackProfileId)}` : ''))));
        if (!s.enabled) card.append(h('p', { class: 'bmr-note bmr-warn' }, '비망록이 꺼져 있습니다. 설정 탭에서 켜면 기록과 주입이 시작됩니다.'));
        if (s.keep.paused) card.append(h('p', { class: 'bmr-note bmr-warn' }, '숨김을 멈춘 상태입니다. 기록은 계속 쌓이지만 원문을 숨기지 않습니다.'));
        if (!s.keep.tokens) card.append(h('p', { class: 'bmr-note' }, '원문 유지 범위를 설정 탭에 토큰 수로 넣으면, 그보다 오래되고 기록된 원문을 채팅에서 숨기고 기록이 대신 들어갑니다. 비워 두면 기록만 쌓입니다.'));
        if (st.backlog) card.append(h('p', { class: 'bmr-note bmr-warn' }, `밀린 기록이 많아 자동 기록을 멈췄습니다. 아래 [밀린 기록 모두]로 시작하세요. 서기 호출은 약 ${fmt(st.backlogCalls)}회입니다.`));
        const actions = h('div', { class: 'bmr-actions' });
        if (st.running) {
            actions.append(h('span', { class: 'bmr-progress' }, st.progress ? `기록 중 ${st.progress.done}/${st.progress.total}` : '기록 중'), btn('중지', () => this.app.stop(), { ic: 'square' }));
        } else {
            actions.append(
                btn('지금 기록', () => this.app.runNow({ force: true }), { ic: 'play', disabled: !s.enabled }),
                btn('밀린 기록 모두', () => this.app.runNow({ force: false, all: true }), { ic: 'refresh', disabled: !s.enabled }));
        }
        if (s.keep.paused) actions.append(btn('숨김 다시 켜기', () => this.app.resumeHiding(), { ic: 'eye' }));
        else if (st.hidden) actions.append(btn('숨김 모두 풀기', () => this.app.pauseHiding(), { ic: 'eye', cls: 'danger' }));
        card.append(actions, h('p', { class: 'bmr-note' }, '[지금 기록]은 덜 찬 장까지 마지막 유저 메시지 앞까지 기록합니다. [밀린 기록 모두]는 다 찬 장만 차례로 기록합니다.'));
        wrap.append(card);

        wrap.append(this.carryCard(), this.importCard(), this.changesCard());
        const bar = this.koBar(); if (bar) wrap.append(bar);
        const list = this.app.diary()?.entries || [];
        if (!list.length) wrap.append(h('p', { class: 'bmr-empty' }, '아직 기록이 없습니다.'));
        for (const e of [...list].reverse()) wrap.append(this.entryCard(e));
        return wrap;
    }

    entryCard(e) {
        const card = h('article', { class: `bmr-card bmr-entry${e.stale ? ' stale' : ''}${e.empty ? ' empty' : ''}` });
        card.append(h('div', { class: 'bmr-entry-head' },
            h('span', { class: 'bmr-range' }, `#${e.from.i}–#${e.to.i}`),
            h('strong', {}, this.t(e.title) || ''),
            e.stale ? h('span', { class: 'bmr-badge' }, icon('alert', 14), '원문이 바뀜') : null,
            e.edited ? h('span', { class: 'bmr-badge soft' }, '직접 고침') : null));
        if (this.editing === e.id) {
            // 기록 중 창이 다시 그려져도 고치던 글이 사라지지 않게 draft에 붙잡아 둡니다.
            // 한국어 보기에서 고치면 한국어로 고치고, 저장할 때 그 항목만 영어로 다시 번역합니다.
            const koEdit = this.koOn && this.app.ko(e.summary) !== null;
            const ta = h('textarea', { class: 'bmr-input bmr-edit', rows: '8', oninput: ev => { this.draft = ev.target.value; } });
            ta.value = this.draft ?? (koEdit ? this.app.ko(e.summary) : e.summary);
            card.append(ta, koEdit ? h('p', { class: 'bmr-note' }, '한국어로 고치는 중입니다. 저장하면 이 기록만 영어로 다시 번역해 바꿉니다(기록은 영어로 보관).') : null, h('div', { class: 'bmr-actions' },
                btn('저장', () => { if (koEdit) { if (ta.value.trim() !== this.app.ko(e.summary)) this.app.editKo({ type: 'entry', id: e.id }, ta.value); } else this.app.editEntry(e.id, ta.value); this.editing = null; this.draft = null; this.render(); }, { ic: 'check', cls: 'primary' }),
                btn('취소', () => { this.editing = null; this.draft = null; this.render(); })));
        } else if (!e.empty) {
            card.append(h('p', { class: 'bmr-note bmr-logline' }, this.t(logline(e))), h('p', { class: 'bmr-summary' }, this.t(e.summary)));
            if (e.quotes?.length) card.append(h('ul', { class: 'bmr-quotes' }, ...e.quotes.map(q => h('li', {}, q))));
            const st = e.state || {};
            const sc = [this.t(st.location), this.t(st.time), (st.present || []).join(', '), this.t(st.ongoing)].filter(Boolean).join(' · ');
            if (sc) card.append(h('p', { class: 'bmr-scene' }, sc));
        }
        card.append(h('div', { class: 'bmr-meta' }, `${fmt(e.tokens)}토큰 · ${e.empty ? '내용 없음' : profileName(this.app.ctx(), e.profile)} · ${when(e.at)}`));
        if (this.editing !== e.id) {
            card.append(h('div', { class: 'bmr-actions small' },
                e.empty ? null : btn('편집', () => { this.editing = e.id; this.draft = null; this.render(); }, { ic: 'pen' }),
                btn('다시 기록', () => this.app.rerecord(e.id), { ic: 'refresh', disabled: this.app.status().running }),
                btn('삭제', () => this.app.deleteEntry(e.id), { ic: 'trash', cls: 'danger' })));
        }
        return card;
    }

    // ---------- 인연록 ----------
    bondsTab() {
        const st = this.app.status();
        if (!st.chatId) return h('p', { class: 'bmr-empty' }, '채팅을 열면 그 채팅의 인연록이 여기에 보입니다.');
        if (!st.ready) return h('p', { class: 'bmr-empty' }, st.message || '불러오는 중입니다.');
        const B = this.app.bonds(), s = this.app.settings();
        const wrap = h('div', { class: 'bmr-stack' });
        const bar = this.koBar(); if (bar) wrap.append(bar);
        if (!s.bonds.enabled) wrap.append(h('p', { class: 'bmr-note bmr-warn' }, '인연록이 꺼져 있습니다. 설정 탭에서 켜면 다음 기록부터 관계 변화를 함께 받습니다.'));
        const sc = B.scene;
        const scene = h('section', { class: 'bmr-card' }, h('h3', {}, '지금 장면'));
        if (!sc) scene.append(h('p', { class: 'bmr-note' }, '아직 기록이 없습니다.'));
        else {
            const rows = [['장소', this.t(sc.location)], ['작중 시간', this.t(sc.time)], ['함께 있음', sc.present.join(', ')], ['진행 중', this.t(sc.ongoing)]].filter(([, v]) => v);
            for (const [k, v] of rows) scene.append(h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, k), h('span', {}, v)));
            for (const t of sc.transient) scene.append(h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, `지금 · ${t.who}`), h('span', {}, this.t(t.what))));
            scene.append(h('p', { class: 'bmr-meta' }, `#${sc.at}까지의 기록 기준 · 「지금」 줄은 장면이 바뀌면 사라집니다`));
        }
        scene.append(h('p', { class: 'bmr-note' }, `인연록을 넣을 상대: ${B.present.join(', ') || '없음'}${sc?.present?.length ? '' : ' (기록에 함께 있는 인물이 없어 카드 인물로 대신함)'}`));
        wrap.append(scene);

        if (!B.bonds.length) wrap.append(h('p', { class: 'bmr-empty' }, '아직 인연록이 없습니다. v0.3부터 쓴 기록에서 관계 변화가 쌓입니다. 예전 기록은 [다시 기록]하면 채워집니다.'));
        const others = B.bonds.map(b => b.name);
        for (const b of B.bonds) wrap.append(this.bondCard(b, B, others));

        if (B.ties.length) {
            const ties = h('section', { class: 'bmr-card' }, h('h3', {}, '관계선'), h('p', { class: 'bmr-note' }, '유저가 아닌 인물끼리의 감정입니다. 둘 다 장면에 있을 때만 넣습니다.'));
            for (const t of B.ties) ties.append(h('div', { class: 'bmr-field' },
                h('div', { class: 'bmr-row' }, h('strong', {}, `${t.from} → ${t.to}`), h('span', {}, this.t(t.feeling))),
                t.note ? h('p', { class: 'bmr-note' }, this.t(t.note)) : null,
                t.calls ? h('p', { class: 'bmr-note' }, `호칭: 「${t.calls}」`) : null,
                h('p', { class: 'bmr-meta' }, `${t.at}${t.history.length ? ` · 이전: ${t.history.map(x => x.feeling).join(' → ')}` : ''}`),
                h('div', { class: 'bmr-actions small' }, btn('숨기기', () => this.app.hideTie(t.from, t.to), { ic: 'eyeOff' }))));
            wrap.append(ties);
        }
        wrap.append(h('div', { class: 'bmr-actions' }, btn('숨긴 항목 모두 되살리기', () => this.app.restoreItems(), { ic: 'refresh' })),
            h('p', { class: 'bmr-note' }, '숨기기와 글 고치기는 그 기록에 붙어 있어서, 해당 기록을 다시 쓰면 풀립니다. 오래 지켜야 할 것은 [못박기]로 옮기세요. 못박기는 서기가 바꾸지 못하고 기록을 다시 써도 남습니다.'));
        return wrap;
    }

    bondCard(b, B, others) {
        const inScene = B.present.includes(b.name);
        const card = h('section', { class: `bmr-card${inScene ? ' bmr-here' : ''}` },
            h('div', { class: 'bmr-entry-head' }, h('strong', {}, b.name), inScene ? h('span', { class: 'bmr-badge soft' }, '장면에 있음') : null, b.stage ? h('span', { class: 'bmr-badge' }, this.t(b.stage)) : null));
        if (b.stageHistory.length) card.append(h('p', { class: 'bmr-note' }, b.stageHistory.map(x => `${this.t(x.stage)}${x.why ? ` — ${this.t(x.why)}` : ''} (${x.at})`).join(' → ')));
        const addr = [b.callsUser && `${b.name} → ${B.userName || '유저'}: 「${b.callsUser}」`, b.userCalls && `${B.userName || '유저'} → ${b.name}: 「${b.userCalls}」`, b.selfRef && `${b.name} 자칭: 「${b.selfRef}」`].filter(Boolean);
        if (addr.length) card.append(h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '호칭'), h('span', {}, addr.join(' · '))));
        if (b.addressHistory.length > 2) card.append(h('p', { class: 'bmr-meta' }, `호칭 변화: ${b.addressHistory.map(x => `${x.prev || '—'} → ${x.form} (${x.at})`).join(' · ')}`));

        // 못박기
        const pins = h('div', { class: 'bmr-field' }, h('div', { class: 'bmr-label' }, '못박기'));
        for (const p of b.pins) pins.append(h('div', { class: 'bmr-row' }, h('span', {}, p.text), btn('', () => this.app.removePin(p.id), { ic: 'trash', cls: 'bmr-icon-btn danger' })));
        if (this.pinFor === b.name) {
            const inp = h('input', { class: 'bmr-input', placeholder: '예: 둘은 정혼한 사이다 / 서로 반말' });
            pins.append(inp, h('div', { class: 'bmr-actions small' },
                btn('저장', () => { this.pinFor = null; this.app.addPin(b.name, inp.value); }, { ic: 'check', cls: 'primary' }),
                btn('취소', () => { this.pinFor = null; this.render(); })));
        } else pins.append(h('div', { class: 'bmr-actions small' }, btn('못박기 추가', () => { this.pinFor = b.name; this.render(); }, { ic: 'pin' })));
        card.append(pins);

        // 항목
        if (b.items.length) {
            const box = h('div', { class: 'bmr-field' }, h('div', { class: 'bmr-label' }, `기록된 것 ${b.items.length}개`));
            for (const it of b.items.slice().reverse()) {
                const key = `${it.id}`;
                if (this.editingItem === key) {
                    const koEdit = this.koOn && this.app.ko(it.text) !== null, koText = koEdit ? this.app.ko(it.text) : null;
                    const ta = h('textarea', { class: 'bmr-input', rows: '3' }); ta.value = koEdit ? koText : it.text;
                    const kb = h('input', { class: 'bmr-input', value: (it.knownBy || []).join(', '), placeholder: '아는 사람(쉼표로). 비우면 제한 해제' });
                    box.append(ta, kb, koEdit ? h('p', { class: 'bmr-note' }, '한국어로 고치면 저장할 때 이 항목만 영어로 다시 번역합니다.') : null, h('div', { class: 'bmr-actions small' },
                        btn('저장', () => {
                            this.editingItem = null;
                            const knownBy = kb.value.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
                            if (koEdit && ta.value.trim() !== koText) { this.app.editItem(it.id, { knownBy }).then(() => this.app.editKo({ type: 'item', id: it.id }, ta.value)); }
                            else this.app.editItem(it.id, { text: koEdit ? it.text : ta.value.trim(), knownBy });
                        }, { ic: 'check', cls: 'primary' }),
                        btn('취소', () => { this.editingItem = null; this.render(); })));
                    continue;
                }
                box.append(h('div', { class: 'bmr-item' },
                    h('div', {}, h('span', { class: 'bmr-badge soft' }, FACT_LABEL[it.kind] || it.kind), ' ', this.t(it.text)),
                    h('p', { class: 'bmr-meta' }, `${it.at}${it.unconfirmed ? ' · 인지 미확인 (필터 사용 시 제외)' : it.knownBy?.length ? ` · 아는 사람: ${it.knownBy.join(', ')}` : ''}${it.edited ? ' · 직접 고침' : ''}`),
                    h('div', { class: 'bmr-actions small' },
                        btn('못박기', () => this.app.pinItem(b.name, it), { ic: 'pin' }),
                        btn('고치기', () => { this.editingItem = key; this.render(); }, { ic: 'pen' }),
                        btn('숨기기', () => this.app.hideItem(it.id), { ic: 'eyeOff' }))));
            }
            card.append(box);
        }
        if (b.lines.length) card.append(h('div', { class: 'bmr-field' }, h('div', { class: 'bmr-label' }, '기억할 대사'), h('ul', { class: 'bmr-quotes' }, ...b.lines.map(l => h('li', {}, l.text)))));
        if (b.scenes.length) card.append(h('div', { class: 'bmr-field' }, h('div', { class: 'bmr-label' }, `최근 장면 이력 ${b.scenes.length}개`), ...b.scenes.map(x => h('p', { class: 'bmr-note' }, `${x.at} · ${this.t(x.text)}`))));

        // 상대 시점 일기(읽기 전용, 주입 안 함)
        const j = this.app.journal(b.name), busy = this.app.journalBusy.has(b.name);
        const jr = h('div', { class: 'bmr-field' }, h('div', { class: 'bmr-label' }, `${b.name}의 일기`));
        if (j) {
            const open = this.openJournal === b.name;
            jr.append(h('p', { class: 'bmr-meta' }, `#${j.upTo}까지 · ${when(j.at)}${b.last > j.upTo ? ' · 그 뒤 기록이 더 있음' : ''}`),
                open ? h('div', { class: 'bmr-journal' }, j.text) : null);
            jr.append(h('div', { class: 'bmr-actions small' },
                btn(open ? '접기' : '펼치기', () => { this.openJournal = open ? null : b.name; this.render(); }, { ic: 'feather' }),
                btn(busy ? '쓰는 중…' : '다시 쓰기', () => this.app.writeJournal(b.name), { ic: 'refresh', disabled: busy })));
        } else jr.append(h('div', { class: 'bmr-actions small' }, btn(busy ? '쓰는 중…' : '일기 쓰기', () => { this.openJournal = b.name; this.app.writeJournal(b.name); }, { ic: 'feather', disabled: busy })),
            h('p', { class: 'bmr-note' }, `${b.name}이(가) 아는 것만으로, ${b.name}의 목소리로 한국어 일기를 씁니다. 읽기 전용이라 이야기에는 넣지 않습니다.`));
        card.append(jr);

        const merge = h('select', { class: 'bmr-input' }, h('option', { value: '' }, '같은 인물과 합치기…'), ...others.filter(n => n !== b.name).map(n => h('option', { value: n }, `${n}(으)로 합치기`)));
        card.append(h('div', { class: 'bmr-actions small' }, merge, btn('합치기', () => { if (merge.value) this.app.mergeBond(b.name, merge.value); }, { ic: 'users' })),
            h('p', { class: 'bmr-meta' }, '합치기는 이름 명부에 「다른 표기」로 넣어서 묶습니다(이름 탭에서 되돌릴 수 있음).'));
        return card;
    }

    // ---------- 상태 ----------
    statusTab() {
        const st = this.app.status();
        if (!st.chatId) return h('p', { class: 'bmr-empty' }, '채팅을 열면 그 카드의 상태창이 여기에 보입니다.');
        if (!st.ready) return h('p', { class: 'bmr-empty' }, st.message || '불러오는 중입니다.');
        const s = this.app.settings();
        const info = this.app.statusInfo();
        const wrap = h('div', { class: 'bmr-stack' });
        if (!s.status.enabled) wrap.append(h('p', { class: 'bmr-note bmr-warn' }, '상태창 연속성이 꺼져 있습니다. 설정 탭에서 켤 수 있습니다.'));
        const rule = info.rule;
        const ruleCard = h('section', { class: 'bmr-card' }, h('h3', {}, `상태창 규칙${info.name ? ` · ${info.name}` : ''}`));
        if (!info.key) ruleCard.append(h('p', { class: 'bmr-note' }, '카드를 찾지 못했습니다.'));
        else if (!rule) ruleCard.append(h('p', { class: 'bmr-note' }, '아직 규칙이 없습니다. 캐릭터 응답이 3개 이상 쌓이면 자동으로 감지합니다. 지금 감지하려면 [다시 감지]를 누르세요.'));
        else {
            const src = { auto: '자동 감지', imported: '붙여 넣은 규칙', manual: '직접 입력' }[rule.source] || rule.source;
            for (const b of rule.blocks) {
                ruleCard.append(h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, b.name), h('span', {}, src)),
                    h('pre', { class: 'bmr-pre' }, b.find),
                    h('p', { class: 'bmr-note' }, b.fields.length ? b.fields.map(f => `${f.key}(${{ number: '수치', time: '시간', text: '글' }[f.type] || '글'}${f.required ? '·필수' : ''})`).join(' · ') : '블록 안의 「칸: 값」 줄을 전부 읽습니다.'));
            }
        }
        ruleCard.append(h('div', { class: 'bmr-actions' },
            btn('다시 감지', () => this.app.redetect(), { ic: 'refresh', disabled: !info.key }),
            btn('AI 수정용 내보내기', () => this.exportRule(), { ic: 'copy', disabled: !info.key }),
            rule ? btn('규칙 지우기', () => this.app.clearRule(), { ic: 'trash', cls: 'danger' }) : null),
            h('p', { class: 'bmr-note' }, '감지가 틀리면 [AI 수정용 내보내기]를 누르세요. 규칙·최근 응답 예시·형식 설명이 담긴 글이 복사되고 파일로도 내려받아집니다. Claude나 GPT에 붙여 넣고 고칠 점을 적은 뒤, 답으로 받은 JSON을 아래에 붙여 넣으세요.'));
        const ta = h('textarea', { class: 'bmr-input', rows: '5', placeholder: '고친 규칙 JSON(코드 블록째 붙여 넣어도 됩니다)', oninput: e => { this.ruleDraft = e.target.value; } });
        ta.value = this.ruleDraft || '';
        ruleCard.append(ta, h('div', { class: 'bmr-actions' }, btn('시험해 보기', () => { this.ruleTry = this.app.tryRule(ta.value); this.render(); }, { ic: 'play', disabled: !info.key })));
        const t = this.ruleTry;
        if (t?.error) ruleCard.append(h('p', { class: 'bmr-note bmr-warn' }, t.error));
        else if (t?.rule) {
            ruleCard.append(h('p', { class: 'bmr-note' }, '최근 응답 3개를 이 규칙으로 읽은 결과입니다.'),
                ...t.preview.map((v, n) => h('pre', { class: 'bmr-pre' }, `예시 ${n + 1}: ${v ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(' | ') : '(상태창 없음)'}`)),
                h('div', { class: 'bmr-actions' }, btn('이 규칙 적용', () => { this.app.saveRule(t.rule); this.ruleTry = null; this.ruleDraft = ''; }, { ic: 'check', cls: 'primary' })));
        }
        wrap.append(ruleCard);

        const tr = info.tr;
        const vals = h('section', { class: 'bmr-card' }, h('h3', {}, '확정값'));
        if (!tr || !Object.keys(tr.confirmed).length) vals.append(h('p', { class: 'bmr-note' }, '아직 읽은 값이 없습니다.'));
        else {
            const KIND = { time: '시간 역행', missing: '칸 누락', jump: '수치 급변' };
            const SRC = { status: '상태창', ooc: 'OOC 정정', accepted: '인정함', manual: '직접 고침' };
            const keys = [...new Set([...info.fields.map(f => f.key), ...Object.keys(tr.confirmed)])].filter(k => tr.confirmed[k] || tr.anomalies[k]);
            for (const k of keys) {
                const c = tr.confirmed[k], a = tr.anomalies[k];
                const row = h('div', { class: `bmr-field${a ? ' bmr-anom' : ''}` },
                    h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, k), h('span', {}, c ? `${c.v}` : '—')),
                    c ? h('p', { class: 'bmr-meta' }, `#${c.i} · ${SRC[c.src] || c.src}`) : null);
                if (a) row.append(h('p', { class: 'bmr-note bmr-warn' }, `${KIND[a.kind]} (#${a.i}): ${a.kind === 'missing' ? '최신 상태창에 이 칸이 없음' : `최신 값 ${a.next}`} · ${this.app.settings().status.policy[a.kind] === 'correct' ? '정정 지시를 넣는 중' : '직전값을 참고로 넣는 중'}`),
                    a.kind !== 'missing' ? h('div', { class: 'bmr-actions small' }, btn(`인정 (${a.next})`, () => this.app.acceptValue(k), { ic: 'check' })) : null);
                if (this.editingKey === k) {
                    const inp = h('input', { class: 'bmr-input', value: c?.v || '' });
                    row.append(inp, h('div', { class: 'bmr-actions small' },
                        btn('저장', () => { this.app.setValue(k, inp.value); this.editingKey = null; }, { ic: 'check', cls: 'primary' }),
                        btn('취소', () => { this.editingKey = null; this.render(); })));
                } else row.append(h('div', { class: 'bmr-actions small' }, btn('고치기', () => { this.editingKey = k; this.render(); }, { ic: 'pen' })));
                vals.append(row);
            }
        }
        vals.append(h('p', { class: 'bmr-note' }, '채팅에서도 고칠 수 있습니다. 유저 메시지에 <OOC: HP=80, 시간=3일차 밤>·[ooc: …]·(OOC: …)처럼 쓰거나, 줄 맨 앞에 ooc: HP=80처럼 쓰면 그 시점부터 확정값이 바뀝니다(칸 이름은 규칙의 key나 aliases). 다락방 입력 번역을 써도 번역 전 원문을 함께 봅니다.'));
        wrap.append(vals);
        return wrap;
    }

    async exportRule() {
        try {
            const text = await this.app.exportRule();
            await copyText(text);
            download(`bimangrok-status-rule-${new Date().toISOString().slice(0, 10)}.md`, text);
            globalThis.toastr?.success?.('복사했고 파일로도 내려받았습니다.', '비망록');
        } catch (e) { globalThis.toastr?.error?.(String(e?.message || e), '비망록'); }
    }

    // ---------- 이름 ----------
    seedText(s) {
        const got = s.done ? `지금까지 ${s.people}명을 찾아 새 제안 ${s.added}개를 넣었습니다.` : '';
        const failed = s.failed ? `실패 ${s.failed}번.` : '';
        if (s.running) return { head: s.stopping ? '멈추는 중' : `서기에게 묻는 중 ${s.done + s.failed}/${s.total}`, note: [got, failed, '답이 올 때마다 저장하므로 중지해도 찾은 이름은 남습니다.'].filter(Boolean).join(' ') };
        if (s.done === s.total) return { head: `서기에게 묻기 끝 ${s.total}/${s.total}`, note: `${s.people}명을 찾아 새 제안 ${s.added}개를 넣었습니다.` };
        if (s.done || s.failed) return { head: `${s.done}/${s.total}까지 끝남`, note: [got, failed, s.left ? `아직 보내지 않은 요청 ${s.left}번.` : '', s.error ? `마지막 오류: ${s.error}` : ''].filter(Boolean).join(' ') };
        return { head: `항목 ${s.items}개 · 요청 ${s.total}번`, note: `인물 표시가 없거나 제목만 찾은 항목입니다. ${s.parallel > 1 ? `서기 연결 프로필로 ${s.parallel}개씩 함께 보냅니다.` : '지금 쓰는 연결로 하나씩 보냅니다. 설정에서 서기 연결 프로필을 고르면 여러 개를 함께 보내 더 빠릅니다.'}` };
    }

    /** 진행 글자만 바꿉니다. 창을 다시 그리면 고르던 칸과 누르던 버튼이 사라지기 때문입니다. */
    seedTick() {
        const s = this.app.seedState?.();
        if (!s || !this.seedEls?.head.isConnected) return;
        const t = this.seedText(s);
        this.seedEls.head.textContent = t.head; this.seedEls.note.textContent = t.note;
    }

    seedBox(s) {
        const t = this.seedText(s);
        const head = h('span', { class: 'bmr-progress', role: 'status' }, t.head), note = h('p', { class: 'bmr-note' }, t.note);
        this.seedEls = { head, note };
        const started = s.done || s.failed, all = s.done === s.total;
        return h('div', { class: 'bmr-test' },
            h('div', { class: 'bmr-actions small bmr-seed' }, head,
                s.running ? btn('중지', () => this.app.seedStop(), { ic: 'square' }) : null,
                !s.running && !all ? btn(!started ? '보내기' : s.left ? '이어서 보내기' : '실패한 요청 다시 시도', () => this.app.seedStart(), { ic: 'feather', cls: 'primary' }) : null,
                !s.running ? btn(started ? '닫기' : '취소', () => this.app.seedClose()) : null),
            note);
    }

    namesTab() {
        const st = this.app.status();
        if (!st.chatId) return h('p', { class: 'bmr-empty' }, '채팅을 열면 그 채팅의 이름 명부가 여기에 보입니다.');
        if (!st.ready) return h('p', { class: 'bmr-empty' }, st.message || '불러오는 중입니다.');
        const n = this.app.names();
        const KIND = { person: '인물', place: '장소', group: '세력·집단', term: '용어' };
        const wrap = h('div', { class: 'bmr-stack' });
        // 카드·로어북에서 이름 가져오기
        const ns = this.app.settings().names;
        const seed = h('section', { class: 'bmr-card' }, h('h3', {}, '카드·로어북에서 이름 가져오기'),
            h('p', { class: 'bmr-note' }, `카드(설명·성격·시나리오·첫 메시지), 카드 연결 로어북(없으면 카드 내장), 채팅 로어북, 작가 노트의 항목마다 앞 ${ns.seedLines}줄을 읽어 「이름:」「Name:」「True Name:」「姓名:」「字:」 같은 표시가 붙은 줄에서 인물 이름을 찾습니다. 모델은 부르지 않습니다. 전역 로어북·페르소나는 읽지 않습니다.`));
        const runSeed = async ai => {
            if (this.seeding) return;
            this.seeding = true; this.render();
            const chatId = st.chatId;
            try {
                const r = await this.app.seedNames({ ai, start: false });
                if (r) this.seedResult = { chatId, text: `항목 ${r.sources}개를 읽어 이름 후보 ${r.found}묶음을 찾았고 새 제안 ${r.added}개를 넣었습니다.${r.missed ? ` 표시가 없거나 미확인인 항목 ${r.missed}개.` : ''}` };
            } finally { this.seeding = false; this.render(); }
        };
        const job = this.app.seedState(), seedBusy = !!this.seeding || !!job?.running;
        seed.append(h('div', { class: 'bmr-actions' },
            btn(this.seeding ? '읽는 중…' : '가져오기', () => runSeed(ns.seedAI), { ic: 'download', cls: job ? '' : 'primary', disabled: seedBusy }),
            btn('표시 없거나 미확인인 항목은 서기에게', () => runSeed(true), { ic: 'feather', disabled: seedBusy })));
        if (this.seedResult?.chatId === st.chatId) seed.append(h('p', { class: 'bmr-note' }, this.seedResult.text));
        if (job) seed.append(this.seedBox(job));
        seed.append(h('p', { class: 'bmr-note' }, '두 번째 버튼은 표시가 없거나 제목만 찾은 항목의 앞 줄만 서기 연결로 보내 인물만 고르게 합니다(토큰이 듭니다). 요청 수를 먼저 보여 주고, [보내기]를 눌러야 시작합니다. 줄 수와 기본 동작은 설정 → 기록에서 바꿉니다.'));
        wrap.append(seed);

        const pend = h('section', { class: 'bmr-card' }, h('h3', {}, `제안 ${n.pending.length}개`));
        if (!n.pending.length) pend.append(h('p', { class: 'bmr-note' }, '서기가 기록할 때 명부에 없는 이름이나 다른 표기를 찾으면 여기에 제안합니다.'));
        const seeds = n.pending.filter(seedCanBulk).length;
        if (seeds > 1) pend.append(h('div', { class: 'bmr-actions small' }, btn(`카드·로어북 제안 ${seeds}개 모두 승인`, () => this.app.approveSeeds(), { ic: 'check' })));
        if (n.dropped && proposalCount(n) >= PROPOSAL_MAX) pend.append(h('p', { class: 'bmr-note bmr-warn' }, `서기 제안은 최근 ${PROPOSAL_MAX}개까지만 둡니다. 지금까지 오래된 제안 ${n.dropped}개를 뺐습니다.`));
        const shown = Math.max(PENDING_PAGE, this.pendShown || 0);
        for (const p of n.pending.slice(0, shown)) {
            const sel = h('select', { class: 'bmr-input' }, h('option', { value: '' }, '새 이름으로 등록'), ...n.list.map(e => h('option', { value: e.id }, `${e.canon}의 다른 표기로`)));
            sel.value = p.seed && !seedCanBulk(p) ? '' : (p.sameAs || '');
            const kwBoxes = (p.kw || []).map(k => ({ k, box: h('input', { type: 'checkbox', checked: false }) }));
            pend.append(h('div', { class: 'bmr-field' },
                h('div', { class: 'bmr-row' }, h('strong', {}, p.name), h('span', { class: 'bmr-meta' }, [KIND[p.kind], p.lang, p.seed === 'ai' ? '서기' : p.seed ? '카드·로어북' : ''].filter(Boolean).join(' · '))),
                p.seed && !seedCanBulk(p) ? h('p', { class: 'bmr-note bmr-warn' }, p.seedValidated ? '카드·제목에서 찾은 미확인 이름입니다. 인물인지 확인하세요. 모두 승인에는 들어가지 않습니다.' : '이전 방식으로 만든 제안입니다. 이름과 다른 표기를 직접 확인하세요. 모두 승인에는 들어가지 않습니다.') : null,
                p.forms?.length ? h('p', { class: 'bmr-note' }, `같은 사람: ${p.forms.join(', ')}`) : null,
                kwBoxes.length ? h('div', { class: 'bmr-note' }, '미확인 키워드: 실제 다른 이름만 선택하세요.', ...kwBoxes.map(({ k, box }) => h('label', { class: 'bmr-row' }, box, k))) : null,
                p.src?.length ? h('p', { class: 'bmr-meta' }, `출처: ${p.src.slice(0, 3).join(' · ')}${p.src.length > 3 ? ` 외 ${p.src.length - 3}` : ''}`) : null,
                p.sameAsText ? h('p', { class: 'bmr-note' }, `서기 판단: 「${p.sameAsText}」와 같은 이름`) : null,
                sel, h('div', { class: 'bmr-actions small' },
                    btn('승인', () => this.app.approveName(p.id, sel.value, { selectedKw: kwBoxes.filter(x => x.box.checked).map(x => x.k) }), { ic: 'check', cls: 'primary' }),
                    btn('무시', () => this.app.ignoreName(p.id), { ic: 'x' }))));
        }
        if (n.pending.length > shown) pend.append(h('div', { class: 'bmr-actions' }, h('span', { class: 'bmr-note' }, `${n.pending.length}개 중 ${shown}개를 보고 있습니다.`), btn(`${Math.min(PENDING_PAGE, n.pending.length - shown)}개 더 보기`, () => { this.pendShown = shown + PENDING_PAGE; this.render(); }, { ic: 'plus' })));
        wrap.append(pend);

        const list = h('section', { class: 'bmr-card' }, h('h3', {}, `명부 ${n.list.length}개`),
            h('p', { class: 'bmr-note' }, '대표 표기는 서기가 기록에 쓰는 이름입니다. 언어별 표기와 다른 표기(흔들린 표기)를 모아 두면 기록할 때 대표 표기로 맞춥니다.'),
            n.list.length > ROSTER_MAX ? h('p', { class: 'bmr-note' }, `명부가 ${ROSTER_MAX}개를 넘어, 기록할 구간에 나온 이름부터 서기에게 보냅니다.`) : null);
        const editor = e => {
            const d = { ...e, forms: { ...(e.forms || {}) }, variants: (e.variants || []).join(', ') };
            const inp = (v, on, ph) => h('input', { class: 'bmr-input', value: v || '', placeholder: ph, oninput: ev => on(ev.target.value) });
            const kind = h('select', { class: 'bmr-input', onchange: ev => { d.kind = ev.target.value; } }, ...Object.entries(KIND).map(([v, l]) => h('option', { value: v }, l)));
            kind.value = d.kind || 'person';
            return h('div', { class: 'bmr-field' },
                inp(d.canon, v => { d.canon = v; }, '대표 표기'), kind,
                ...['ko', 'zh', 'ja', 'en'].map(l => inp(d.forms[l], v => { d.forms[l] = v; }, { ko: '한국어', zh: '중국어', ja: '일본어', en: '영어' }[l])),
                inp(d.variants, v => { d.variants = v; }, '다른 표기(쉼표로 구분)'),
                h('div', { class: 'bmr-actions small' },
                    btn('저장', () => { this.editingName = null; this.app.saveName(d); }, { ic: 'check', cls: 'primary' }),
                    btn('취소', () => { this.editingName = null; this.render(); })));
        };
        if (this.editingName === 'new') list.append(editor({ kind: 'person' }));
        for (const e of n.list) {
            if (this.editingName === e.id) { list.append(editor(e)); continue; }
            const forms = ['ko', 'zh', 'ja', 'en'].map(l => e.forms?.[l] ? `${l} ${e.forms[l]}` : '').filter(Boolean).join(' · ');
            list.append(h('div', { class: 'bmr-field' },
                h('div', { class: 'bmr-row' }, h('strong', {}, e.canon), h('span', { class: 'bmr-meta' }, KIND[e.kind] || '')),
                forms ? h('p', { class: 'bmr-note' }, forms) : null,
                e.variants?.length ? h('p', { class: 'bmr-note' }, `다른 표기: ${e.variants.join(', ')}`) : null,
                h('div', { class: 'bmr-actions small' },
                    btn('편집', () => { this.editingName = e.id; this.render(); }, { ic: 'pen' }),
                    btn('삭제', () => this.app.deleteName(e.id), { ic: 'trash', cls: 'danger' }))));
        }
        list.append(h('div', { class: 'bmr-actions' }, btn('직접 추가', () => { this.editingName = 'new'; this.render(); }, { ic: 'plus' })));
        wrap.append(list);
        wrap.append(this.koCard(n));

        const copy = async (text, what) => {
            if (!text) { globalThis.toastr?.info?.(`${what}에 넣을 항목이 없습니다.`, '비망록'); return; }
            try { await copyText(text); globalThis.toastr?.success?.(`${what} 형식으로 복사했습니다.`, '비망록'); } catch (e) { globalThis.toastr?.error?.(String(e?.message || e), '비망록'); }
        };
        wrap.append(this.personaCard());
        wrap.append(h('section', { class: 'bmr-card' }, h('h3', {}, '다른 확장으로 보내기'),
            h('div', { class: 'bmr-actions' }, btn('인물 명부 복사(JSON)', () => copy(this.app.rosterJSON(), '다른 확장용 명부'), { ic: 'copy' })),
            h('p', { class: 'bmr-note' }, '인물 이름·별칭·한국어 표기·관계 단계·호칭과 지금 장면에 있는 인물을 JSON으로 복사합니다. 받는 확장 쪽에서 바로 읽게 하려면 그 확장이 globalThis.Bimangrok.roster()를 읽도록 고쳐야 합니다(비망록은 다른 확장을 고치지 않음).')));
        wrap.append(h('section', { class: 'bmr-card' }, h('h3', {}, '다락방으로 보내기'),
            h('div', { class: 'bmr-actions' },
                btn('용어집 복사', async () => {
                    const g = this.app.glossaryLines();
                    await copy(g.lines.join('\n'), '용어집');
                    if (g.skipped.length) globalThis.toastr?.warning?.(`주의 표기 ${g.skipped.length}줄은 뺐습니다: ${g.skipped.slice(0, 6).join(' · ')}${g.skipped.length > 6 ? ' …' : ''}`, '비망록', { timeOut: 9000 });
                }, { ic: 'copy' }),
                btn('이름 치환 복사', () => copy(this.app.substitutionText(), '이름 치환'), { ic: 'copy' })),
            h('p', { class: 'bmr-note' }, '용어집: 한국어 표기가 있는 항목을 「원어 = 한국어」 줄로(위 「한국어 표기」에서 주의가 붙은 표기는 뺌). 다락방 설정 › 용어집에 붙여 넣으세요. 이름 치환: 「다른 표기 → 대표 표기」 목록. 다락방 이름 치환에 항목별로 옮기세요. 다락방 설정은 비망록이 직접 고치지 않습니다.')));
        return wrap;
    }


    /** 한국어 표기 — 다락방 입력 번역이 이름을 짐작하지 않게 명부에 한국어 표기를 채웁니다. */
    koCard(n) {
        const missing = n.list.filter(e => !e.forms?.ko).length;
        const card = h('section', { class: 'bmr-card' }, h('h3', {}, '한국어 표기'),
            h('p', { class: 'bmr-note' }, `한국어 표기가 있어야 다락방 용어집으로 넘어갑니다(한국어로 쓴 이름이 명부의 원어로 번역되게). 비어 있는 항목 ${missing}개. 번역 연결로 제안을 받고, 고른 것만 넣습니다.`));
        const run = async all => {
            if (this.koBusy) return;
            this.koBusy = true; this.render();
            try {
                const r = await this.app.fillKo({ all });
                if (r) {
                    this.koFill = r.items.map(it => ({ ...it, pick: true })); this.koFillSeen = false;
                    if (!r.items.length) globalThis.toastr?.info?.(r.asked ? '받은 제안이 없습니다.' : '채울 항목이 없습니다.', '비망록');
                    else if (r.failed) globalThis.toastr?.warning?.(`${r.asked}개 중 ${r.failed}개는 제안을 받지 못했습니다.`, '비망록');
                }
            } finally { this.koBusy = false; this.render(); }
        };
        card.append(h('div', { class: 'bmr-actions' },
            btn(this.koBusy ? '받는 중…' : '빈 항목 채우기', () => run(false), { ic: 'feather', cls: 'primary', disabled: !!this.koBusy || !missing }),
            btn('모두 다시 제안', () => run(true), { ic: 'refresh', disabled: !!this.koBusy || !n.list.length })));
        if (this.koFill?.length) {
            const byId = new Map(n.list.map(e => [e.id, e]));
            const formsOfIt = it => [it.ko, ...Object.values(it.pairs || {})];
            const warnOf = () => {
                const ws = this.app.koWarnings(this.koFill.filter(it => it.pick).map(it => {
                    const e = byId.get(it.id);
                    return { id: it.id, forms: [...new Set([...(e ? [e.forms?.ko, ...(e.variants || []).filter(v => /[\uac00-\ud7a3]/.test(v))] : []), ...formsOfIt(it)].filter(Boolean))] };
                }));
                const m = new Map();
                for (const w of ws) { if (!m.has(w.id)) m.set(w.id, []); m.get(w.id).push(`「${w.form}」 ${w.note}`); }
                return m;
            };
            const warns = warnOf();
            // 처음 받았을 때 주의가 붙은 제안은 고르지 않은 상태로 둡니다.
            if (!this.koFillSeen) { for (const it of this.koFill) if (it.warn || warns.has(it.id)) it.pick = false; this.koFillSeen = true; }
            const box = h('div', { class: 'bmr-stack' });
            for (const it of this.koFill) {
                const e = byId.get(it.id);
                if (!e) continue;
                const cb = h('input', { type: 'checkbox', checked: !!it.pick, onchange: ev => { it.pick = ev.target.checked; } });
                const inp = h('input', { class: 'bmr-input', value: it.ko, oninput: ev => { it.ko = ev.target.value.trim(); } });
                const pairs = Object.entries(it.pairs || {});
                const notes = [it.warn, ...(warns.get(it.id) || [])].filter(Boolean);
                box.append(h('div', { class: 'bmr-field' },
                    h('label', { class: 'bmr-row' }, cb, h('strong', {}, e.canon), e.forms?.ko ? h('span', { class: 'bmr-meta' }, `지금 ${e.forms.ko}`) : null),
                    inp,
                    pairs.length ? h('p', { class: 'bmr-note' }, pairs.map(([a, b]) => `${a} → ${b}`).join(' · ')) : null,
                    notes.length ? h('p', { class: 'bmr-note bmr-warn' }, `주의: ${notes.join(' / ')}`) : null));
            }
            card.append(box, h('div', { class: 'bmr-actions' },
                btn('고른 것 넣기', async () => {
                    const picked = this.koFill.filter(it => it.pick && it.ko);
                    const k = await this.app.applyKo(picked, { replace: true });
                    globalThis.toastr?.success?.(`${k}개 항목에 한국어 표기를 넣었습니다.`, '비망록');
                    this.koFill = null; this.koFillSeen = false; this.render();
                }, { ic: 'check', cls: 'primary' }),
                btn('닫기', () => { this.koFill = null; this.koFillSeen = false; this.render(); }, { ic: 'x' })),
                h('p', { class: 'bmr-note' }, '주의가 붙은 제안은 처음엔 고르지 않은 상태입니다. 평범한 낱말과 같은 표기(예: 장수)는 용어집에 넣으면 그 낱말까지 이름으로 번역될 수 있습니다. 같은 한국어 표기를 쓰는 두 사람(예: 成氏·盛氏 둘 다 「성」)은 입력할 때 「성(成) 씨」처럼 한자를 붙이는 쪽이 확실합니다.'));
        }
        const cur = this.app.koWarnings();
        if (cur.length && !this.koFill?.length) card.append(h('p', { class: 'bmr-note bmr-warn' }, `주의 표기 ${cur.length}개(용어집 복사에서 뺌): ${cur.slice(0, 8).map(w => `${w.canon} 「${w.form}」 ${w.note}`).join(' / ')}${cur.length > 8 ? ' …' : ''}`));
        return card;
    }

    // ---------- v0.6: 인계 · 가져오기 · 변경 기록 · 페르소나 ----------
    carryCard() {
        const ci = this.app.carryInfo();
        const card = h('section', { class: 'bmr-card' }, h('h3', {}, '새 채팅 인계'));
        const desc = x => `인연 ${x.bonds}명 · 관계선 ${x.ties}개 · 열린 약속 ${x.threads}개 · 세계 사실 ${x.world}개 · 이름 ${x.names}개 · 줄거리 ${fmt(x.storyChars)}자`;
        if (ci.incoming) {
            card.append(h('p', { class: 'bmr-note' }, `같은 카드(${ci.card})의 다른 채팅에서 맡겨 둔 인계 묶음이 있습니다 · ${when(ci.incoming.at)}`), h('p', { class: 'bmr-note' }, desc(ci.incoming)),
                h('div', { class: 'bmr-actions' }, btn('이 채팅으로 받기', () => this.app.acceptCarry(), { ic: 'arrowRight' }), btn('받지 않기', () => this.app.declineCarry(), { ic: 'x' })),
                h('p', { class: 'bmr-note' }, '받으면 지난 줄거리가 ① 맨 앞에, 인연록·관계선이 밑바탕으로 들어갑니다. 이름·열린 약속·세계 사실·못박기는 이 채팅 기억에 복사됩니다(사건 기록은 새로 쌓임).'));
        }
        if (ci.received) card.append(h('p', { class: 'bmr-note' }, `이전 채팅(${ci.received.from})에서 이어받음 · ${when(ci.received.at)} · ${desc(ci.received)}`));
        card.append(h('div', { class: 'bmr-actions' },
            btn(ci.outgoing ? '인계 묶음 다시 만들기' : '새 채팅으로 인계 준비', () => this.app.prepareCarry(), { ic: 'feather', disabled: !ci.key }),
            ci.outgoing ? btn('맡긴 묶음 지우기', () => this.app.dropCarry(), { ic: 'trash' }) : null));
        card.append(h('p', { class: 'bmr-note' }, ci.outgoing ? `맡겨 둠 · ${when(ci.outgoing.at)} · ${desc(ci.outgoing)}. 같은 카드로 새 채팅을 열고 이 탭에서 받으세요.` : '지금까지의 기억(막·권으로 접은 줄거리, 인연록, 열린 약속, 세계 사실, 이름 명부)을 카드별로 한 묶음 맡겨 둡니다. 묶음은 카드마다 하나이고, 다시 만들면 바뀝니다.'));
        return card;
    }

    /** 상황별 권장 토큰. [적용]은 이 값들을 설정에 넣기만 하고, 나머지 설정은 그대로 둡니다. */
    tokenGuide(save) {
        const s = this.app.settings();
        const presets = [
            ['1:1 봇', '캐릭터 하나, 월드인포가 적은 채팅', { keep: 40000, batch: 6000, story: 6000, bonds: 2000, max: 8000 }],
            ['다인 봇 · 월드인포 많음', '등장인물이 여럿이고 로어북이 컨텍스트를 많이 쓰는 채팅', { keep: 30000, batch: 8000, story: 8000, bonds: 4000, max: 8000 }],
            ['장기 채팅', '메시지가 수백~수천 개 쌓인 채팅(막·권 요약 켜기 권장)', { keep: 30000, batch: 8000, story: 10000, bonds: 3000, max: 8000 }],
        ];
        const cur = { keep: s.keep.tokens, batch: s.record.batchTokens, story: s.inject.storyBudget, bonds: s.bonds.budget, max: s.scribe.maxTokens };
        const fmtv = v => (v ? Number(v).toLocaleString() : '—');
        const row = (name, desc, v) => h('div', { class: 'bmr-item' },
            h('div', { class: 'bmr-entry-head' }, h('strong', {}, name),
                btn('적용', () => {
                    s.keep.tokens = v.keep; s.record.batchTokens = v.batch; s.inject.storyBudget = v.story; s.bonds.budget = v.bonds; s.scribe.maxTokens = v.max;
                    save(); this.render(); globalThis.toastr?.success?.(`${name} 권장값을 넣었습니다.`, '비망록');
                }, { ic: 'check' })),
            h('p', { class: 'bmr-note' }, `${desc} — 원문 유지 ${fmtv(v.keep)} · 한 장 ${fmtv(v.batch)} · ① ${fmtv(v.story)} · ② ${fmtv(v.bonds)} · 서기 응답 ${fmtv(v.max)}`));
        return h('section', { class: 'bmr-card' }, h('h3', {}, '권장 토큰'),
            h('p', { class: 'bmr-note' }, `지금: 원문 유지 ${fmtv(cur.keep)} · 한 장 ${fmtv(cur.batch)} · ① ${fmtv(cur.story)} · ② ${fmtv(cur.bonds)} · 서기 응답 ${fmtv(cur.max)}`),
            ...presets.map(([n, d, v]) => row(n, d, v)),
            h('p', { class: 'bmr-note' }, '전체 컨텍스트가 64k 이하라면 원문 유지를 2만 안팎으로 줄이세요. 원문 유지·①·②를 바꾸면 그 요청 한 번은 캐시가 새로 잡힙니다.'));
    }

    importCard() {
        const card = h('section', { class: 'bmr-card' }, h('h3', {}, '가져오기 (다른 기억 요약 확장)'));
        const p = this.importing;
        if (!p) {
            const input = h('input', { type: 'file', accept: '.json,application/json,text/plain', style: 'display:none' });
            input.addEventListener('change', async () => {
                const f = input.files?.[0]; if (!f) return;
                const res = this.app.importPlan(await f.text());
                if (res.error) { globalThis.toastr?.error?.(res.error, '비망록'); return; }
                this.importing = res; this.importOpts = { replace: false, names: true, threads: true, world: true, pins: true, persona: true }; this.render();
            });
            card.append(input, h('div', { class: 'bmr-actions' }, btn('파일 고르기', () => { input.value = ''; input.click(); }, { ic: 'download' })), h('p', { class: 'bmr-note' }, '다른 기억 요약 확장의 내보내기 JSON을 고르면, 들어갈 내용을 먼저 보여 줍니다. 저장은 [가져오기]를 눌렀을 때만 합니다.'));
            return card;
        }
        const o = this.importOpts, st = p.stats, hasEntries = (this.app.diary()?.entries || []).length > 0;
        const check = (k, label) => h('label', { class: 'bmr-check' }, h('input', { type: 'checkbox', checked: o[k], onchange: e => { o[k] = e.target.checked; this.render(); } }), h('span', {}, label));
        card.append(...[
            h('p', {}, `다른 기억 요약 확장${p.chatId ? ` · ${p.chatId}` : ''}`),
            h('p', { class: 'bmr-note' }, `턴 ${fmt(st.turns)}개 → 장 ${st.entries}개 · 막 ${st.acts}개 · 인연 ${st.bonds}명 · 약속·복선 ${st.threads}개 · 세계 사실 ${st.world}개 · 이름 ${st.names}개 · 외형 못박기 ${st.pins}개`),
            ...p.warnings.map(w => h('p', { class: 'bmr-note bmr-warn' }, w)),
            p.entries[0] ? h('details', {}, h('summary', {}, '첫 장·마지막 장 미리 보기'), ...[p.entries[0], p.entries.at(-1)].map(e => h('div', { class: 'bmr-note' }, h('strong', {}, `#${e.from.i}–#${e.to.i} ${e.title}`), h('div', {}, e.summary.slice(0, 400) + (e.summary.length > 400 ? '…' : ''))))) : null,
            check('names', '이름 명부에 인물 넣기(표기·별칭)'), check('threads', '약속·복선(풀린 것 포함)'), check('world', '세계 사실'), check('pins', '인물 외형을 못박기로'),
            p.persona ? check('persona', `페르소나 공용 명부에 유저 인물(${p.persona.forms[0]}) 표기·외형 넣기(비어 있을 때만)`) : null,
            hasEntries ? check('replace', '기존 기록 바꾸기(이 채팅 기록·막·권을 지우고 가져온 것으로)') : null,
            h('div', { class: 'bmr-actions' },
                btn('가져오기', async () => { const ok = await this.app.applyImport(p, o); if (ok) { this.importing = null; this.render(); } }, { ic: 'download', disabled: hasEntries && !o.replace }),
                btn('취소', () => { this.importing = null; this.render(); }, { ic: 'x' })),
            h('p', { class: 'bmr-note' }, '가져온 장은 이 채팅 원문의 지문을 지금 기준으로 남겨, 원문을 고치면 평소처럼 「원문이 바뀜」이 됩니다. 변경 기록 위쪽의 [… 전으로 되돌리기]로 통째로 되돌릴 수 있습니다.')].filter(Boolean));
        return card;
    }

    changesCard() {
        const list = this.app.changes(), undo = this.app.canUndo();
        const card = h('details', { class: 'bmr-card' }, h('summary', {}, h('strong', {}, `변경 기록 ${list.length}개`)));
        if (undo) card.append(h('div', { class: 'bmr-actions' }, btn(`${undo.label} 전으로 되돌리기`, () => this.app.undoLast(), { ic: 'refresh', cls: 'danger' }), h('span', { class: 'bmr-meta' }, when(undo.at))));
        if (!list.length) { card.append(h('p', { class: 'bmr-note' }, '서기 기록·막·권·가져오기·인계가 바꾼 내용이 여기에 쌓입니다.')); return card; }
        const plot = this.app.plot();
        const threadText = id => plot?.threads.find(t => t.id === id)?.text || id;
        for (const ch of list.slice(0, 40)) {
            const box = h('details', { class: 'bmr-change' }, h('summary', {}, h('span', { class: 'bmr-chip' }, CHANGE_KIND[ch.kind] || ch.kind), ` ${ch.label} `, h('span', { class: 'bmr-meta' }, `${when(ch.at)} · ${ch.items.length}개`)));
            const ul = h('ul', { class: 'bmr-plots' });
            ch.items.slice(0, 60).forEach((it, k) => ul.append(h('li', { class: `bmr-plot${it.reverted ? ' done' : ''}` },
                h('span', { class: 'bmr-chip' }, ITEM_LABEL[it.type] || it.type),
                h('span', { class: 'bmr-plot-text' }, this.t(it.type === 'resolved' ? threadText(it.ref) : it.text)),
                REVERTIBLE.has(it.type) && !it.reverted ? h('span', { class: 'bmr-actions small' }, btn('되돌리기', () => this.app.revertItem(ch.id, k), { ic: 'refresh' })) : it.reverted ? h('span', { class: 'bmr-meta' }, '되돌림') : null)));
            if (ch.items.length > 60) ul.append(h('li', { class: 'bmr-meta' }, `… ${ch.items.length - 60}개 더`));
            box.append(ul);
            card.append(box);
        }
        card.append(h('p', { class: 'bmr-note' }, '장을 되돌리면 그 구간은 다음 기록 때 다시 씁니다. 인연 항목·약속·달라진 점은 숨김으로, 풀림은 다시 열림으로 되돌립니다. 관계 단계·호칭은 그 장을 되돌리거나 인연 탭에서 못박기로 고치세요.'));
        return card;
    }

    personaCard() {
        const { name, data } = this.app.persona();
        const card = h('section', { class: 'bmr-card' }, h('h3', {}, `페르소나 공용 명부${name ? ` · ${name}` : ''}`));
        if (!name) { card.append(h('p', { class: 'bmr-note' }, '페르소나를 고르면 여기에 보입니다.')); return card; }
        const forms = h('input', { class: 'bmr-input', type: 'text', value: (data?.forms || []).join(', '), placeholder: '다른 표기·별칭(쉼표로) — 예: 林青, 임청, 苏先生' });
        const look = h('textarea', { class: 'bmr-input', rows: '3', placeholder: '바뀌지 않는 외형(영어 권장)' });
        look.value = data?.appearance || '';
        card.append(forms, look, h('div', { class: 'bmr-actions' }, btn('저장', () => this.app.savePersona({ forms: forms.value, appearance: look.value }), { ic: 'check' })),
            h('p', { class: 'bmr-note' }, '같은 이름의 페르소나를 쓰는 모든 채팅에서 함께 씁니다. 표기는 서기 명부와 인연록 이름 맞추기에, 외형은 ① 맨 앞 <user_character>로 들어갑니다. 사건·관계는 채팅마다 따로입니다.'));
        return card;
    }

    // ---------- 미리보기 ----------
    async runPreview() {
        this.previewData = { loading: true };
        this.render();
        try { this.previewData = await this.app.preview(); } catch (e) { this.previewData = { error: String(e?.message || e) }; }
        if (this.tab === 'preview') this.render();
    }

    preview() {
        const d = this.previewData;
        const wrap = h('div', { class: 'bmr-stack' }, h('div', { class: 'bmr-actions' }, btn('다시 계산', () => this.runPreview(), { ic: 'refresh' })));
        if (!d || d.loading) { wrap.append(h('p', { class: 'bmr-empty' }, '계산 중입니다.')); return wrap; }
        if (d.error) { wrap.append(h('p', { class: 'bmr-empty bmr-warn' }, d.error)); return wrap; }
        const hp = d.hide, sp = d.sp;
        const yr = d.preset;
        wrap.append(h('section', { class: 'bmr-card' },
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '머리말 언어'), h('span', {}, `${d.lang.lang} (${d.lang.from})`)),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '프리셋'), h('span', {}, yr.found ? `감지 · 켜진 토글 ${yr.ids.length}개` : '감지 안 됨')),
            yr.found ? h('p', { class: 'bmr-note' }, `언어 ${yr.lang || '없음'} · 선택지 ${yr.choices ? '켬' : '끔'} · 사건 줄이기 ${yr.slowEvents ? '켬' : '끔'} · NPC 주도 ${yr.npcLead ? '켬' : '끔'} · 문서 삽입 ${yr.documents ? '켬' : '끔'}`) : null,
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '지금 비망록이 숨긴 원문'), h('span', {}, `${fmt(d.nowHidden)}개`)),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '다음 생성 때 숨길 범위'), h('span', {}, hp.desired.size ? `#${hp.from}–#${hp.to} (${fmt(hp.desired.size)}개)` : '없음')),
            hp.hid || hp.shown ? h('p', { class: 'bmr-note' }, `다음 생성 때 ${[hp.hid ? `${fmt(hp.hid)}개를 더 숨깁니다` : '', hp.shown ? `${fmt(hp.shown)}개를 다시 풉니다` : ''].filter(Boolean).join(' · ')}.`) : null,
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '남는 원문'), h('span', {}, hp.keep ? `약 ${fmt(hp.keptTokens)}토큰 / 설정 ${fmt(hp.keep)}` : '전부(원문 유지 미설정)')),
            hp.blockedBy !== null ? h('p', { class: 'bmr-note bmr-warn' }, `#${hp.blockedBy}부터는 아직 기록이 없어 숨기지 않습니다. 기록이 쌓이면 더 숨깁니다.`) : null,
            h('p', { class: 'bmr-note' }, '숨김은 생성을 시작할 때 맞춥니다. 비망록이 숨긴 메시지만 비망록이 다시 풀고, 직접 숨긴 메시지는 건드리지 않습니다.')));
        const ca = d.cache;
        if (ca) wrap.append(h('section', { class: 'bmr-card' },
            h('div', { class: 'bmr-entry-head' }, h('strong', {}, '캐시')),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '① 장면 요약'), h('span', {}, `고정 · 기억 판 ${fmt(ca.rev)}`)),
            h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '다음 생성'), h('span', {}, ca.changesNext ? '바뀜 — 이번 한 번 캐시 미적중' : '그대로 — 캐시 적중 예상')),
            ca.keep ? h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '보이는 원문'), h('span', {}, `약 ${fmt(ca.visible)} / 상한 ${fmt(ca.keep)} · 하한 ${fmt(ca.low)}`)) : null,
            ca.untilRecord !== null ? h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '다음 기록 확정까지'), h('span', {}, `약 ${fmt(ca.untilRecord)}토큰`)) : null,
            ca.deferred ? h('p', { class: 'bmr-note' }, '상한을 넘었지만 다음 기록 확정 때 함께 숨깁니다(미적중을 한 번으로 묶기).') : null));
        if (d.status !== undefined) wrap.append(this.block('상태창 연속성', d.status, d.statusTokens, `깊이 ${d.statusDepth} · 매 턴 바뀔 수 있는 작은 블록`, d.header));
        const lv = sp.levels || {};
        if (d.head) wrap.append(this.block('이전 채팅 · 페르소나', d.head, d.headTokens, '① 덩어리 맨 앞 · 인계·페르소나를 바꿀 때만 바뀜', d.header));
        wrap.append(this.block('① 장면 요약', sp.story, sp.storyTokens, `${[lv.volume ? `권 ${lv.volume}` : '', lv.act ? `막 ${lv.act}` : '', `장 ${lv.entry ?? sp.storyEntries}`].filter(Boolean).join(' · ')}${sp.brief?.length ? ` · 한 줄로 줄임 ${sp.brief.length}개` : ''}${sp.omitted ? ` · 예산 밖 ${sp.omitted}개 생략` : ''} · 깊이 ${d.depth} (남는 원문 바로 위)`, d.header));
        const budget = this.app.settings().inject.storyBudget;
        if (sp.brief?.length) wrap.append(h('p', { class: 'bmr-note' }, `① 최대 토큰(${fmt(budget)})을 넘어 ${sp.brief.map(x => `#${x.from}–#${x.to}`).join(', ')}은 한 줄 줄거리로 줄여 넣습니다.`));
        if (sp.omitted) wrap.append(h('p', { class: 'bmr-note bmr-warn' }, `한 줄로 줄여도 ① 최대 토큰(${fmt(budget)})을 넘어 #${sp.omittedRange.from}–#${sp.omittedRange.to}의 줄거리는 들어가지 않습니다. 설정에서 ① 최대 토큰을 늘리면 들어갑니다.`));
        if (d.bp) wrap.append(this.block('② 인연록', d.bp.text, d.bp.tokens, `상대 ${d.bp.present.join(', ') || '없음'} · ① 바로 아래 같은 덩어리`, d.header));
        if (d.bp?.dropped?.length) wrap.append(h('p', { class: 'bmr-note bmr-warn' }, `② 최대 토큰(${fmt(this.app.settings().bonds.budget)})을 넘어 ${d.bp.dropped.join(', ')}의 인연록은 들어가지 않습니다.`));
        if (d.bp?.over) wrap.append(h('p', { class: 'bmr-note bmr-warn' }, `못박기만으로 ② 최대 토큰(${fmt(this.app.settings().bonds.budget)})을 넘습니다. 못박기는 빼지 않으므로 줄이거나 토큰을 늘려 주세요.`));
        if (d.offstage && this.app.settings().bonds.mentioned.enabled) wrap.append(this.block('②\' 장면 밖 인물', d.offstage.text, d.offstage.tokens, `${d.offstage.names.length ? d.offstage.names.join(', ') : '최근 메시지에 나온 장면 밖 상대 없음'} · 깊이 ${this.app.settings().inject.sceneDepth} · 매 턴 바뀔 수 있음`, d.header));
        if (d.plot !== undefined) wrap.append(this.block('약속·복선 · 달라진 점', d.plot, d.plotTokens, '① 덩어리 끝 · 기억 판이 바뀔 때만 바뀜', d.header));
        const rc = d.recall, ss = this.app.settings().search;
        if (ss.enabled) {
            const sub = rc?.error ? `오류: ${rc.error}` : rc?.hits?.length ? `${rc.hits.map(x => `#${x.e.from.i} (${x.score.toFixed(2)})`).join(', ')} · 깊이 ${d.recallDepth} · 매 턴 바뀔 수 있음` : `깊이 ${d.recallDepth}`;
            wrap.append(this.block('찾은 기록 (마지막 생성 때)', rc?.text || '', d.recallTokens, sub, d.header));
            if (!rc?.text) wrap.append(h('p', { class: 'bmr-note' }, rc?.error ? `검색 오류로 넣지 않았습니다: ${rc.error}` : '마지막 생성 때 넣은 것이 없습니다. 숨긴 구간 중 ①에 장 그대로 들어가지 않은 기록에서만, 닮음 기준을 넘는 것만 넣습니다.'));
        }
        wrap.append(this.block('③ 마지막 장면 상태', d.scene, d.sceneTokens, `깊이 ${this.app.settings().inject.sceneDepth} · 기록이 확정될 때만 바뀜`, d.header));
        if (d.sceneSkip === 'visible') wrap.append(h('p', { class: 'bmr-note' }, `마지막 기록(#${d.sceneAt}까지)의 원문이 아직 보여서 넣지 않습니다${d.boundary !== null && d.boundary !== undefined ? ` (숨긴 원문 #${d.boundary}까지)` : ''}. 그 원문이 숨겨지면 넣습니다. 함께 있는 인물의 일시 상태만 들어갑니다.`));
        return wrap;
    }
    block(title, text, tokens, sub, header) {
        return h('section', { class: 'bmr-card' },
            h('div', { class: 'bmr-entry-head' }, h('strong', {}, title), h('span', { class: 'bmr-meta' }, text ? `${fmt(tokens)}토큰 · ${sub}` : '넣지 않음')),
            text ? h('pre', { class: 'bmr-pre' }, `${header}\n${text}`) : null);
    }

    // ---------- 서기 연결 시험 ----------
    testBlock() {
        const t = this.testState;
        const box = h('div', { class: 'bmr-field' },
            h('div', { class: 'bmr-actions' }, btn(t?.running ? '시험 중…' : '연결 시험', () => this.runTest(), { ic: 'play', disabled: !!t?.running })),
            h('p', { class: 'bmr-note' }, '짧은 예문 하나로 서기와 대체 프로필을 각각 따로 불러, 기록 형식(JSON)이 나오는지·거절하는지·이름을 원문 그대로 두는지 봅니다. 기억에는 저장하지 않습니다.'));
        for (const r of t?.results || []) {
            box.append(h('div', { class: `bmr-test ${r.ok ? 'ok' : 'bad'}` },
                h('div', { class: 'bmr-entry-head' }, icon(r.ok ? 'check' : 'alert', 14), h('strong', {}, `${r.role} · ${r.name}`), h('span', { class: 'bmr-meta' }, `${(r.ms / 1000).toFixed(1)}초`)),
                r.ok
                    ? [h('p', { class: 'bmr-note' }, `형식 정상${r.keepsNames ? ' · 이름 원문 유지' : ' · 이름이 원문(한글)으로 남지 않음 — 확인 필요'}`), h('p', { class: 'bmr-summary' }, `${r.title}\n${r.summary}`)]
                    : [h('p', { class: 'bmr-note bmr-warn' }, r.message), r.detail ? h('pre', { class: 'bmr-pre' }, r.detail) : null]));
        }
        if (t?.error) box.append(h('p', { class: 'bmr-note bmr-warn' }, t.error));
        return box;
    }

    async runTest() {
        this.testState = { running: true, results: this.testState?.results || [] };
        this.render();
        try { this.testState = { results: await this.app.testScribe() }; } catch (e) { this.testState = { error: String(e?.message || e) }; }
        if (this.root && this.tab === 'settings') this.render();
    }

    // ---------- 검색(Voyage) ----------
    searchSection(section, field, check, numInput, sel) {
        const s = this.app.settings(), S = s.search, info = this.app.searchInfo(), save = () => this.app.saveSettings();
        const key = h('input', { class: 'bmr-input', type: 'password', autocomplete: 'off', placeholder: 'pa-…', value: S.apiKey, onchange: e => { S.apiKey = e.target.value.trim(); save(); this.render(); } });
        const model = h('input', { class: 'bmr-input', type: 'text', list: 'bmr-voyage-models', value: S.model, onchange: e => { S.model = e.target.value.trim() || 'voyage-3.5-lite'; save(); this.render(); } });
        const t = this.searchTest;
        return section('검색 (Voyage)',
            check(S.enabled, '검색 켜기 — 숨긴 구간의 기록 중 지금 장면과 닮은 것을 따로 넣음', v => { S.enabled = v; }),
            field('API 키', key, '이 SillyTavern의 확장 설정에 그대로 저장됩니다. 브라우저에서 Voyage를 바로 부릅니다.'),
            field('모델', h('div', {}, model, h('datalist', { id: 'bmr-voyage-models' }, ...MODELS.map(m => h('option', { value: m }))))),
            field('벡터 크기', sel(String(S.dims), v => { S.dims = Number(v); }, [['256', '256'], ['512', '512 (기본)'], ['1024', '1024'], ['2048', '2048']]), '모델이나 크기를 바꾸면 기록을 다시 색인합니다.'),
            field('넣을 기록 수', numInput(S.topK, v => { S.topK = Number(v) || 3; }, { min: 1, max: 10 })),
            field('닮음 기준 (0~0.95)', numInput(S.minScore, v => { S.minScore = Math.min(0.95, Math.max(0, Number(v) || 0)); }, { min: 0, max: 0.95, step: 0.05 })),
            field('깊이', numInput(S.depth, v => { S.depth = Math.max(0, Number(v) || 0); }, { min: 0, max: 50 }), '매 턴 바뀔 수 있는 블록이라 ① 덩어리와 따로, 낮은 깊이에 둡니다. 이 블록 아래쪽만 캐시가 다시 계산됩니다.'),
            info ? h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '색인'), h('span', {}, `${fmt(info.indexed)}개${info.missing ? ` · 남은 ${fmt(info.missing)}개` : ''}${info.busy ? ' · 색인 중' : ''}`)) : null,
            h('div', { class: 'bmr-actions' },
                btn(t?.running ? '시험 중…' : '연결 시험', async () => { this.searchTest = { running: true }; this.render(); this.searchTest = await this.app.testSearch(); this.render(); }, { ic: 'play', disabled: !S.apiKey || !!t?.running }),
                info ? btn('지금 색인', () => this.app.indexNow(), { ic: 'refresh', disabled: !S.enabled || !S.apiKey || info.busy || !info.missing }) : null,
                info?.indexed ? btn('색인 지우기', () => this.app.clearIndex(), { ic: 'trash' }) : null),
            t && !t.running ? (t.ok
                ? h('p', { class: 'bmr-note' }, `연결됨 · ${(t.ms / 1000).toFixed(1)}초 · 벡터 ${t.dims} · 영어/한국어 예문 닮음 ${t.score.toFixed(2)}`)
                : h('div', {}, h('p', { class: 'bmr-note bmr-warn' }, t.message), t.detail ? h('pre', { class: 'bmr-pre' }, t.detail) : null)) : null,
            h('p', { class: 'bmr-note' }, '연결 시험이 「연결하지 못했습니다(CORS)」로 실패하면 브라우저 직접 호출이 막힌 것입니다. 그때는 서버 플러그인 방식이 필요합니다(아직 없음).'));
    }

    // ---------- 설정 ----------
    settingsTab() {
        const s = this.app.settings(), ctx = this.app.ctx();
        const save = () => { this.app.saveSettings(); };
        const profiles = listProfiles(ctx);
        const profileSelect = (value, onChange, emptyLabel) => {
            const sel = h('select', { class: 'bmr-input', onchange: e => onChange(e.target.value) },
                h('option', { value: '' }, emptyLabel), ...profiles.map(p => h('option', { value: p.id }, p.name)));
            sel.value = value;
            if (value && !profiles.some(p => p.id === value)) sel.append(h('option', { value, selected: true }, '(찾을 수 없는 프로필)'));
            return sel;
        };
        const numInput = (value, onChange, { min, max, step = 1, placeholder = '' } = {}) =>
            h('input', { class: 'bmr-input', type: 'number', min, max, step, placeholder, value: value ?? '', onchange: e => { onChange(e.target.value); save(); this.render(); } });
        const check = (value, label, onChange) => h('label', { class: 'bmr-check' },
            h('input', { type: 'checkbox', checked: value, onchange: e => { onChange(e.target.checked); save(); this.render(); } }), h('span', {}, label));
        const sel = (value, onChange, opts) => { const x = h('select', { class: 'bmr-input', onchange: e => { onChange(e.target.value); save(); this.render(); } }, ...opts.map(([v, l]) => h('option', { value: v }, l))); x.value = value; return x; };
        const field = (label, control, note) => h('div', { class: 'bmr-field' }, h('div', { class: 'bmr-label' }, label), control, note ? h('p', { class: 'bmr-note' }, note) : null);
        const section = (title, ...kids) => h('section', { class: 'bmr-card' }, h('h3', {}, title), ...kids);

        const lang = h('select', { class: 'bmr-input', onchange: e => { s.inject.headerLang = e.target.value; save(); } },
            ...[['auto', '자동 (프리셋 언어 토글 → 유저 입력 언어)'], ['ko', '한국어'], ['ja', '日本語'], ['zh', '中文'], ['en', 'English']].map(([v, n]) => h('option', { value: v }, n)));
        lang.value = s.inject.headerLang;
        const rules = h('textarea', { class: 'bmr-input', rows: '4', placeholder: '/<div class="status">[\\s\\S]*?<\\/div>/gi', onchange: e => { s.record.extraRegex = e.target.value; save(); this.render(); } });
        rules.value = s.record.extraRegex;
        const ruleErrors = parseRules(s.record.extraRegex).errors;

        return h('div', { class: 'bmr-stack' },
            section('기본',
                check(s.enabled, '비망록 켜기', v => { s.enabled = v; this.app.onToggle(); })),
            this.tokenGuide(save),
            this.importCard(),
            section('서기',
                field('연결 프로필', profileSelect(s.scribe.profileId, v => { s.scribe.profileId = v; save(); }, '지금 쓰는 연결'),
                    '기록을 쓰는 모델입니다. 연결 프로필(Connection Manager)에 만들어 둔 것을 고르면 프리셋 프롬프트 없이 그 프로필만 따로 부릅니다.'),
                field('대체 프로필', profileSelect(s.scribe.fallbackProfileId, v => { s.scribe.fallbackProfileId = v; save(); }, '없음'),
                    '서기가 거절하거나 형식이 깨졌을 때 한 번 더 부를 프로필입니다. 거절문은 저장하지 않습니다.'),
                this.testBlock(),
                field('최대 응답 토큰', numInput(s.scribe.maxTokens, v => { s.scribe.maxTokens = Number(v) || 8000; }, { min: 300, max: 32000, step: 500 }), '서기·번역·막·권 요약·일기에 같이 씁니다. 추론 모델은 생각에도 이 몫을 써서 작으면 응답이 잘려 오류가 납니다. 8000 권장.'),
                field('온도', numInput(s.scribe.temperature, v => { s.scribe.temperature = Number(v); }, { min: 0, max: 2, step: 0.05 })),
                check(s.scribe.reasoningOff, '추론 내용 받지 않기 (응답에 생각을 넣지 말라고 요청 — 생각 자체는 계속할 수 있음)', v => { s.scribe.reasoningOff = v; }),
                check(s.scribe.thinkOff, '서기 생각 끄기 (Custom 연결에 reasoning_effort: none — Ollama 등. 기록 정확도가 떨어질 수 있음)', v => { s.scribe.thinkOff = v; })),
            section('기록',
                field('한 장 분량 (토큰)', numInput(s.record.batchTokens, v => { s.record.batchTokens = Number(v) || 6000; }, { min: 1000, max: 40000, step: 500 }),
                    '아직 기록 안 된 원문이 이만큼 쌓이면, 다음 유저 입력을 보낼 때 장면 기록 하나를 씁니다. 리롤이 끝난 응답만 기록합니다.'),
                field('자동 기록 한도 (장 수)', numInput(s.record.autoLimitBatches, v => { s.record.autoLimitBatches = Number(v) || 3; }, { min: 1, max: 50 }),
                    '밀린 양이 이 장 수보다 많으면 자동 기록을 멈추고 기록 탭에서 직접 시작하게 합니다(긴 기존 채팅에서 서기 호출이 몰리지 않게).'),
                check(s.record.useOriginalInput, '다락방 입력 번역을 썼으면 번역 전 원문으로 유저 글 기록', v => { s.record.useOriginalInput = v; }),
                check(s.names.propose, '서기가 새 이름·표기를 제안 (이름 탭에서 승인)', v => { s.names.propose = v; }),
                check(s.names.provisional, '같은 사람이라는 제안은 승인 전에도 인연록에서 합치기 (예: 한서 = 韓瑞)', v => { s.names.provisional = v; }),
                h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '카드·로어북에서 읽을 앞 줄 수'),
                    h('input', { class: 'bmr-input', type: 'number', min: 1, max: 30, value: s.names.seedLines, onchange: ev => { s.names.seedLines = Math.min(30, Math.max(1, Number(ev.target.value) || 5)); } })),
                check(s.names.seedAI, '[가져오기]에서 표시 없거나 미확인인 항목도 서기에게 보낼 준비 (요청 수를 보고 [보내기]를 눌러야 시작, 토큰이 듦)', v => { s.names.seedAI = v; }),
                s.names.propose ? h('div', { class: 'bmr-row' }, h('span', { class: 'bmr-k' }, '제안받을 종류'),
                    ...[['person', '인물'], ['place', '장소'], ['group', '세력·집단'], ['term', '용어']].map(([k, l]) => check(s.names.kinds.includes(k), l, v => {
                        const set = new Set(s.names.kinds); v ? set.add(k) : set.delete(k); s.names.kinds = set.size ? [...set] : ['person'];
                    }))) : null,
                check(s.record.stripCodeBlocks, '``` 코드 블록 빼고 기록 (상태창을 코드 블록에 넣는 카드용)', v => { s.record.stripCodeBlocks = v; }),
                field('추가로 뺄 부분 (정규식, 한 줄에 하나)', rules,
                    ruleErrors.length ? `해석할 수 없는 줄: ${ruleErrors.join(' / ')}` : '선택지(<details>), 추론, HTML 태그, 이미지, <OOC: …>는 이미 뺍니다. 카드 상태창이 다른 모양이면 여기에 넣으세요.')),
            section('원문 유지',
                field('원문 유지 범위 (토큰)', numInput(s.keep.tokens, v => { s.keep.tokens = v === '' ? null : Math.max(1000, Math.round(Number(v)) || 0) || null; }, { min: 1000, max: 1000000, step: 1000, placeholder: '비워 두면 원문을 빼지 않음' }),
                    '최근 원문을 이 토큰 수만큼 남기고, 그보다 오래된 원문은 채팅에서 실제로 숨깁니다(유령 표시). 기록이 없거나 원문이 바뀐 구간은 숨기지 않습니다. 비우거나 비망록을 끄면 비망록이 숨긴 것만 다시 풉니다. 8만 토큰보다 짧게 잡는 것을 전제로 설계했습니다.'),
                field('숨김 여유폭 (토큰)', numInput(s.keep.slackTokens, v => { s.keep.slackTokens = v === '' ? null : Math.max(0, Math.round(Number(v)) || 0); }, { min: 0, max: 500000, step: 1000, placeholder: `비우면 두 장 분량 (${(s.record.batchTokens * 2).toLocaleString()})` }),
                    '남은 원문이 원문 유지 범위를 넘을 때만, (범위 − 여유폭)까지 한 번에 숨깁니다. 매 턴 조금씩 숨기면 대화 기록 전체가 매번 캐시 미적중이 되기 때문입니다. 경계는 새 기록이 확정된 생성에서만 옮깁니다.')),
            section('상태창 연속성',
                check(s.status.enabled, '상태창 읽기 켜기', v => { s.status.enabled = v; }),
                field('넣는 때', sel(s.status.inject, v => { s.status.inject = v; }, [['anomaly', '이상 값이 있을 때만'], ['always', '항상 확정값을 넣음'], ['off', '넣지 않음(창에 표시만)']])),
                field('깊이', numInput(s.status.depth, v => { s.status.depth = Number(v) || 0; }, { min: 0, max: 50 }), '낮을수록 응답 직전에 들어갑니다. 매 턴 바뀔 수 있는 작은 블록이라 낮은 깊이에 둡니다.'),
                ...[['time', '시간 역행'], ['missing', '칸 누락'], ['jump', '수치 급변']].map(([k, l]) =>
                    field(l, sel(s.status.policy[k], v => { s.status.policy[k] = v; }, [['correct', '정정 지시 (직전값으로 이어 쓰게)'], ['note', '참고만 (직전값을 함께 넣음)'], ['off', '감시 안 함']]))),
                field('급변 기준 (%)', numInput(Math.round(s.status.jumpRatio * 100), v => { s.status.jumpRatio = Math.max(1, Number(v) || 50) / 100; }, { min: 1, max: 1000, step: 5 }),
                    '직전값(또는 80/100의 100 같은 최대치) 대비 이 비율보다 크게 바뀌면 급변으로 봅니다. 참고만으로 둔 종류는 다음 상태창이 같은 새 값을 다시 쓰면 정상으로 인정합니다.')),
            section('인연록',
                check(s.bonds.enabled, '인연록 켜기 (서기가 관계 변화·관계선·장면의 일시 상태를 함께 기록)', v => { s.bonds.enabled = v; }),
                check(s.bonds.inject, '② 장면에 있는 상대의 인연록 넣기 (① 바로 아래)', v => { s.bonds.inject = v; }),
                check(s.bonds.filterKnowledge, '인지 범위 거르기 (아는 사람이 장면에 없으면 그 항목은 넣지 않음)', v => { s.bonds.filterKnowledge = v; }),
                field('상대마다 항목 수', numInput(s.bonds.itemsPerBond, v => { s.bonds.itemsPerBond = Number(v) || 12; }, { min: 1, max: 60 }), '숨긴 구간의 항목을 먼저 넣습니다. 원문이 아직 보이는 구간에서는 처음·약속·비밀만 몇 개 넣습니다.'),
                field('최근 장면 이력 개수', numInput(s.bonds.sceneHistory, v => { s.bonds.sceneHistory = Math.max(0, Number(v) || 0); }, { min: 0, max: 10 }),
                    '관계별로 최근 친밀한 장면의 행위·자세를 이만큼 넣어 같은 것을 되풀이하지 않게 합니다. 0이면 넣지 않습니다.'),
                check(s.bonds.mentioned.enabled, '②\' 장면 밖 인물도 요약으로 넣기 (최근 메시지에 이름이 나온 상대 — 관계 단계·호칭·못박기·항목 몇 개)', v => { s.bonds.mentioned.enabled = v; }),
                field('찾을 최근 메시지 수', numInput(s.bonds.mentioned.scan, v => { s.bonds.mentioned.scan = Number(v) || 4; }, { min: 1, max: 20 }), '지금 입력을 포함해 이만큼 거슬러 이름을 찾습니다. 명부의 다른 표기와 유저가 부르는 호칭도 찾습니다(주공·장군 같은 호칭뿐인 말과 한 글자 이름은 빼고).'),
                field('장면 밖 인물 최대 인원', numInput(s.bonds.mentioned.max, v => { s.bonds.mentioned.max = Number(v) || 2; }, { min: 1, max: 5 })),
                field('장면 밖 인물마다 항목 수', numInput(s.bonds.mentioned.items, v => { s.bonds.mentioned.items = Math.max(0, Number(v) || 0); }, { min: 0, max: 12 }),
                    '매 턴 바뀔 수 있어 ① 덩어리가 아니라 장면 상태와 같은 깊이에 따로 넣습니다(앞쪽 캐시는 그대로).'),
                field('② 최대 토큰', numInput(s.bonds.budget, v => { s.bonds.budget = Number(v) || 3000; }, { min: 300, max: 30000, step: 100 }),
                    '넘치면 항목 수를 줄이고, 그래도 넘치면 장면 이력과 대사를 줄입니다. 못박기는 항상 넣습니다.')),
            section('다시 열기',
                check(s.read.recapOnOpen, '채팅을 열면 지난 이야기 카드 띄우기', v => { s.read.recapOnOpen = v; }),
                field('카드에 넣을 최근 기록 수', numInput(s.read.recapEntries, v => { s.read.recapEntries = Number(v) || 3; }, { min: 1, max: 10 })),
                field('번역 프로필', profileSelect(s.translate.profileId, v => { s.translate.profileId = v; save(); this.render(); }, '서기 연결과 같음'),
                    '한국어 보기·지난 이야기 카드·전략 브리핑 한국어판, 한국어로 고친 기록의 영어 재번역에 쓰는 모델입니다. 싼 모델 프로필을 따로 골라 두면 서기 모델 토큰을 쓰지 않습니다. 실패·거절 때는 서기의 대체 프로필로 한 번 더 부릅니다.'),
                check(s.translate.thinkOff, '번역 때 생각 끄기 (Custom 연결에 reasoning_effort: none — Ollama 등. 빠르고 쌈. 모델에 따라 무시될 수 있음)', v => { s.translate.thinkOff = v; }),
                check(s.read.autoTranslate, '번역 안 된 글은 창·카드를 열 때 바로 번역 (끄면 [번역하기]를 누를 때만)', v => { s.read.autoTranslate = v; }),
                h('p', { class: 'bmr-note' }, '번역은 한 번 하면 기억 파일에 저장해 두고, 영어 기록이 바뀐 항목만 다시 번역합니다. 번역과 일기는 주입과 상관없어 캐시를 깨지 않습니다.'),
                field('전략 브리핑의 최근 기록 수', numInput(s.read.briefRecent, v => { s.read.briefRecent = Number(v) || 8; }, { min: 1, max: 100 })),
                field('상대 시점 일기에 넘길 최근 기록 수', numInput(s.read.journalEntries, v => { s.read.journalEntries = Number(v) || 12; }, { min: 1, max: 40 }))),
            section('계층 요약 (막·권)',
                check(s.layers.enabled, '막·권 묶기 켜기 (기록이 확정될 때 서기가 묶음)', v => { s.layers.enabled = v; }),
                field('막 하나의 회 수 (최소)', numInput(s.layers.actMin, v => { s.layers.actMin = Number(v) || 3; }, { min: 2, max: 20 })),
                field('막 하나의 회 수 (최대)', numInput(s.layers.actMax, v => { s.layers.actMax = Number(v) || 8; }, { min: 2, max: 40 }), '최소를 넘은 뒤 장면이 끝나거나 장소·날이 바뀌는 곳에서 끊고, 최대에 닿으면 끊습니다. 성적 장면이 이어지는 중에는 끊지 않습니다.'),
                field('권 하나의 막 수', numInput(s.layers.volSize, v => { s.layers.volSize = Number(v) || 5; }, { min: 2, max: 30 })),
                field('① 장 그대로 둘 최근 회 수', numInput(s.layers.recentEntries, v => { s.layers.recentEntries = Math.max(0, Number(v) || 0); }, { min: 0, max: 50 }), '숨긴 구간 중 남는 원문에 가까운 회는 자세한 장 기록으로, 그 앞은 막·권 요약으로 넣습니다.'),
                field('① 권으로 접지 않을 최근 막 수', numInput(s.layers.recentActs, v => { s.layers.recentActs = Math.max(0, Number(v) || 0); }, { min: 0, max: 30 }))),
            section('약속·복선 · 원작과 달라진 점',
                check(s.plot.enabled, '서기가 약속·복선·수수께끼·목표·갈등과 원작과 달라진 점을 함께 기록', v => { s.plot.enabled = v; }),
                check(s.plot.inject, '열린 것을 ① 덩어리 끝에 넣기', v => { s.plot.inject = v; }),
                check(s.plot.divergences, '원작과 달라진 점도 넣기', v => { s.plot.divergences = v; }),
                field('넣을 열린 항목 수', numInput(s.plot.maxThreads, v => { s.plot.maxThreads = Number(v) || 20; }, { min: 1, max: 100 })),
                field('묻힌 복선 기준 (회 수)', numInput(s.plot.buriedAfter, v => { s.plot.buriedAfter = Number(v) || 10; }, { min: 1, max: 200 }), '프리셋의 「사건 줄이기」가 켜져 있으면, 이만큼 지나도록 풀리지 않은 복선·수수께끼는 넣지 않습니다. 약속·목표·갈등은 그대로 넣습니다.')),
            this.searchSection(section, field, check, numInput, sel),
            section('새 채팅 인계',
                field('지난 줄거리 최대 토큰', numInput(s.handoff.budget, v => { s.handoff.budget = Math.max(1000, Number(v) || 8000); }, { min: 1000, max: 60000, step: 500 }), '인계 묶음을 만들 때 막·권으로 접은 줄거리를 이 안에 넣습니다. 받는 채팅에서는 ① 맨 앞에 들어갑니다.')),
            section('주입',
                check(s.inject.scene, '③ 마지막 장면 상태 넣기 (장소·시간·함께 있는 인물·일시 상태 — 그 기록의 원문이 숨겨졌을 때만)', v => { s.inject.scene = v; }),
                field('③ 깊이', numInput(s.inject.sceneDepth, v => { s.inject.sceneDepth = Number(v) || 0; }, { min: 0, max: 50 }), '기록이 확정될 때만 바뀌는 작은 블록입니다.'),
                check(s.inject.story, '① 장면 요약 넣기 (빠진 원문 자리, 남는 원문 바로 위)', v => { s.inject.story = v; }),
                field('① 최대 토큰', numInput(s.inject.storyBudget, v => { s.inject.storyBudget = Number(v) || 6000; }, { min: 500, max: 100000, step: 500 }),
                    '넘치면 오래된 기록부터 뺍니다. 막·권 요약으로 압축하는 기능은 v0.5에서 들어옵니다.'),
                field('머리말 언어', lang, '주입 맨 앞에 "참고용 기록, 응답은 ○○어로" 한 줄을 이 언어로 붙입니다. 기록 본문은 영어입니다.')));
    }
}
