// 비망록 · DIARY — SillyTavern 장기기억·요약 확장 (v0.1 뼈대)
import { KEY, VERSION, loadSettings } from './src/settings.js';
import { openDiary, writeFile } from './src/store.js';
import { Recorder, isStory, HIDE_FLAG } from './src/recorder.js';
import { hidePlan, storyPlan, clearPrompts, headerLang, sceneBlock, lastEntry, KEYS, HEADER } from './src/inject.js';
import { readYeokrin } from './src/preset.js';
import { DiaryWindow } from './src/ui.js';
import { profileName, testProfile } from './src/librarian.js';

const TAG = '[비망록]';
const ctx = () => SillyTavern.getContext();
const state = {
    settings: null, diary: null, chatId: null, loading: null, message: '',
    pending: null, backlogWarned: new Set(), staleWarned: false,
    appliedRev: null,   // 숨김 경계를 마지막으로 옮긴 때의 기억 판 번호
    injCache: null,     // { key, r } — 같은 판·같은 경계면 주입 문자열을 바이트 그대로 다시 씁니다
};
const bump = d => { d.rev = (d.rev || 0) + 1; };

function notify(type, msg, detail) {
    if (detail) console.warn(TAG, msg, detail);
    const body = detail ? `${msg}\n${String(detail).slice(0, 200)}` : msg;
    globalThis.toastr?.[type]?.(body, '비망록', { timeOut: type === 'error' ? 12000 : 6000, extendedTimeOut: 4000 });
}

async function saveDiary(diary) {
    try { await writeFile(ctx(), diary); } catch (e) { notify('error', '기억 파일 저장 실패', e?.message || e); throw e; }
}

const recorder = new Recorder({
    getCtx: ctx, getSettings: () => state.settings, save: saveDiary,
    onChange: () => { if (ui.isOpen) ui.render(); }, notify,
});

// ---------- 채팅 열기 ----------
async function askMoved(oldChat, newChat) {
    const c = ctx();
    const html = `<h3>비망록</h3><p>이 채팅의 기억은 다른 채팅 이름(<b>${escapeHtml(oldChat)}</b>)에서 만들어졌습니다.</p>
<p><b>분기</b>라면 기억을 복사해 이 채팅 전용으로 새로 만들고, <b>이름을 바꾼</b> 것이라면 기억을 이 채팅으로 옮깁니다.</p><p>창을 닫으면 이번에는 비망록을 쓰지 않습니다.</p>`;
    const r = await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM, '', { okButton: '분기: 복사', cancelButton: '이름 변경: 옮기기' });
    return r === 1 ? 'copy' : r === 0 ? 'move' : null;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]); }

async function loadChat() {
    const c = ctx();
    clearPrompts(c);
    recorder.stop();
    state.diary = null; state.pending = null; state.staleWarned = false; state.appliedRev = null; state.injCache = null;
    state.chatId = c.getCurrentChatId?.() || null;
    state.message = '';
    if (!state.chatId) { ui.render(); return; }
    const mine = state.chatId;
    state.loading = (async () => {
        try {
            const res = await openDiary(c, askMoved);
            if (ctx().getCurrentChatId?.() !== mine) return;
            if (!res) { state.message = '이번에는 이 채팅에서 비망록을 쓰지 않습니다. 채팅을 다시 열면 다시 묻습니다.'; return; }
            state.diary = res.diary;
            const stale = recorder.resolve(state.diary);
            if (stale) warnStale(stale);
        } catch (e) {
            state.message = `기억을 불러오지 못했습니다: ${e?.message || e}`;
            notify('error', '기억을 불러오지 못했습니다', e?.message || e);
        } finally { state.loading = null; ui.render(); refreshPending(); }
    })();
    await state.loading;
}

function warnStale(n) {
    if (state.staleWarned) return;
    state.staleWarned = true;
    notify('warning', `기록된 메시지 중 바뀐 곳이 있어 기록 ${n}개를 '원문이 바뀜'으로 표시했습니다. 그 구간은 다시 기록하기 전까지 숨기지 않습니다(이미 숨겼으면 풉니다).`);
}

async function refreshPending() {
    if (!state.diary) return;
    try { state.pending = await recorder.pending(state.diary); } catch { state.pending = null; }
    if (ui.isOpen) ui.render();
}

// ---------- 메시지 변화 ----------
async function onChanged() {
    if (!state.diary) return;
    const n = recorder.resolve(state.diary);
    if (n) { bump(state.diary); warnStale(n); try { await saveDiary(state.diary); } catch { /* 알림 이미 함 */ } reconcileSoon(); }
    refreshPending();
}

let autoTimer = null;
function onSent() {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(autoRecord, 800);
}

async function autoRecord() {
    if (!state.settings.enabled || recorder.running) return;
    if (state.loading) await state.loading;
    if (!state.diary) return;
    const p = await recorder.pending(state.diary);
    state.pending = p;
    const size = state.settings.record.batchTokens;
    if (p.tokens < size) { if (ui.isOpen) ui.render(); return; }
    if (p.tokens > size * state.settings.record.autoLimitBatches) {
        if (!state.backlogWarned.has(state.chatId)) {
            state.backlogWarned.add(state.chatId);
            notify('info', `아직 기록 안 된 원문이 약 ${p.tokens.toLocaleString()}토큰입니다. 요술봉 → 비망록 → [밀린 기록 모두]로 시작하세요. 자동 기록은 이 양이 줄면 다시 움직입니다.`);
        }
        if (ui.isOpen) ui.render();
        return;
    }
    await recorder.run(state.diary, { force: false });
    refreshPending();
}

// ---------- 생성 가로채기 ----------
const tokenCache = new Map();
async function count(text) {
    const k = text.length + ':' + text.slice(0, 64) + text.slice(-64);
    if (tokenCache.has(k)) return tokenCache.get(k);
    let n;
    try { n = await ctx().getTokenCountAsync(text); } catch { n = Math.ceil(text.length / 2.5); }
    if (tokenCache.size > 4000) tokenCache.clear();
    tokenCache.set(k, n);
    return n;
}

// ---------- 실제 숨김 ----------
// 비망록이 숨긴 메시지에는 extra.bimangrok_hidden 표시를 남깁니다. 다시 풀 때는 이 표시가 있는 것만 풉니다.
// 사용자가 직접 숨긴 메시지(/hide)는 건드리지 않고, 기록 대상에서도 빠집니다.
function lastHidden(chat) {
    for (let i = chat.length - 1; i >= 0; i--) if (chat[i]?.is_system && chat[i]?.extra?.[HIDE_FLAG] === true) return i;
    return null;
}
function setHidden(i, m, hide) {
    m.is_system = hide;
    if (hide) { m.extra = m.extra || {}; m.extra[HIDE_FLAG] = true; } else if (m.extra) delete m.extra[HIDE_FLAG];
    document.querySelector?.(`.mes[mesid="${i}"]`)?.setAttribute('is_system', String(hide));
}

let reconcileChain = Promise.resolve();
/**
 * 숨김을 원하는 상태로 맞춥니다. dry면 계산만 합니다.
 * 경계를 앞으로 옮기는 것은 새 기록이 확정된 뒤 첫 생성(또는 설정 변경)에서만 합니다 — 기록 확정과 숨김이 같은 생성에서 일어나 캐시 미적중이 한 번으로 끝나게.
 */
function reconcileHidden({ dry = false, force = false } = {}) {
    const job = reconcileChain.then(async () => {
        if (state.loading) await state.loading;
        const c = ctx(), d = state.diary, chat = c.chat || [];
        if (!d) return null;
        const chatId = c.getCurrentChatId?.();
        const stale = recorder.resolve(d);
        if (stale) { bump(d); warnStale(stale); saveDiary(d).catch(() => {}); }
        const current = new Set();
        chat.forEach((m, i) => { if (m?.is_system && m.extra?.[HIDE_FLAG] === true) current.add(i); });
        const allowMove = force || state.appliedRev === null || state.appliedRev !== (d.rev || 0);
        const hp = await hidePlan({ chat, isStory, covered: recorder.coverage(d), settings: state.settings, count, current, allowMove });
        // 계산하는 사이 다른 채팅으로 바뀌었으면 손대지 않습니다(SillyTavern은 같은 chat 배열을 다시 씁니다).
        if (ctx().getCurrentChatId?.() !== chatId || state.diary !== d) return null;
        let hid = 0, shown = 0;
        chat.forEach((m, i) => {
            const ours = m?.extra?.[HIDE_FLAG] === true, want = hp.desired.has(i);
            if (want && !m.is_system) { hid++; if (!dry) setHidden(i, m, true); }
            else if (!want && ours) { if (m.is_system) shown++; if (!dry) setHidden(i, m, false); }
        });
        hp.hid = hid; hp.shown = shown;
        if (!dry && (hp.moved || state.appliedRev === null)) state.appliedRev = d.rev || 0;
        if (!dry && (hid || shown)) {
            try { await c.saveChat(); } catch (e) { notify('error', '숨김 상태를 채팅에 저장하지 못했습니다', e?.message || e); }
            if (shown) console.info(TAG, `숨김 ${shown}개를 풀었습니다`);
        }
        return hp;
    });
    reconcileChain = job.catch(() => {});
    return job;
}
let reconcileTimer = null;
const reconcileSoon = (force = false) => { clearTimeout(reconcileTimer); reconcileTimer = setTimeout(() => reconcileHidden({ force }).then(() => ui.isOpen && ui.render()).catch(e => notify('error', '숨김 정리 오류', e?.message || e)), 600); };

async function onGenerationStarted(type, _opts, dryRun) {
    if (dryRun || type === 'quiet' || !state.settings?.enabled) return;
    try { await reconcileHidden(); } catch (e) { notify('error', '숨김 계산 중 오류가 나 이번에는 숨김을 바꾸지 않았습니다', e?.message || e); }
}

// ---------- 주입(생성 가로채기) ----------
// 고정 블록(①)은 기억 판 번호·숨김 경계·주입 설정이 같으면 이전 문자열을 그대로 씁니다.
// 매 턴 바뀌는 글자(턴 번호, 상대 시간, 언어 재판정 등)가 끼지 않게 — 프롬프트 캐시가 깨지지 않습니다.
async function buildInjection(boundary, { peek = false } = {}) {
    const c = ctx(), s = state.settings, d = state.diary;
    const key = JSON.stringify([d.id, d.rev || 0, boundary, s.inject, s.keep.tokens]);
    if (state.injCache?.key === key) return { ...state.injCache.r, cached: true };
    const sp = await storyPlan({ entries: d.entries, boundary, settings: s, count });
    const lang = headerLang(c, s);
    const header = HEADER[lang.lang] || HEADER.en;
    const last = s.inject.scene ? lastEntry(d.entries) : null;
    const scene = last ? sceneBlock(last) : '';
    const r = { sp, lang, header, scene, rev: d.rev || 0, since: Date.now() };
    if (!peek) state.injCache = { key, r };
    return { ...r, cached: false };
}

globalThis.bimangrokInterceptor = async function (chat, contextSize, abort, type) {
    const c = ctx();
    try {
        clearPrompts(c);
        if (!state.settings?.enabled || type === 'quiet') return;
        if (state.loading) await state.loading;
        if (!state.diary || !state.diary.entries.length) return;
        const r = await buildInjection(lastHidden(c.chat || []));
        // 숨긴 메시지는 이미 chat(프롬프트 사본)에 없으므로, 깊이 = 남은 메시지 수 → 남는 원문 바로 위
        if (r.sp.story) c.setExtensionPrompt(KEYS.story, `${r.header}\n${r.sp.story}`, 1, chat.length, false, 0);
        if (r.scene) c.setExtensionPrompt(KEYS.scene, `${r.header}\n${r.scene}`, 1, state.settings.inject.sceneDepth, false, 0);
    } catch (e) {
        console.error(TAG, '주입 계산 오류', e);
        notify('error', '주입 계산 중 오류가 나 이번 요청에는 비망록을 넣지 않았습니다', e?.message || e);
        clearPrompts(c);
    }
};

// ---------- 창에서 쓰는 동작 ----------
const app = {
    ctx, settings: () => state.settings, diary: () => state.diary,
    // 원문 유지 범위·켜기를 바꾸면 숨김을 바로 다시 맞춥니다(비우거나 끄면 비망록이 숨긴 것을 모두 풉니다).
    saveSettings: () => { ctx().saveSettingsDebounced(); reconcileSoon(true); },
    onToggle: () => { ctx().saveSettingsDebounced(); if (!state.settings.enabled) { recorder.stop(); clearPrompts(ctx()); } reconcileSoon(true); },
    refreshPending,
    status: () => {
        const d = state.diary, p = state.pending, size = state.settings.record.batchTokens;
        const backlog = !!(p && p.tokens > size * state.settings.record.autoLimitBatches);
        return {
            chatId: state.chatId, ready: !!d, message: state.message,
            entries: d?.entries.filter(e => !e.empty).length || 0, stale: d?.entries.filter(e => e.stale).length || 0,
            pending: p, backlog, backlogCalls: p ? Math.floor(p.tokens / size) : 0,
            running: recorder.running, progress: recorder.progress,
            hidden: (ctx().chat || []).filter(m => m?.is_system && m.extra?.[HIDE_FLAG] === true).length,
        };
    },
    runNow: async ({ force, all }) => {
        if (!state.diary || recorder.running) return;
        if (all) {
            const c = ctx(), p = await recorder.pending(state.diary), size = state.settings.record.batchTokens;
            if (p.tokens < size) { notify('info', '꽉 찬 묶음이 없습니다. 덜 찬 부분까지 쓰려면 [지금 기록]을 누르세요.'); return; }
            const calls = Math.floor(p.tokens / size);
            const html = `<h3>밀린 기록 시작</h3>
<p>아직 기록 안 된 메시지 <b>${p.count.toLocaleString()}개</b>, 약 <b>${p.tokens.toLocaleString()}토큰</b>(어림)입니다.</p>
<p>묶음 ${size.toLocaleString()}토큰 기준으로 사서를 약 <b>${calls.toLocaleString()}회</b> 부릅니다. 사서: ${escapeHtml(profileName(c, state.settings.librarian.profileId))}</p>
<p>도중에 [중지]로 멈출 수 있고, 멈춘 곳부터 다시 이어 씁니다.</p>`;
            const r = await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM, '', { okButton: '시작', cancelButton: '취소' });
            if (r !== 1) return;
        }
        const n = await recorder.run(state.diary, { force: !!force, max: all || force ? Infinity : 1 });
        if (n) notify('success', `기록 ${n}개를 썼습니다.`);
        else if (!recorder.running && !recorder.lastError) {
            const p = await recorder.pending(state.diary);
            if (!p.count) notify('info', '기록할 메시지가 없습니다. 마지막 유저 메시지 앞까지만 기록합니다.');
            else if (!force) notify('info', '꽉 찬 묶음이 없습니다. 덜 찬 부분까지 쓰려면 [지금 기록]을 누르세요.');
        }
        refreshPending();
    },
    stop: () => recorder.stop(),
    testLibrarian: async () => {
        const s = state.settings, c = ctx();
        const ids = [s.librarian.profileId];
        if (s.librarian.fallbackProfileId && s.librarian.fallbackProfileId !== s.librarian.profileId) ids.push(s.librarian.fallbackProfileId);
        const out = [];
        for (const id of ids) out.push({ id, name: profileName(c, id), role: out.length ? '대체' : '사서', ...(await testProfile(c, s, id)) });
        return out;
    },
    pauseHiding: async () => {
        const c = ctx();
        const r = await c.callGenericPopup('<p>비망록이 숨긴 메시지를 모두 풀고, [숨김 다시 켜기]를 누를 때까지 숨기지 않습니다. 기록과 원문 유지 범위 설정은 그대로입니다.</p><p>숨김을 풀면 다음 생성부터 원문이 전부 다시 들어가 토큰이 늘어납니다.</p>', c.POPUP_TYPE.CONFIRM, '', { okButton: '모두 풀기', cancelButton: '취소' });
        if (r !== 1) return;
        state.settings.keep.paused = true; c.saveSettingsDebounced();
        await reconcileHidden({ force: true });
        notify('success', '비망록이 숨긴 메시지를 모두 풀었습니다.');
        ui.render();
    },
    resumeHiding: async () => {
        state.settings.keep.paused = false; ctx().saveSettingsDebounced();
        notify('info', '숨김을 다시 켰습니다. 다음 생성 때부터 숨깁니다.');
        ui.render();
    },
    editEntry: async (id, summary) => {
        const e = state.diary?.entries.find(x => x.id === id);
        if (!e || !summary.trim()) return;
        e.summary = summary.trim(); e.edited = true; bump(state.diary);
        try { await saveDiary(state.diary); } catch { /* 알림 이미 함 */ }
    },
    deleteEntry: async id => {
        const c = ctx();
        const ok = await c.callGenericPopup('<p>이 기록을 지울까요? 그 구간은 아직 기록 안 된 상태로 돌아가 다음 기록 때 다시 씁니다.</p>', c.POPUP_TYPE.CONFIRM, '', { okButton: '지우기', cancelButton: '취소' });
        if (ok !== 1 || !state.diary) return;
        state.diary.entries = state.diary.entries.filter(x => x.id !== id); bump(state.diary);
        try { await saveDiary(state.diary); } catch { /* 알림 이미 함 */ }
        ui.render(); refreshPending(); reconcileSoon();
    },
    rerecord: async id => {
        if (!state.diary || recorder.running) return;
        state.diary.entries = state.diary.entries.filter(x => x.id !== id); bump(state.diary);
        ui.render();
        await recorder.run(state.diary, { force: true, max: 1 });
        refreshPending(); reconcileSoon();
    },
    preview: async () => {
        if (state.loading) await state.loading;
        if (!state.diary) throw new Error(state.message || '채팅을 열어 주세요.');
        const c = ctx(), chat = c.chat || [];
        const hp = await reconcileHidden({ dry: true });
        if (!hp) throw new Error('채팅이 바뀌었습니다. 다시 계산하세요.');
        const boundary = hp.desired.size ? Math.max(...hp.desired) : null;
        const r = await buildInjection(boundary, { peek: true });
        const p = state.pending, size = state.settings.record.batchTokens;
        const cache = {
            storyFixed: true, rev: d0rev(), changesNext: !r.cached || hp.moved,
            untilRecord: p ? Math.max(0, size - p.tokens) : null,
            visible: hp.visibleTokens, keep: hp.keep, low: hp.low, deferred: hp.deferred,
        };
        const nowHidden = chat.reduce((a, m) => a + (m?.is_system && m.extra?.[HIDE_FLAG] === true ? 1 : 0), 0);
        const remaining = chat.filter(m => !m?.is_system).length - hp.hid + hp.shown;
        return {
            hide: hp, nowHidden, sp: r.sp, lang: r.lang, header: r.header, depth: Math.max(0, remaining),
            scene: r.scene, sceneTokens: r.scene ? await count(r.scene) : 0, yeokrin: readYeokrin(c), cache,
        };
    },
};
const d0rev = () => state.diary?.rev || 0;
const ui = new DiaryWindow(app);

// ---------- 시작 ----------
(function init() {
    const c = ctx();
    state.settings = loadSettings(c);
    const ev = c.eventSource, T = c.eventTypes || c.event_types;
    ev.on(T.CHAT_CHANGED, () => { loadChat(); });
    ev.on(T.MESSAGE_SENT, onSent);
    ev.on(T.GENERATION_STARTED, onGenerationStarted);
    for (const t of [T.MESSAGE_EDITED, T.MESSAGE_SWIPED, T.MESSAGE_DELETED, T.MESSAGE_SWIPE_DELETED]) if (t) ev.on(t, () => onChanged());
    ui.registerMenu();
    console.info(TAG, `v${VERSION} 준비됨 (설정 키: ${KEY})`);
    if (c.getCurrentChatId?.()) loadChat();
})();
