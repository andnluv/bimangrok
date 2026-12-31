// 비망록 · DIARY — SillyTavern 장기기억·요약 확장
import { KEY, VERSION, loadSettings } from './src/settings.js';
import { hash } from './src/clean.js';
import { openDiary, writeFile } from './src/store.js';
import { Recorder, isStory, HIDE_FLAG, transHash } from './src/recorder.js';
import { hidePlan, storyPlan, clearPrompts, headerLang, KEYS, HEADER } from './src/inject.js';
import { readPreset } from './src/preset.js';
import { DiaryWindow } from './src/ui.js';
import { profileName, testProfile, askScribe, profileLabels } from './src/scribe.js';
import { episodes, recapEntries, koOf, missingKo, putKo, chunks, TRANSLATE_SYSTEM, buildTranslate, parseTranslate, entryTexts, sceneTexts, bondTexts, tieTexts, briefing, JOURNAL_SYSTEM, buildJournal, parseJournal, untranslated } from './src/reading.js';
import { track, statusBlock, detectRule, importRule as parseImportedRule, exportForAI, parseStatus, toRegex, allFields } from './src/status.js';
import { formsOf, rosterText, addProposals, approve, ignore, cleanEntry, glossaryText, glossaryLines, substitutionText, emptyNames, findByForm, findPendingSame, addSeedGroups, seedCanBulk, koWarnings, KO_FILL_SYSTEM, buildKoFill, parseKoFill, applyKoFill } from './src/names.js';
import { gatherSources, scanAll, SEED_SYSTEM, buildSeedPrompt, parseSeed, chunkSources, langOf } from './src/seed.js';
import { nameKey } from './src/namekey.js';
import { buildBonds, sceneState, sceneText, presentNames, fitBonds, mentionedNames, offstageText, factsForScribe, ledgerForScribe, bondKey, emptyBonds, addPin, removePin, editItem } from './src/bonds.js';
import { resolveLayers, planActs, planVolumes, detailFrontier, overlapActs, LAYER_SYSTEM, buildLayerPrompt, parseLayer, makeAct, makeVolume, groupEpisodes } from './src/layers.js';
import { buildPlot, openForScribe, plotForScribe, plotText, emptyPlot, addPlot, editPlot } from './src/plot.js';
import { indexEntries, missingVectors, embed, queryText, rank, recallText } from './src/search.js';
import { plan as importPlan } from './src/importer.js';
import { makeCarry, carryStats, carryBase, carryText, personaOf, cleanPersona, personaText, personaKey, recordChanges, logChange } from './src/carry.js';
import { estimateTokens } from './src/recorder.js';

const TAG = '[비망록]';
const ctx = () => SillyTavern.getContext();
const state = {
    settings: null, diary: null, chatId: null, loading: null, message: '',
    pending: null, backlogWarned: new Set(), staleWarned: false,
    appliedRev: null,   // 숨김 경계를 마지막으로 옮긴 때의 기억 판 번호
    presetLang: null,   // 마지막으로 켜져 있던 프리셋 언어 토글
    injCache: null,     // { key, r } — 같은 판·같은 경계면 주입 문자열을 바이트 그대로 다시 씁니다
    qCache: null,       // { key, vec } — 검색 쿼리 벡터(같은 글이면 다시 부르지 않음, 스와이프 등)
    searchWarned: null, // 검색 오류를 알린 채팅
    lastRecall: null,   // 미리보기용 마지막 검색 결과
    lastOffstage: null, // 마지막 생성 때 넣은 장면 밖 인물
};
const bump = d => { d.rev = (d.rev || 0) + 1; };

function notify(type, msg, detail) {
    if (detail) console.warn(TAG, msg, detail);
    const body = detail ? `${msg}\n${String(detail).slice(0, 200)}` : msg;
    globalThis.toastr?.[type]?.(body, '비망록', { timeOut: type === 'error' ? 12000 : 6000, extendedTimeOut: 4000 });
}

// 저장은 한 줄로 세웁니다. 겹친 저장이 늦게 도착해 새 내용을 덮지 않게 — 기다리는 동안 들어온 저장은 하나로 합칩니다.
const saveQueue = new Map(); // diary → { running, again, waiters }
function saveDiary(diary) {
    let q = saveQueue.get(diary);
    if (!q) { q = { running: false, again: false, waiters: [] }; saveQueue.set(diary, q); }
    const p = new Promise((resolve, reject) => q.waiters.push({ resolve, reject }));
    if (q.running) { q.again = true; return p; }
    q.running = true;
    (async () => {
        do {
            q.again = false;
            const waiters = q.waiters.splice(0);
            try { await writeFile(ctx(), diary); waiters.forEach(w => w.resolve()); announce(); }
            catch (e) { notify('error', '기억 파일 저장 실패', e?.message || e); waiters.forEach(w => w.reject(e)); }
        } while (q.again || q.waiters.length);
        q.running = false; saveQueue.delete(diary);
    })();
    return p;
}
/** 다른 확장(다른 확장 등)에 기억이 바뀌었다고 알립니다. 읽기는 globalThis.Bimangrok로. */
function announce() {
    try { globalThis.document?.dispatchEvent?.(new CustomEvent('bimangrok:updated', { detail: { chatId: state.chatId, rev: state.diary?.rev || 0 } })); } catch { /* 무시 */ }
}

const recorder = new Recorder({
    getCtx: ctx, getSettings: () => state.settings, save: saveDiary,
    onChange: () => { ui.refresh(); }, notify,
    getExtraStrip: () => (currentRule()?.blocks || []).map(b => toRegex(b.find)).filter(Boolean),
    // 서기에게 보내는 인연록·약속 목록은 이번 구간보다 앞선 기록만으로 접습니다.
    // (앞쪽 구간을 늦게 다시 기록할 때 뒤 이야기의 관계 단계가 앞 기록으로 새어 들어가 현재 관계를 덮어쓰지 않게)
    getRoster: (batch) => {
        const bonds = state.diary && state.settings.bonds.enabled && builtBefore(batch?.from);
        const plot = state.diary && state.settings.plot.enabled && builtPlotBefore(batch?.from);
        const excerpt = (batch?.lines || []).join('\n');
        const open = plot ? openForScribe(plot, excerpt) : [];
        return {
            labels: profileLabels(ctx()),
            roster: state.diary ? [personaRoster(), rosterText(names(), { text: (batch?.lines || []).join('\n') })].filter(Boolean).join('\n') : '', askNames: state.settings.names.propose ? state.settings.names.kinds : false,
            userName: ctx().name1 || '', askBonds: state.settings.bonds.enabled, ledger: bonds ? ledgerForScribe(bonds) : '',
            facts: bonds ? factsForScribe(bonds, 18, excerpt) : [], canon: bonds?.canon,
            askPlot: state.settings.plot.enabled, plot: plot ? plotForScribe(plot, open) : '', openIds: open.map(t => t.id),
        };
    },
    onRecorded: (diary, entry, proposed) => {
        diary.names ||= emptyNames();
        const n = addProposals(diary.names, proposed, entry.id, state.settings.names.kinds);
        const items = recordChanges(entry, resolveName);
        if (n) items.push({ type: 'names', ref: entry.id, text: `${n}개` });
        logChange(diary, 'record', `#${entry.from.i}–#${entry.to.i} ${entry.title || ''}`, items);
        if (n) notify('info', `새 이름·표기 제안 ${n}개가 있습니다. 비망록 → 이름 탭에서 승인하세요.`);
    },
});
const names = () => (state.diary.names ||= emptyNames());

// ---------- 카드·로어북 이름 가져오기: 서기에게 묻는 단계 ----------
const SEED_PARALLEL = 3; // 연결 프로필로 함께 보내는 요청 수. generateRaw는 지금 쓰는 연결을 그대로 써서 하나씩만 보냅니다.
const seedParallel = () => (state.settings.scribe.profileId ? SEED_PARALLEL : 1);
let seedJob = null; // { d, lines, parts: [{ src, state: 'wait'|'run'|'done'|'fail' }], people, added, error, ctrl, run }
const seedJobHere = () => (seedJob && seedJob.d === state.diary ? seedJob : null);
function dropSeedJob() { seedJob?.ctrl?.abort(); seedJob = null; }

/**
 * 끝나지 않은 묶음(처음·중지·실패)을 서기에게 보냅니다. 답이 올 때마다 제안을 넣고 저장합니다.
 * 묶음 하나가 실패해도 나머지는 계속하고, 채팅이 바뀌면 남은 답은 버립니다.
 */
function runSeedJob(j) {
    if (j.run) return j.run;
    const { d } = j;
    const settings = { ...state.settings, scribe: { ...state.settings.scribe } }; // 도중에 연결을 바꿔도 이번 실행은 처음 고른 연결로
    const workers = seedParallel();
    const { signal } = (j.ctrl = new AbortController());
    const queue = j.parts.filter(p => p.state !== 'done');
    for (const p of queue) p.state = 'wait';
    j.error = null;
    let log = null, logged = 0, saving = null;
    const work = async () => {
        while (queue.length && !signal.aborted && state.diary === d) {
            const p = queue.shift();
            p.state = 'run';
            try {
                const { value } = await askScribe(ctx(), settings, { system: SEED_SYSTEM, user: `${buildSeedPrompt(p.src, j.lines)}\n\n[Task]\nList the people.`, parse: t => parseSeed(t, p.src), maxTokens: Math.max(settings.scribe.maxTokens, 2000), what: '이름 찾기' }, signal);
                if (state.diary !== d) return;
                p.state = 'done';
                j.people += value.length;
                const n = addSeedGroups(names(), value, langOf);
                if (n) {
                    j.added += n; logged += n;
                    log ||= logChange(d, 'names', '서기에게 물어 이름 가져오기', [{ type: 'names', ref: 'seed', text: '' }]);
                    log.items[0].text = `${logged}개`;
                }
                if (value.length) saving = saveDiary(d).catch(() => {});
            } catch (e) {
                if (signal.aborted || e?.kind === 'aborted') p.state = 'wait';
                else { p.state = 'fail'; j.error = e; }
            }
            ui.seedTick();
        }
    };
    j.run = (async () => {
        await Promise.all(Array.from({ length: Math.min(workers, queue.length) }, work));
        await saving;
        j.run = null; j.ctrl = null;
        if (state.diary !== d) return;
        const failed = j.parts.filter(p => p.state === 'fail').length;
        if (failed) notify('error', `이름 찾기 요청 ${failed}개가 실패했습니다. 찾은 이름은 저장했고, 이름 탭에서 다시 시도할 수 있습니다.`, [j.error?.message, j.error?.detail].filter(Boolean).join(' — '));
        ui.refresh();
    })();
    ui.refresh();
    return j.run;
}

// ---------- B. 인연록 ----------
const overlay = () => (state.diary.bonds ||= emptyBonds());
const resolveName = n => {
    const s = String(n || '').trim();
    if (!s || !state.diary) return s;
    const me = ctx().name1 || '', p = personaOf(state.settings, me);
    const k = nameKey(s);
    if (me && (nameKey(me) === k || p?.forms?.some(f => nameKey(f) === k))) return me;
    return findByForm(names(), s)?.canon || (state.settings.names.provisional ? findPendingSame(names(), s)?.canon : '') || s;
};
// ---------- 페르소나 공용 명부 ----------
const persona = () => personaOf(state.settings, ctx().name1 || '');
const personaHash = () => hash(JSON.stringify(persona() || null));
function personaRoster() {
    const me = ctx().name1 || '', p = persona();
    return me && p?.forms?.length ? `${me} (also: ${p.forms.join(', ')}) — the user's character` : '';
}
/** 명부·페르소나의 모든 표기 — 인연록에서 호칭을 뗄 때 '아는 이름'으로 씁니다. */
const knownNames = () => [...names().list.flatMap(formsOf), ...(state.settings.names.provisional ? names().pending.filter(x => x.sameAs).map(x => x.name) : []), ...(persona()?.forms || [])];
let builtCache = null;
const namesKey = () => hash(JSON.stringify([names().list, state.settings.names.provisional ? names().pending.filter(x => x.sameAs).map(x => [x.name, x.sameAs]) : 0]));
/** 기억 판 번호가 같으면 접은 결과를 다시 씁니다. */
function built() {
    const d = state.diary, key = `${d.id}|${d.rev || 0}|${d.entries.length}|${state.settings.bonds.sceneHistory}|${ctx().name1 || ''}|${namesKey()}|${personaHash()}`;
    if (builtCache?.key === key) return builtCache.v;
    const v = buildBonds({ entries: d.entries, overlay: overlay(), resolve: resolveName, userName: ctx().name1 || '', sceneKeep: state.settings.bonds.sceneHistory, base: carryBase(d), baseTies: d.carry?.ties || [], knownNames: knownNames() });
    builtCache = { key, v };
    return v;
}
/** 메시지 before보다 앞에서 끝난 기록만으로 접은 인연록(서기용). 뒤 기록이 없으면 그냥 built(). */
function builtBefore(before) {
    const d = state.diary;
    if (before == null || !d.entries.some(e => e.to.i >= before)) return built();
    return buildBonds({ entries: d.entries.filter(e => e.to.i < before), overlay: overlay(), resolve: resolveName, userName: ctx().name1 || '', sceneKeep: state.settings.bonds.sceneHistory, base: carryBase(d), baseTies: d.carry?.ties || [], knownNames: knownNames() });
}
// ---------- 약속·복선, 원작과 달라진 점 ----------
const plotOverlay = () => (state.diary.plot ||= emptyPlot());
let plotCache = null;
function builtPlot() {
    const d = state.diary, key = `${d.id}|${d.rev || 0}|${d.entries.length}`;
    if (plotCache?.key === key) return plotCache.v;
    const v = buildPlot({ entries: d.entries, overlay: plotOverlay() });
    plotCache = { key, v };
    return v;
}
function builtPlotBefore(before) {
    const d = state.diary;
    if (before == null || !d.entries.some(e => e.to.i >= before)) return builtPlot();
    return buildPlot({ entries: d.entries.filter(e => e.to.i < before), overlay: plotOverlay() });
}

// ---------- 막·권 ----------
/** ①에서 장 그대로 들어가는 최근 회의 시작 — 막은 그 앞까지만 묶습니다. */
function layerFrontier(d) {
    return detailFrontier(d.entries, lastHidden(ctx().chat || []), state.settings.layers.recentEntries);
}
// 기록이 확정된 뒤 다 찬 막·권을 서기에게 묶게 합니다. 묶은 막·권도 기억 판 번호를 올립니다(① 내용이 바뀜).
let layerJob = null;
async function updateLayers({ quiet = false } = {}) {
    if (layerJob) return layerJob;
    const d = state.diary, L = state.settings.layers;
    if (!d || !L.enabled || !state.settings.enabled) return 0;
    layerJob = (async () => {
        let made = 0;
        try {
            if (resolveLayers(d)) bump(d);
            for (const group of planActs(d.entries, d.acts, { ...L, frontier: layerFrontier(d) })) {
                const prev = d.acts.filter(a => a.to.i < group[0].from.i).at(-1) || null;
                const { value, profileId } = await askScribe(ctx(), state.settings, { system: LAYER_SYSTEM, user: buildLayerPrompt({ kind: 'act', items: group, previous: prev }), parse: parseLayer, what: '막 요약' });
                if (state.diary !== d) return made;
                const act = makeAct(group, value, profileId);
                d.acts.push(act); d.acts.sort((a, b) => a.from.i - b.from.i);
                logChange(d, 'layer', `막 #${act.from.i}–#${act.to.i}`, [{ type: 'act', ref: act.id, text: act.title }]);
                bump(d); made++;
                await saveDiary(d).catch(() => {});
                ui.refresh();
            }
            for (const group of planVolumes(d.acts, d.volumes, L)) {
                const prev = d.volumes.filter(v => v.to.i < group[0].from.i).at(-1) || null;
                const { value, profileId } = await askScribe(ctx(), state.settings, { system: LAYER_SYSTEM, user: buildLayerPrompt({ kind: 'volume', items: group, previous: prev }), parse: parseLayer, maxTokens: Math.max(state.settings.scribe.maxTokens, 2000), what: '권 요약' });
                if (state.diary !== d) return made;
                const vol = makeVolume(group, value, profileId);
                d.volumes.push(vol); d.volumes.sort((a, b) => a.from.i - b.from.i);
                logChange(d, 'layer', `권 #${vol.from.i}–#${vol.to.i}`, [{ type: 'volume', ref: vol.id, text: vol.title }]);
                bump(d); made++;
                await saveDiary(d).catch(() => {});
            }
        } catch (e) {
            if (!quiet || e?.kind !== 'aborted') notify('error', e?.message || '막·권 요약 실패', e?.detail);
        }
        return made;
    })();
    try { return await layerJob; } finally { layerJob = null; ui.refresh(); }
}

// ---------- Voyage 검색 ----------
let indexJob = null;
async function updateIndex({ silent = false } = {}) {
    const d = state.diary, S = state.settings.search;
    if (!d || !S.enabled || !S.apiKey || !state.settings.enabled) return 0;
    if (indexJob) return indexJob;
    indexJob = (async () => {
        try {
            const n = await indexEntries(d, S);
            if (n && state.diary === d) await saveDiary(d).catch(() => {});
            return n;
        } catch (e) {
            if (!silent || state.searchWarned !== state.chatId) { state.searchWarned = state.chatId; notify('error', e?.message || '검색 색인 실패', e?.detail); }
            return 0;
        }
    })();
    try { return await indexJob; } finally { indexJob = null; }
}
/** 기록이 확정된 뒤: 막·권 묶기 → 검색 색인 */
async function afterRecord() {
    await updateLayers({ quiet: true });
    updateIndex({ silent: true }).catch(() => {});
}
/** 찾은 기록 블록. 숨긴 구간 중 ①에 장 그대로 들어가지 않은 기록에서만 찾습니다. */
async function recallPlan(boundary, detailed) {
    const c = ctx(), d = state.diary, S = state.settings.search;
    const out = { text: '', hits: [], query: '', error: null };
    if (!S.enabled || !S.apiKey || boundary === null) return out;
    const cands = d.entries.filter(e => !e.empty && !e.stale && e.to.i <= boundary && !detailed.has(e.id));
    if (!cands.length) return out;
    if (missingVectors(d, S).some(e => cands.includes(e))) await updateIndex({ silent: true });
    out.query = queryText(c.chat || [], { isStory, userText });
    if (!out.query) return out;
    const key = `${S.model}/${S.dims}|${hash(out.query)}:${out.query.length}`;
    let vec = state.qCache?.key === key ? state.qCache.vec : null;
    if (!vec) {
        try { [vec] = await embed(S, [out.query], 'query', { timeoutMs: 8000 }); state.qCache = { key, vec }; }
        catch (e) {
            out.error = e?.message || String(e);
            if (state.searchWarned !== state.chatId) { state.searchWarned = state.chatId; notify('error', `${out.error} — 이번에는 찾은 기록을 넣지 않습니다`, e?.detail); }
            return out;
        }
    }
    out.hits = rank(d, cands, vec, S);
    out.text = recallText(out.hits);
    return out;
}

/** 장면에 Present가 없을 때 쓸 상대: 1:1이면 카드 이름, 그룹이면 구성원 */
function fallbackPresent(c = ctx()) {
    if (c.groupId) {
        const g = c.groups?.find(x => x.id === c.groupId);
        return (g?.members || []).map(a => c.characters?.find(ch => ch.avatar === a)?.name).filter(Boolean);
    }
    return [c.characters?.[c.characterId]?.name || c.name2].filter(Boolean);
}
/** ② 인연록 블록 — 숨긴 구간의 항목을 먼저 고르고, 예산을 넘으면 줄입니다(fitBonds). */
async function bondsPlan(sc, boundary) {
    const s = state.settings;
    const out = { text: '', tokens: 0, present: [], dropped: [], over: false };
    if (!s.bonds.inject) return out;
    const present = presentNames(sc, resolveName, ctx().name1 || '', fallbackPresent());
    return { ...(await fitBonds({ built: built(), present, userName: ctx().name1 || '', settings: s, boundary, count })), present };
}

/**
 * ②' 장면 밖 인물 — 최근 메시지에 이름이 나왔지만 장면에 없는 상대의 요약.
 * 매 턴 바뀔 수 있어 ① 덩어리 밖, 장면 상태와 같은 깊이에 넣습니다.
 * @param {number} [skipLast] 리롤 중이면 1(다시 쓰는 마지막 응답은 빼고 봄)
 */
async function offstagePlan(present, skipLast = 0) {
    const s = state.settings, M = s.bonds.mentioned;
    const out = { text: '', tokens: 0, names: [] };
    if (!s.bonds.inject || !M.enabled || !state.diary) return out;
    const chat = (ctx().chat || []).slice(0, skipLast ? -skipLast : undefined);
    const parts = [];
    for (let i = chat.length - 1; i >= 0 && parts.length < M.scan; i--) {
        const m = chat[i];
        if (!isStory(m)) continue;
        const t = m.is_user ? [userText(m), m.mes].filter((x, k, a) => x && a.indexOf(x) === k).join('\n') : String(m.mes || '');
        parts.unshift(t);
    }
    const b = built();
    const formsFor = n => { const e = findByForm(names(), n); return e ? formsOf(e) : []; };
    out.names = mentionedNames(b, parts.join('\n'), present, { formsFor, max: M.max });
    out.text = offstageText({ built: b, names: out.names, present, userName: ctx().name1 || '', settings: s });
    out.tokens = out.text ? await count(out.text) : 0;
    return out;
}

// ---------- C. 상태창 ----------
// 규칙은 카드(또는 그룹)마다 settings.status.rules에 둡니다. 없으면 최근 응답으로 자동 감지해 저장합니다.
function cardKey(c = ctx()) {
    if (c.groupId) return `group:${c.groupId}`;
    const ch = c.characters?.[c.characterId];
    return ch?.avatar ? `char:${ch.avatar}` : null;
}
function cardName(c = ctx()) {
    if (c.groupId) return c.groups?.find(g => g.id === c.groupId)?.name || '그룹';
    return c.characters?.[c.characterId]?.name || '';
}
function currentRule() {
    const k = cardKey();
    return k ? state.settings.status.rules[k] || null : null;
}
function samples(n = 12) {
    const chat = ctx().chat || [], out = [];
    for (let i = chat.length - 1; i >= 0 && out.length < n; i--) if (isStory(chat[i]) && !chat[i].is_user && chat[i].mes) out.unshift(String(chat[i].mes));
    return out;
}
async function displayScripts() {
    const c = ctx();
    let list = [];
    try {
        const engine = await import('/scripts/extensions/regex/engine.js');
        if (typeof engine.getRegexScripts === 'function') list = engine.getRegexScripts({ allowedOnly: true }) || [];
    } catch { /* 정규식 확장이 없거나 예전 판 */ }
    if (!Array.isArray(list) || !list.length) list = [...(c.extensionSettings?.regex || []), ...(c.characters?.[c.characterId]?.data?.extensions?.regex_scripts || [])];
    const out = [];
    for (const s of list) {
        if (!s || s.disabled || !s.markdownOnly || !Array.isArray(s.placement) || !s.placement.includes(2)) continue;
        let find = s.findRegex;
        if (s.substituteRegex && typeof c.substituteParams === 'function') { try { find = c.substituteParams(find); } catch { /* 그대로 */ } }
        const re = toRegex(find);
        if (re) out.push({ re, replace: s.replaceString || '' });
    }
    return out;
}
/** 규칙이 없으면 자동 감지해 저장합니다. force면 다시 감지(덮어씀). */
async function ensureRule({ force = false } = {}) {
    const k = cardKey();
    if (!k || !state.settings.status.enabled) return null;
    if (!force && state.settings.status.rules[k]) return state.settings.status.rules[k];
    const sm = samples();
    if (sm.length < (force ? 1 : 3)) return null;
    const { rule } = detectRule(sm, await displayScripts());
    if (rule) { state.settings.status.rules[k] = rule; ctx().saveSettingsDebounced(); }
    return rule;
}
const userText = m => {
    const ti = m?.extra?.ttk_input;
    return ti?.original && ti.sent === transHash(m.mes) ? String(ti.original) : String(m?.mes ?? '');
};
function statusTrack(until) {
    const rule = currentRule(), d = state.diary;
    if (!rule || !d || !state.settings.status.enabled) return null;
    const chat = ctx().chat || [];
    return track({ chat, isStory, rule, settings: state.settings.status, log: d.status || {}, until: until ?? chat.length - 1, userText });
}
const notifiedAnoms = new Set();
const KIND_KO = { time: '시간 역행', missing: '칸 누락', jump: '수치 급변' };
async function onReceived() {
    if (!state.settings?.enabled || !state.settings.status.enabled || !state.diary) return;
    await ensureRule();
    const tr = statusTrack();
    if (!tr) return;
    for (const [k, a] of Object.entries(tr.anomalies)) {
        const id = `${state.chatId}|${k}|${a.i}|${a.next}`;
        if (notifiedAnoms.has(id)) continue;
        notifiedAnoms.add(id);
        const how = state.settings.status.policy[a.kind] === 'correct' ? '다음 생성에 정정 지시를 넣습니다' : '다음 생성에 직전값을 참고로 넣습니다';
        notify('warning', `상태창 ${KIND_KO[a.kind]}: ${k} ${a.prev}${a.kind === 'missing' ? ' (빠짐)' : ` → ${a.next}`}. ${how}. 맞는 값이면 비망록 → 상태 탭에서 [인정]을 누르세요.`);
    }
    ui.refresh();
}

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
    ui.closeRecap?.();
    dropSeedJob();
    state.diary = null; state.pending = null; state.staleWarned = false; state.appliedRev = null; state.injCache = null; builtCache = null; plotCache = null; state.qCache = null; state.lastRecall = null; state.lastOffstage = null;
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
            resolveLayers(state.diary);
        } catch (e) {
            state.message = `기억을 불러오지 못했습니다: ${e?.message || e}`;
            notify('error', '기억을 불러오지 못했습니다', e?.message || e);
        } finally { state.loading = null; ui.render(); refreshPending(); try { maybeRecap(); } catch (e) { console.warn(TAG, '지난 이야기 카드 오류', e); } }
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
    ui.refresh();
}

// ---------- 메시지 변화 ----------
async function onChanged() {
    if (!state.diary) return;
    const n = recorder.resolve(state.diary);
    if (resolveLayers(state.diary)) bump(state.diary);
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
    if (p.tokens < size) { ui.refresh(); return; }
    if (p.tokens > size * state.settings.record.autoLimitBatches) {
        if (!state.backlogWarned.has(state.chatId)) {
            state.backlogWarned.add(state.chatId);
            notify('info', `아직 기록 안 된 원문이 약 ${p.tokens.toLocaleString()}토큰입니다. 요술봉 → 비망록 → [밀린 기록 모두]로 시작하세요. 자동 기록은 이 양이 줄면 다시 움직입니다.`);
        }
        ui.refresh();
        return;
    }
    const n = await recorder.run(state.diary, { force: false });
    if (n) await afterRecord();
    refreshPending();
}

// ---------- 생성 가로채기 ----------
const tokenCache = new Map();
async function count(text) {
    const k = text.length + ':' + text.slice(0, 64) + text.slice(-64);
    if (tokenCache.has(k)) return tokenCache.get(k);
    let n;
    try { n = await ctx().getTokenCountAsync(text); } catch { n = Math.ceil(text.length / 2.5); }
    if (tokenCache.size > 20000) { let drop = 5000; for (const key of tokenCache.keys()) { tokenCache.delete(key); if (--drop <= 0) break; } } // 오래된 것부터
    tokenCache.set(k, n);
    return n;
}

// ---------- 실제 숨김 ----------
// 비망록이 숨긴 메시지에는 extra.bimangrok_hidden 표시를 남깁니다. 다시 풀 때는 이 표시가 있는 것만 풉니다.
// 사용자가 직접 숨긴 메시지(/hide)는 건드리지 않고, 기록 대상에서도 빠집니다.
/** 기록 끝 메시지 번호 — 끝 번호가 이야기 메시지가 아니면(시스템 메시지 등) 그 앞 이야기 메시지로 */
function entryEnds(d, chat, isStory) {
    const out = new Set();
    for (const e of d.entries) {
        if (e.empty || e.stale) continue;
        let i = e.to.i;
        while (i >= e.from.i && !(chat[i] && isStory(chat[i]))) i--;
        if (i >= e.from.i) out.add(i);
    }
    return out;
}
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
        const dropped = resolveLayers(d);
        if (stale || dropped) { bump(d); if (stale) warnStale(stale); saveDiary(d).catch(() => {}); }
        const current = new Set();
        chat.forEach((m, i) => { if (m?.is_system && m.extra?.[HIDE_FLAG] === true) current.add(i); });
        const allowMove = force || state.appliedRev === null || state.appliedRev !== (d.rev || 0);
        const hp = await hidePlan({ chat, isStory, covered: recorder.coverage(d), settings: state.settings, count, current, allowMove, ends: entryEnds(d, chat, isStory) });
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
const reconcileSoon = (force = false) => { clearTimeout(reconcileTimer); reconcileTimer = setTimeout(() => reconcileHidden({ force }).then(() => ui.refresh()).catch(e => notify('error', '숨김 정리 오류', e?.message || e)), 600); };

async function onGenerationStarted(type, _opts, dryRun) {
    if (dryRun || type === 'quiet' || !state.settings?.enabled) return;
    try { await reconcileHidden(); } catch (e) { notify('error', '숨김 계산 중 오류가 나 이번에는 숨김을 바꾸지 않았습니다', e?.message || e); }
}

// ---------- 주입(생성 가로채기) ----------
// 고정 블록(①)은 기억 판 번호·숨김 경계·주입 설정이 같으면 이전 문자열을 그대로 씁니다.
// 매 턴 바뀌는 글자(턴 번호, 상대 시간, 언어 재판정 등)가 끼지 않게 — 프롬프트 캐시가 깨지지 않습니다.
async function buildInjection(boundary, { peek = false } = {}) {
    const c = ctx(), s = state.settings, d = state.diary;
    const preset = readPreset(c), slow = !!preset.slowEvents;
    // 프리셋 언어 토글을 바꾼 것은 사용자가 직접 한 변경이라 머리말도 바로 다시 만듭니다(유저 입력 언어 재판정은 넣지 않음).
    // 토글을 모두 끈 경우는 다음에 블록을 다시 만들 때까지 그대로 둡니다.
    if (preset.lang) state.presetLang = preset.lang;
    const key = JSON.stringify([d.id, d.rev || 0, state.presetLang, boundary, s.inject, s.keep.tokens, s.bonds, s.layers, s.plot, slow, c.name1 || '', namesKey(), personaHash()]);
    if (state.injCache?.key === key) return { ...state.injCache.r, cached: true };
    const sp = await storyPlan({ entries: d.entries, boundary, settings: s, count, acts: d.acts || [], volumes: d.volumes || [] });
    // 약속·복선과 달라진 점은 ① 덩어리 끝에(기억 판이 바뀔 때만 바뀜). 숨긴 원문이 없어도 넣습니다.
    const plot = s.plot.enabled && s.plot.inject ? plotText(builtPlot(), { slowEvents: slow, buriedAfter: s.plot.buriedAfter, maxThreads: s.plot.maxThreads, divergences: s.plot.divergences }) : '';
    const lang = headerLang(c, s);
    const header = HEADER[lang.lang] || HEADER.en;
    const sc = sceneState(d.entries);
    // ③은 그 기록이 다룬 원문이 숨겨졌을 때만 넣습니다. 원문이 아직 보이면 같은 장면을 기록 시점에 멈춘 요약으로
    // 한 번 더 넣는 셈이라, 그 뒤 장면이 바뀌어도(인물이 나가거나 장소가 바뀌어도) 낡은 상태를 따르게 됩니다.
    const sceneHidden = !!sc && boundary !== null && boundary !== undefined && sc.at <= boundary;
    const scene = s.inject.scene && sceneHidden ? sceneText(sc, { resolve: resolveName }) : '';
    const sceneSkip = !s.inject.scene ? 'off' : !sc ? '' : !sceneHidden ? 'visible' : '';
    const bp = await bondsPlan(sc, boundary);
    // 인계받은 이전 채팅 줄거리와 페르소나 고정 외형은 ① 덩어리 맨 앞(바뀌는 일이 드묾)
    const carry = s.inject.story ? carryText(d) : '';
    const me = personaText(persona(), c.name1 || '');
    const head = [carry, me].filter(Boolean).join('\n\n');
    const r = { sp, bp, plot, plotTokens: plot ? await count(plot) : 0, head, headTokens: head ? await count(head) : 0, lang, header, scene, sceneSkip, sceneAt: sc?.at ?? null, rev: d.rev || 0, since: Date.now() };
    if (!peek) state.injCache = { key, r };
    return { ...r, cached: false };
}

function headerLine() {
    const l = headerLang(ctx(), state.settings);
    return HEADER[l.lang] || HEADER.en;
}

globalThis.bimangrokInterceptor = async function (chat, contextSize, abort, type) {
    const c = ctx();
    try {
        clearPrompts(c);
        if (!state.settings?.enabled || type === 'quiet') return;
        if (state.loading) await state.loading;
        if (!state.diary) return;
        // ③' 상태창 연속성 — 작은 변동 블록, 낮은 깊이. 리롤 중인 마지막 응답은 빼고 봅니다.
        const full = c.chat || [];
        const rerolling = (type === 'swipe' || type === 'regenerate') && full.length && !full.at(-1)?.is_user;
        const sb = statusBlock(statusTrack(rerolling ? full.length - 2 : full.length - 1), state.settings.status, currentRule());
        if (sb) c.setExtensionPrompt(KEYS.status, `${headerLine()}\n${sb}`, 1, state.settings.status.depth, false, 0);
        if (!state.diary.entries.length && !state.diary.carry && !persona()) return;
        const r = await buildInjection(lastHidden(c.chat || []));
        // 숨긴 메시지는 이미 chat(프롬프트 사본)에 없으므로, 깊이 = 남은 메시지 수 → 남는 원문 바로 위
        // ① 장면 요약과 ② 인연록은 한 덩어리로(순서 고정, 기억 판이 바뀔 때만 바뀜)
        const fixed = [r.head, r.sp.story, r.bp.text, r.plot].filter(Boolean).join('\n\n');
        if (fixed) c.setExtensionPrompt(KEYS.story, `${r.header}\n${fixed}`, 1, chat.length, false, 0);
        if (r.scene) c.setExtensionPrompt(KEYS.scene, `${r.header}\n${r.scene}`, 1, state.settings.inject.sceneDepth, false, 0);
        const op = await offstagePlan(r.bp.present, rerolling ? 1 : 0);
        state.lastOffstage = op;
        if (op.text) c.setExtensionPrompt(KEYS.offstage, `${r.header}\n${op.text}`, 1, state.settings.inject.sceneDepth, false, 0);
        // 찾은 기록 — 매 턴 바뀔 수 있어 고정 덩어리와 따로, 낮은 깊이에
        const boundary = lastHidden(c.chat || []);
        const rc = await recallPlan(boundary, r.sp.detailed);
        state.lastRecall = rc;
        if (rc.text) c.setExtensionPrompt(KEYS.recall, `${r.header}\n${rc.text}`, 1, state.settings.search.depth, false, 0);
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
            if (p.tokens < size) { notify('info', '다 찬 장이 없습니다. 덜 찬 부분까지 쓰려면 [지금 기록]을 누르세요.'); return; }
            const calls = Math.floor(p.tokens / size);
            const html = `<h3>밀린 기록 시작</h3>
<p>아직 기록 안 된 메시지 <b>${p.count.toLocaleString()}개</b>, 약 <b>${p.tokens.toLocaleString()}토큰</b>(어림)입니다.</p>
<p>한 장 ${size.toLocaleString()}토큰 기준으로 서기를 약 <b>${calls.toLocaleString()}회</b> 부릅니다. 서기: ${escapeHtml(profileName(c, state.settings.scribe.profileId))}</p>
<p>도중에 [중지]로 멈출 수 있고, 멈춘 곳부터 다시 이어 씁니다.</p>`;
            const r = await c.callGenericPopup(html, c.POPUP_TYPE.CONFIRM, '', { okButton: '시작', cancelButton: '취소' });
            if (r !== 1) return;
        }
        const n = await recorder.run(state.diary, { force: !!force, max: all || force ? Infinity : 1 });
        if (n) { notify('success', `기록 ${n}개를 썼습니다.`); await afterRecord(); }
        else if (!recorder.running && !recorder.lastError) {
            const p = await recorder.pending(state.diary);
            if (!p.count) notify('info', '기록할 메시지가 없습니다. 마지막 유저 메시지 앞까지만 기록합니다.');
            else if (!force) notify('info', '다 찬 장이 없습니다. 덜 찬 부분까지 쓰려면 [지금 기록]을 누르세요.');
        }
        refreshPending();
    },
    stop: () => recorder.stop(),
    testScribe: async () => {
        const s = state.settings, c = ctx();
        const ids = [s.scribe.profileId];
        if (s.scribe.fallbackProfileId && s.scribe.fallbackProfileId !== s.scribe.profileId) ids.push(s.scribe.fallbackProfileId);
        const out = [];
        for (const id of ids) out.push({ id, name: profileName(c, id), role: out.length ? '대체' : '서기', ...(await testProfile(c, s, id)) });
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
        const d = state.diary, old = d.entries.find(x => x.id === id);
        if (!old) return;
        d.entries = d.entries.filter(x => x !== old); bump(d);
        ui.refresh();
        const n = await recorder.run(d, { force: true, max: 1, from: old.from.i });
        if (n) await afterRecord();
        else if (!d.entries.some(e => e.from.i <= old.to.i && e.to.i >= old.from.i)) {
            // 호출 실패·중지면 원래 기록을 되돌립니다(기록을 잃지 않게).
            d.entries.push(old); d.entries.sort((a, b) => a.from.i - b.from.i); bump(d); ui.refresh();
        }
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
        const sb = statusBlock(statusTrack(), state.settings.status, currentRule());
        return {
            status: sb, statusTokens: sb ? await count(sb) : 0, statusDepth: state.settings.status.depth, bp: r.bp, offstage: await offstagePlan(r.bp.present),
            hide: hp, nowHidden, sp: r.sp, lang: r.lang, header: r.header, depth: Math.max(0, remaining),
            scene: r.scene, sceneTokens: r.scene ? await count(r.scene) : 0, sceneSkip: r.sceneSkip, sceneAt: r.sceneAt, boundary, preset: readPreset(c), cache,
            plot: r.plot, plotTokens: r.plotTokens, head: r.head, headTokens: r.headTokens, recall: state.lastRecall, recallTokens: state.lastRecall?.text ? await count(state.lastRecall.text) : 0, recallDepth: state.settings.search.depth,
        };
    },
};
// ---------- 상태·이름 동작 ----------
Object.assign(app, {
    statusInfo: () => {
        const rule = currentRule();
        return { key: cardKey(), name: cardName(), rule, tr: statusTrack(), fields: rule ? allFields(rule) : [] };
    },
    redetect: async () => {
        const rule = await ensureRule({ force: true });
        notify(rule ? 'success' : 'warning', rule ? `상태창 규칙을 다시 감지했습니다 (${rule.blocks[0].name}, 칸 ${rule.blocks[0].fields.length}개).` : '최근 응답에서 상태창을 찾지 못했습니다. [AI 수정용 내보내기]로 규칙을 만들어 붙여 넣을 수 있습니다.');
        ui.render();
    },
    exportRule: async () => exportForAI({ rule: currentRule(), samples: samples(3), scripts: await displayScripts(), cardName: cardName() }),
    tryRule: text => {
        const r = parseImportedRule(text);
        if (r.error) return r;
        return { ...r, preview: samples(3).map(s => parseStatus(s, r.rule)?.values || null) };
    },
    saveRule: rule => {
        const k = cardKey();
        if (!k) return;
        state.settings.status.rules[k] = rule; ctx().saveSettingsDebounced();
        notify('success', '상태창 규칙을 적용했습니다.'); ui.render();
    },
    clearRule: () => {
        const k = cardKey();
        if (!k) return;
        delete state.settings.status.rules[k]; ctx().saveSettingsDebounced(); ui.render();
    },
    /** 이상 값을 맞는 값으로 인정(그 메시지 시점) */
    acceptValue: async key => {
        const tr = statusTrack(), a = tr?.anomalies[key];
        if (!a) return;
        const m = ctx().chat[a.i];
        state.diary.status.accepts.push({ key, value: a.next, i: a.i, date: m?.send_date ?? null });
        try { await saveDiary(state.diary); } catch { /* 알림 이미 함 */ }
        ui.render();
    },
    /** 창에서 값 고치기(지금 마지막 이야기 메시지 시점에 적용) */
    setValue: async (key, value) => {
        const chat = ctx().chat || [];
        let i = chat.length - 1;
        while (i > 0 && !isStory(chat[i])) i--;
        if (i < 0 || !String(value).trim()) return;
        state.diary.status.manual.push({ key, value: String(value).trim(), i, date: chat[i]?.send_date ?? null });
        if (state.diary.status.manual.length > 200) state.diary.status.manual.splice(0, 50);
        try { await saveDiary(state.diary); } catch { /* 알림 이미 함 */ }
        ui.render();
    },
    names: () => (state.diary ? names() : null),
    approveName: async (id, mergeInto, opts = {}) => { approve(names(), id, mergeInto || null, { ...opts, langOf }); await saveDiary(state.diary).catch(() => {}); ui.render(); },
    /** 카드·로어북에서 온 제안을 한 번에 승인(합치기 제안은 그 항목으로, 미확인 키워드 제외). 카드 이름뿐인 제안은 인물이 아닐 수 있어 뺍니다. */
    approveSeeds: async () => {
        const ids = names().pending.filter(seedCanBulk).map(p => [p.id, p.sameAs]);
        for (const [id, into] of ids) approve(names(), id, into || null, { langOf });
        await saveDiary(state.diary).catch(() => {}); ui.render();
        return ids.length;
    },
    /**
     * 카드·로어북·채팅 정보의 앞 몇 줄에서 인물 이름을 찾아 제안합니다.
     * 1단계는 모델 없이 바로 저장합니다. ai면 못 찾은 항목을 서기에게 보낼 묶음으로 나누고, start면 바로 보냅니다
     * (창에서는 start를 끄고 요청 수를 먼저 보여 준 뒤 seedStart로 시작).
     * @returns {Promise<{sources:number, found:number, added:number, missed:number, ai:number}|null>}
     */
    seedNames: async ({ ai = state.settings.names.seedAI, start = true } = {}) => {
        if (!state.diary || seedJobHere()?.run) return null;
        const d = state.diary, L = state.settings.names.seedLines;
        const { sources } = await gatherSources(ctx());
        const { groups, missed } = scanAll(sources, L);
        if (state.diary !== d) return null;
        const added = addSeedGroups(names(), groups, langOf);
        if (added) { logChange(d, 'names', '카드·로어북에서 이름 가져오기', [{ type: 'names', ref: 'seed', text: `${added}개` }]); await saveDiary(d).catch(() => {}); }
        if (state.diary !== d) return null;
        const job = ai && missed.length ? { d, lines: L, parts: chunkSources(missed, L).map(src => ({ src, state: 'wait' })), people: 0, added: 0, error: null, ctrl: null, run: null } : null;
        seedJob = job;
        if (job && start) await runSeedJob(job);
        if (state.diary !== d) return null;
        ui.render();
        return { sources: sources.length, found: groups.length, added: added + (job?.added || 0), missed: missed.length, ai: job?.people || 0 };
    },
    /** 서기에게 묻는 단계의 지금 상태(없으면 null) */
    seedState: () => {
        const j = seedJobHere();
        if (!j) return null;
        const count = s => j.parts.filter(p => p.state === s).length;
        const done = count('done'), failed = count('fail');
        return { running: !!j.run, stopping: !!j.ctrl?.signal.aborted, total: j.parts.length, done, failed, left: j.parts.length - done - failed, items: j.parts.reduce((n, p) => n + p.src.length, 0), parallel: seedParallel(), people: j.people, added: j.added, error: j.error?.message || '' };
    },
    /** 시작·이어서·다시 시도: 끝나지 않은 묶음만 보냅니다. */
    seedStart: async () => { const j = seedJobHere(); if (j) await runSeedJob(j); },
    seedStop: () => { seedJobHere()?.ctrl?.abort(); ui.seedTick(); },
    seedClose: () => { if (!seedJobHere()?.run) seedJob = null; ui.render(); },
    ignoreName: async id => { ignore(names(), id); await saveDiary(state.diary).catch(() => {}); ui.render(); },
    saveName: async entry => {
        const e = cleanEntry(entry);
        if (!e.canon) return;
        const list = names().list, k = list.findIndex(x => x.id === e.id);
        if (k < 0) list.push(e); else list[k] = e;
        await saveDiary(state.diary).catch(() => {}); ui.render();
    },
    deleteName: async id => { const n = names(); n.list = n.list.filter(x => x.id !== id); await saveDiary(state.diary).catch(() => {}); ui.render(); },
    glossaryText: () => glossaryText(names()),
    glossaryLines: () => glossaryLines(names()),
    koWarnings: (extra = []) => koWarnings(names(), extra),
    /**
     * 한국어 표기 제안을 번역 연결로 받습니다(저장하지 않음 — 창에서 고른 것만 applyKo로 넣음).
     * @param {{all?:boolean}} opt all이면 한국어 표기가 이미 있는 항목도 다시 묻습니다.
     * @returns {Promise<{items:object[], asked:number, failed:number}|null>}
     */
    fillKo: async ({ all = false } = {}) => {
        const d = state.diary;
        if (!d) return null;
        const todo = names().list.filter(e => all || !e.forms?.ko);
        const items = [];
        let failed = 0;
        for (let k = 0; k < todo.length; k += 25) {
            const part = todo.slice(k, k + 25);
            try {
                const { value } = await askScribe(ctx(), state.settings, { system: KO_FILL_SYSTEM, user: buildKoFill(part), parse: t => parseKoFill(t, part), maxTokens: Math.max(state.settings.scribe.maxTokens, 3000), what: '한국어 표기', profileId: state.settings.translate.profileId, thinkOff: state.settings.translate.thinkOff });
                items.push(...value);
                failed += part.length - value.length;
            } catch (e) { notify('error', e?.message || String(e), e?.detail); failed += todo.length - k; break; }
            if (state.diary !== d) return null;
        }
        return { items, asked: todo.length, failed };
    },
    applyKo: async (items, opts = {}) => {
        const n = applyKoFill(names(), items, opts);
        if (n) { logChange(state.diary, 'names', '한국어 표기 채우기', [{ type: 'names', ref: 'ko', text: `${n}개` }]); await saveDiary(state.diary).catch(() => {}); }
        ui.render();
        return n;
    },
    // 인연록
    bonds: () => {
        if (!state.diary) return null;
        const sc = sceneState(state.diary.entries);
        return { ...built(), scene: sc, present: presentNames(sc, resolveName, ctx().name1 || '', fallbackPresent()), userName: ctx().name1 || '' };
    },
    addPin: async (name, text) => { if (addPin(overlay(), name, text)) await touchBonds(); },
    removePin: async id => { removePin(overlay(), id); await touchBonds(); },
    /** 항목을 못박기로 옮깁니다(서기가 바꾸지 못하고, 기록을 다시 써도 남음). */
    pinItem: async (name, item) => { addPin(overlay(), name, item.text); editItem(overlay(), item.id, { hidden: true }); await touchBonds(); },
    hideItem: async id => { editItem(overlay(), id, { hidden: true }); await touchBonds(); },
    editItem: async (id, patch) => { editItem(overlay(), id, patch); await touchBonds(); },
    restoreItems: async () => { overlay().edits = {}; await touchBonds(); },
    hideTie: async (from, to) => { const o = overlay(); o.ties ||= {}; o.ties[`${bondKey(from)}>${bondKey(to)}`] = { hidden: true }; await touchBonds(); },
    /** 같은 사람이 다른 이름으로 갈라졌으면 명부에서 합칩니다(대표 표기 = into). */
    mergeBond: async (from, into) => {
        if (!from || !into || from === into) return;
        const n = names();
        let target = findByForm(n, into);
        if (!target) { target = cleanEntry({ canon: into, kind: 'person' }); n.list.push(target); }
        const src = findByForm(n, from);
        const forms = src ? [src.canon, ...Object.values(src.forms || {}), ...(src.variants || [])] : [from];
        if (src && src !== target) n.list = n.list.filter(x => x !== src);
        for (const f of forms) if (f && f !== target.canon && !(target.variants || []).includes(f)) (target.variants ||= []).push(f);
        // 못박기도 옮깁니다
        const o = overlay(), k = bondKey;
        for (const f of forms) { const pins = o.pins[k(f)]; if (pins && k(f) !== k(target.canon)) { (o.pins[k(target.canon)] ||= []).push(...pins.map(p => ({ ...p, name: target.canon }))); delete o.pins[k(f)]; } }
        await touchBonds();
    },
    substitutionText: () => substitutionText(names()),
});

// ---------- A. 다시 열기 ----------
// 번역·일기는 기억 판 번호(rev)를 올리지 않습니다 — 주입과 상관없어 캐시를 깨지 않게.
let trJob = null;
const trFailed = new Set();
/** 번역 안 된 영어 글을 번역 연결(비우면 서기 연결)로 번역해 캐시에 넣습니다. 같은 때 여러 번 불러도 한 번만 돕니다. */
async function translateMissing(texts, { retry = false } = {}) {
    while (trJob) { try { await trJob; } catch { /* 앞 작업 오류는 그쪽에서 알림 */ } }
    const d = state.diary;
    if (!d) return 0;
    const todo = missingKo(d, texts).filter(t => retry || !trFailed.has(t));
    if (!todo.length) return 0;
    const job = (async () => {
        let done = 0, fmtFail = 0, lastErr = null;
        const ask = part => askScribe(ctx(), state.settings, { system: TRANSLATE_SYSTEM.ko, user: buildTranslate(part), parse: t => parseTranslate(t, part.length), what: '번역', profileId: state.settings.translate.profileId, thinkOff: state.settings.translate.thinkOff });
        // 형식이 깨지면 반으로 나눠 다시, 한 줄까지 내려가도 안 되면 그 줄만 실패로 둡니다.
        // 일부 번호만 받으면 받은 것만 저장하고 빠진 것은 한 번 더 묶어 보냅니다.
        const run = async (part, depth = 0) => {
            if (state.diary !== d || !part.length) return true;
            let value;
            try { ({ value } = await ask(part)); } catch (e) {
                if (e?.kind !== 'format') throw e;                 // 호출 실패·거절·중지는 위로
                if (part.length === 1) { trFailed.add(part[0]); fmtFail++; lastErr = e; return true; }
                const mid = Math.ceil(part.length / 2);
                return (await run(part.slice(0, mid), depth + 1)) && run(part.slice(mid), depth + 1);
            }
            const miss = [];
            part.forEach((en, k) => { if (value[k]) { putKo(d, en, value[k]); done++; } else miss.push(en); });
            if (miss.length && depth < 4) return run(miss, depth + 1);
            miss.forEach(t => { trFailed.add(t); fmtFail++; });
            return true;
        };
        try {
            for (const part of chunks(todo)) if (!(await run(part))) break;
        } catch (e) {
            notify('error', e?.message || '번역 실패', e?.detail);
        }
        if (fmtFail) notify('error', `번역 응답 형식이 맞지 않아 ${fmtFail}개는 번역하지 못했습니다${lastErr ? ` (${lastErr.message.replace(/^.*\(/, '(')})` : ''}. [다시 번역]으로 다시 시도할 수 있습니다.`, lastErr?.detail);
        if (done && state.diary === d) await saveDiary(d).catch(() => {});
        return done;
    })();
    trJob = job;
    try { return await job; } finally { trJob = null; ui.refresh(); ui.refreshRecap?.(); }
}
const tr = t => (t ? koOf(state.diary, t) ?? t : t);

Object.assign(app, {
    ko: t => { if (!state.diary) return null; const k = koOf(state.diary, t); return k !== null && untranslated(k) ? null : k; },
    translating: () => !!trJob,
    translateMissing,
    /** 화면에 보이는 모든 영어 글(기록·장면·인연) */
    visibleTexts: () => {
        const d = state.diary;
        if (!d) return [];
        const B = app.bonds();
        const P = builtPlot();
        return [...d.entries.flatMap(entryTexts), ...(d.acts || []).flatMap(entryTexts), ...(d.volumes || []).flatMap(entryTexts), ...sceneTexts(B.scene), ...B.bonds.flatMap(bondTexts), ...B.ties.flatMap(tieTexts),
            ...P.threads.map(t => t.text), ...P.divergences.map(x => x.text)];
    },
    /** 한국어로 고친 글을 영어로 되돌려 그 항목만 바꿉니다. target: {type:'entry'|'title'|'item', id} */
    editKo: async (target, koText) => {
        const d = state.diary, k = String(koText || '').trim();
        if (!d || !k) return;
        let en;
        try {
            const { value } = await askScribe(ctx(), state.settings, { system: TRANSLATE_SYSTEM.en, user: buildTranslate([k]), parse: t => parseTranslate(t, 1), what: '번역', profileId: state.settings.translate.profileId, thinkOff: state.settings.translate.thinkOff });
            en = value[0];
        } catch (e) { notify('error', `${e?.message || '번역 실패'} — 고친 글을 저장하지 않았습니다`, e?.detail); return; }
        if (!en) return;
        putKo(d, en, k);
        if (target.type === 'item') { editItem(overlay(), target.id, { text: en }); await touchBonds(); return; }
        if (target.type === 'plot') { editPlot(plotOverlay(), target.id, { text: en }); bump(d); plotCache = null; await saveDiary(d).catch(() => {}); ui.render(); return; }
        const e = [...d.entries, ...(d.acts || []), ...(d.volumes || [])].find(x => x.id === target.id);
        if (!e) return;
        if (target.type === 'title') e.title = en; else { e.summary = en; e.edited = true; }
        bump(d);
        try { await saveDiary(d); } catch { /* 알림 이미 함 */ }
        ui.render();
    },
    episodes: () => (state.diary ? episodes(state.diary.entries) : []),
    recap: () => {
        const d = state.diary;
        if (!d) return null;
        const list = recapEntries(d.entries, state.settings.read.recapEntries);
        if (!list.length) return null;
        return { chat: cardName() || state.chatId, entries: list, scene: sceneState(d.entries), total: d.entries.filter(e => !e.empty).length };
    },
    recapTexts: () => { const r = app.recap(); return r ? [...r.entries.flatMap(entryTexts), ...sceneTexts(r.scene)] : []; },
    /** 그 메시지로 이동(SillyTavern /chat-jump, 없으면 화면에 있는 메시지로 스크롤) */
    jump: async i => {
        const c = ctx();
        ui.close(); ui.closeRecap?.();
        try {
            if (typeof c.executeSlashCommandsWithOptions === 'function') { await c.executeSlashCommandsWithOptions(`/chat-jump ${i}`, { handleExecutionErrors: false }); return; }
        } catch { /* 아래 방식 */ }
        const el = document.querySelector?.(`.mes[mesid="${i}"]`);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
        notify('info', `#${i} 메시지가 화면에 불러와져 있지 않습니다. 채팅 맨 위의 [더 보기]로 불러온 뒤 다시 누르세요.`);
    },
    /** 전략 브리핑 마크다운 — lang 'ko'면 번역 안 된 것을 먼저 번역합니다. */
    briefing: async (lang = 'ko') => {
        const d = state.diary;
        if (!d) throw new Error('채팅을 열어 주세요.');
        const B = app.bonds();
        const recent = d.entries.filter(e => !e.empty && !e.stale).slice(-state.settings.read.briefRecent);
        if (lang === 'ko') await translateMissing([...recent.flatMap(entryTexts), ...sceneTexts(B.scene), ...B.bonds.flatMap(bondTexts), ...B.ties.flatMap(tieTexts)], { retry: true });
        const t = lang === 'ko' ? tr : x => x;
        const tri = statusTrack();
        const date = new Date().toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US');
        const P = builtPlot();
        if (lang === 'ko') await translateMissing([...P.threads.map(x => x.text), ...P.divergences.map(x => x.text)], { retry: true });
        const outline = [...(d.volumes || []).map((v, k) => ({ label: lang === 'ko' ? `${k + 1}권` : `Vol. ${k + 1}`, item: v })), ...(d.acts || []).map((a, k) => ({ label: lang === 'ko' ? `${k + 1}막` : `Act ${k + 1}`, item: a }))]
            .sort((a, b) => a.item.from.i - b.item.from.i || (a.label.includes('권') || a.label.startsWith('Vol') ? -1 : 1));
        if (lang === 'ko') await translateMissing(outline.flatMap(o => entryTexts(o.item)), { retry: true });
        return briefing({ outline, plot: P, title: `${lang === 'ko' ? '전략 브리핑' : 'Strategy briefing'} — ${cardName() || state.chatId}`, date, scene: B.scene, status: tri?.confirmed, built: B, entries: d.entries, names: names().list, userName: B.userName, recent: state.settings.read.briefRecent, tr: t, lang });
    },
    journal: name => state.diary?.journals?.[String(name).normalize('NFKC').trim().toLowerCase()] || null,
    journalBusy: new Set(),
    /** 상대 시점 일기 쓰기(읽기 전용, 주입 안 함) */
    writeJournal: async name => {
        const d = state.diary;
        if (!d || app.journalBusy.has(name)) return;
        const b = built().bonds.find(x => x.name === name);
        if (!b) return;
        app.journalBusy.add(name); ui.render();
        try {
            const user = buildJournal({ bond: b, userName: ctx().name1 || '', entries: d.entries, resolve: resolveName, n: state.settings.read.journalEntries });
            const { value } = await askScribe(ctx(), state.settings, { system: JOURNAL_SYSTEM, user, parse: parseJournal, maxTokens: Math.max(state.settings.scribe.maxTokens, 2500), what: '일기' });
            if (state.diary !== d) return;
            d.journals ||= {};
            d.journals[String(name).normalize('NFKC').trim().toLowerCase()] = { name, text: value, upTo: b.last, at: Date.now() };
            await saveDiary(d).catch(() => {});
        } catch (e) { notify('error', e?.message || '일기 쓰기 실패', e?.detail); }
        finally { app.journalBusy.delete(name); ui.refresh(); }
    },
});

/** 채팅을 열 때 지난 이야기 카드 — 같은 채팅을 다시 불러오는 것(CHAT_CHANGED 반복)에는 다시 띄우지 않습니다. */
let recapShownFor = null;
function maybeRecap() {
    const s = state.settings;
    if (!state.diary || recapShownFor === state.chatId) return;
    recapShownFor = state.chatId;
    if (!s.enabled || !s.read.recapOnOpen || !app.recap()) return;
    ui.showRecap?.();
    if (s.read.autoTranslate) translateMissing(app.recapTexts()).catch(() => {});
}

// ---------- v0.5 창 동작: 막·권, 약속·복선, 검색 ----------
Object.assign(app, {
    groups: () => (state.diary ? groupEpisodes(episodes(state.diary.entries), state.diary.acts || [], state.diary.volumes || []) : []),
    layersBusy: () => !!layerJob,
    layerInfo: () => {
        const d = state.diary, L = state.settings.layers;
        if (!d) return null;
        const frontier = layerFrontier(d);
        return { acts: (d.acts || []).length, volumes: (d.volumes || []).length, nextActs: planActs(d.entries, d.acts || [], { ...L, frontier }).length, nextVolumes: planVolumes(d.acts || [], d.volumes || [], L).length, overlap: overlapActs(d.acts || [], d.entries, frontier).length };
    },
    /** 최근 회와 겹쳐 ①에서 접히지 못하는 막을 지우고, 최근 회를 뺀 범위로 다시 묶습니다. */
    regroupOverlap: async () => {
        const d = state.diary;
        if (!d) return;
        const ids = new Set(overlapActs(d.acts || [], d.entries, layerFrontier(d)).map(a => a.id));
        if (!ids.size) { notify('info', '최근 회와 겹친 막이 없습니다.'); return; }
        d.acts = d.acts.filter(a => !ids.has(a.id));
        d.volumes = (d.volumes || []).filter(v => !v.actIds.some(id => ids.has(id)));
        logChange(d, 'layer', `최근 회와 겹친 막 ${ids.size}개 다시 묶기`, []);
        bump(d); await saveDiary(d).catch(() => {});
        const n = await updateLayers();
        notify('success', `겹친 막 ${ids.size}개를 지우고 막·권 ${n}개를 다시 묶었습니다.`);
    },
    buildLayers: async () => {
        const n = await updateLayers();
        notify(n ? 'success' : 'info', n ? `막·권 요약 ${n}개를 만들었습니다.` : '지금 묶을 막·권이 없습니다. 막은 뒤에 장이 하나 더 쌓여 경계가 정해져야 닫힙니다.');
    },
    /** 막·권 하나를 지우면 그 아래 장이 다시 묶음 대기로 돌아갑니다(다음 기록 확정 때 다시 묶음). */
    dropLayer: async id => {
        const d = state.diary;
        if (!d) return;
        const isVol = (d.volumes || []).some(v => v.id === id);
        if (isVol) d.volumes = d.volumes.filter(v => v.id !== id);
        else { d.acts = (d.acts || []).filter(a => a.id !== id); d.volumes = (d.volumes || []).filter(v => !v.actIds.includes(id)); }
        bump(d); await saveDiary(d).catch(() => {}); ui.render();
    },
    editLayer: async (id, summary) => {
        const x = [...(state.diary?.acts || []), ...(state.diary?.volumes || [])].find(y => y.id === id);
        if (!x || !summary.trim()) return;
        x.summary = summary.trim(); x.edited = true; bump(state.diary);
        await saveDiary(state.diary).catch(() => {}); ui.render();
    },
    plot: () => (state.diary ? builtPlot() : null),
    addPlot: async (type, kind, text) => {
        const chat = ctx().chat || [];
        if (!addPlot(plotOverlay(), { type, kind, text, at: Math.max(0, chat.length - 1) })) return;
        await touchPlot();
    },
    /** patch: {status:'open'|'resolved'} | {hidden:true} | {text} */
    editPlot: async (id, patch) => { editPlot(plotOverlay(), id, patch); await touchPlot(); },
    restorePlot: async () => { plotOverlay().edits = {}; await touchPlot(); },
    searchInfo: () => {
        const d = state.diary, S = state.settings.search;
        if (!d) return null;
        return { enabled: S.enabled, hasKey: !!S.apiKey, indexed: Object.keys(d.vectors || {}).length, missing: S.apiKey ? missingVectors(d, S).length : null, busy: !!indexJob, last: state.lastRecall };
    },
    indexNow: async () => {
        const n = await updateIndex();
        if (n) notify('success', `기록 ${n}개를 검색 색인에 넣었습니다.`);
        ui.render();
    },
    /** 키·모델만으로 Voyage를 한 번 불러 봅니다(기억에는 저장하지 않음). */
    testSearch: async () => {
        const S = state.settings.search, t0 = Date.now();
        try {
            const [a, b] = await embed({ ...S, apiKey: S.apiKey }, ['Kai promised to meet 하늘 at dawn on the roof.', '지붕 위에서 새벽에 만나기로 한 약속'], 'document');
            return { ok: true, ms: Date.now() - t0, dims: a.length, score: (() => { let d = 0, na = 0, nb = 0; for (let k = 0; k < a.length; k++) { d += a[k] * b[k]; na += a[k] * a[k]; nb += b[k] * b[k]; } return d / Math.sqrt(na * nb); })() };
        } catch (e) { return { ok: false, ms: Date.now() - t0, message: e?.message || String(e), detail: e?.detail || '' }; }
    },
    clearIndex: async () => { if (!state.diary) return; state.diary.vectors = {}; state.qCache = null; await saveDiary(state.diary).catch(() => {}); ui.render(); },
});
// ---------- v0.6 가져오기 · 인계 · 페르소나 · 변경 기록 ----------
/** 가져오기·인계 직전 상태를 하나만 보관해 통째로 되돌릴 수 있게 합니다. */
function snapshot(d, label) {
    const { undo, changes, vectors, ...rest } = d;
    d.undo = { at: Date.now(), label, data: JSON.stringify(rest) };
}
function lastUserIndex(chat) {
    for (let i = chat.length - 1; i >= 0; i--) if (chat[i]?.is_user && !chat[i]?.is_system) return i;
    return chat.length;
}
/** 한 장 분량(토큰)에 맞춰 다른 기억 요약 확장 턴 몇 개를 한 장으로 묶을지 어림합니다. */
function turnsPerEntry(chat) {
    const story = chat.filter(m => m && !m.is_system).slice(-80);
    if (!story.length) return 4;
    const avg = story.reduce((a, m) => a + estimateTokens(m.mes), 0) / story.length * 2;
    return Math.max(2, Math.min(12, Math.round(state.settings.record.batchTokens / Math.max(1, avg))));
}
Object.assign(app, {
    /** 파일 글을 읽어 가져오기 계획만 세웁니다(저장 안 함). */
    importPlan: text => {
        let raw;
        try { raw = JSON.parse(text); } catch { return { error: 'JSON 파일이 아닙니다.' }; }
        const c = ctx(), chat = c.chat || [];
        const p = importPlan(raw, { chatLength: chat.length, lastUser: lastUserIndex(chat), userName: c.name1 || '', turnsPerEntry: turnsPerEntry(chat) });
        if (p.error) return p;
        p.forChat = state.chatId; p.forDiary = state.diary?.id || null;
        if (p.chatId && p.chatId !== state.chatId) p.warnings.unshift(`다른 채팅(${p.chatId})에서 내보낸 파일입니다. 메시지 번호가 이 채팅과 같아야 장이 맞습니다(같은 채팅의 복사본·분기면 괜찮음).`);
        return p;
    },
    /** opts: { replace, names, threads, world, pins, persona } */
    applyImport: async (p, opts = {}) => {
        const d = state.diary, c = ctx(), chat = c.chat || [];
        if (!d) return false;
        if (p.forChat !== state.chatId || p.forDiary !== d.id) { notify('warning', '가져오기 파일을 고른 뒤 채팅이 바뀌었습니다. 이 채팅에서 파일을 다시 고르세요.'); return false; }
        if (recorder.running || layerJob) { notify('warning', '기록·막 묶기가 끝난 뒤에 가져오세요.'); return false; }
        if (d.entries.length && !opts.replace) { notify('warning', '이미 기록이 있습니다. [기존 기록 바꾸기]를 켜야 가져옵니다.'); return false; }
        snapshot(d, '다른 기억 요약 확장 가져오기');
        const items = [];
        if (opts.replace) { d.entries = []; d.acts = []; d.volumes = []; d.vectors = {}; }
        const idMap = new Map();
        for (const e of p.entries) {
            const { turns, ...rest } = e;
            const entry = { ...rest, from: { i: e.from.i, date: chat[e.from.i]?.send_date ?? null }, to: { i: e.to.i, date: chat[e.to.i]?.send_date ?? null },
                hash: recorder.rangeHash(chat, e.from.i, e.to.i), tokens: 0, profile: '', at: Date.now(), stale: false };
            for (let i = e.from.i; i <= e.to.i; i++) if (isStory(chat[i])) entry.tokens += estimateTokens(chat[i].mes);
            idMap.set(e.id, entry);
            d.entries.push(entry);
            items.push({ type: 'entry', ref: entry.id, text: `#${entry.from.i}–#${entry.to.i} ${entry.title}` });
        }
        d.entries.sort((a, b) => a.from.i - b.from.i);
        for (const a of p.acts || []) {
            const es = a.entryIds.map(id => idMap.get(id)).filter(Boolean);
            if (es.length < 2) continue;
            const act = makeAct(es, { title: a.title, logline: a.logline, summary: a.summary, quotes: a.quotes || [] }, '');
            d.acts.push(act);
            items.push({ type: 'act', ref: act.id, text: act.logline || act.title });
        }
        d.acts.sort((a, b) => a.from.i - b.from.i);
        if (opts.names !== false) for (const n of p.names || []) {
            const forms = [n.canon, ...Object.values(n.forms || {}), ...(n.variants || [])];
            const hit = forms.map(f => findByForm(names(), f)).find(Boolean);
            if (hit) { for (const f of forms) if (f && !findByForm(names(), f)) (hit.variants ||= []).push(f); }
            else names().list.push(cleanEntry(n));
        }
        if (opts.world !== false) for (const w of p.world || []) { const x = addPlot(plotOverlay(), { type: 'world', text: w, at: 0, src: 'import' }); if (x) items.push({ type: 'world', ref: x.id, text: w }); }
        if (opts.threads !== false) for (const t of p.looseThreads || []) addPlot(plotOverlay(), { type: 'thread', kind: 'foreshadow', text: t, at: 0, src: 'import' });
        if (opts.pins !== false) for (const pin of p.pins || []) { const x = addPin(overlay(), resolveName(pin.name), pin.text); if (x) { x.src = 'import'; items.push({ type: 'pin', ref: x.id, text: `${pin.name}: ${pin.text.slice(0, 80)}` }); } }
        if (opts.persona !== false && p.persona && c.name1) {
            const cur = persona();
            if (!cur?.appearance && !cur?.forms?.length) { state.settings.personas[personaKey(c.name1)] = cleanPersona(p.persona, c.name1); c.saveSettingsDebounced(); }
        }
        if (opts.threads === false) {
            for (const e of d.entries) if (e.imported) e.plot = { opened: [], resolved: [], diverged: [] };
        } else {
            for (const e of p.entries) (e.plot?.opened || []).forEach((t, j) => items.push({ type: 'thread', ref: `${e.id}:t${j}`, text: t.text }));
        }
        logChange(d, 'import', `다른 기억 요약 확장 가져오기 · 장 ${p.entries.length}개`, items, { undoable: true });
        bump(d); builtCache = null; plotCache = null; state.injCache = null;
        await saveDiary(d).catch(() => {});
        refreshPending(); reconcileSoon(true);
        notify('success', `가져왔습니다: 장 ${p.entries.length}개, 막 ${(p.acts || []).length}개. 이어지는 부분은 평소처럼 서기가 기록합니다.`);
        afterRecord().catch(() => {});
        ui.render();
        return true;
    },
    // 인계
    carryInfo: () => {
        const k = cardKey(), c = k ? state.settings.carry[k] : null;
        return { key: k, card: cardName(), outgoing: c && c.from === state.chatId ? { ...carryStats(c), at: c.at } : null,
            incoming: c && c.from !== state.chatId && state.diary && !state.diary.carry && !state.diary.carryDeclined?.includes(c.at) ? { ...carryStats(c), at: c.at, from: c.from } : null,
            received: state.diary?.carry ? { ...carryStats(state.diary.carry), at: state.diary.carry.at, from: state.diary.carry.from } : null };
    },
    /** 이 채팅의 기억으로 인계 묶음을 만들어 카드별로 맡겨 둡니다. */
    prepareCarry: async () => {
        const d = state.diary, k = cardKey();
        if (!d || !k) return;
        const live = d.entries.filter(e => !e.stale && !e.empty);
        const boundary = live.length ? Math.max(...live.map(e => e.to.i)) : -1;
        const s = state.settings;
        const sp = await storyPlan({ entries: d.entries, boundary, settings: { ...s, inject: { ...s.inject, story: true, storyBudget: s.handoff.budget } }, count, acts: d.acts || [], volumes: d.volumes || [] });
        // 이어서 인계할 때: 이번 채팅 줄거리를 먼저 넣고, 남는 예산만큼 이전 인계 줄거리를 뒤(최신)부터 붙입니다.
        const mine = sp.blocks.join('\n\n');
        let room = s.handoff.budget - (mine ? await count(mine) : 0);
        const older = [];
        for (const para of String(d.carry?.story || '').split(/\n{2,}/).reverse()) {
            if (!para.trim()) continue;
            const t = await count(para);
            if (t > room) break;
            room -= t; older.unshift(para);
        }
        const story = [older.join('\n\n'), mine].filter(Boolean).join('\n\n');
        const pack = makeCarry({ chatId: state.chatId, card: cardName(), story, built: built(), plot: builtPlot(), names: names().list, scene: sceneState(d.entries), itemsPerBond: s.bonds.itemsPerBond });
        s.carry[k] = pack; ctx().saveSettingsDebounced();
        notify('success', `인계 묶음을 만들었습니다. 같은 카드로 새 채팅을 열면 비망록 → 기록 탭에서 받을 수 있습니다.`);
        ui.render();
    },
    acceptCarry: async () => {
        const d = state.diary, k = cardKey(), pack = k ? state.settings.carry[k] : null, c = ctx();
        if (!d || !pack) return;
        if (d.entries.some(e => !e.empty)) {
            const ok = await c.callGenericPopup(`<p>이 채팅에는 이미 기록이 ${d.entries.filter(e => !e.empty).length}개 있습니다. 이전 채팅(${escapeHtml(pack.from || '')})의 줄거리·인연록을 그 밑바탕으로 받을까요?</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '받기', cancelButton: '취소' });
            if (ok !== 1) return;
        }
        snapshot(d, '인계 받기');
        d.carry = structuredClone(pack);
        const items = [];
        for (const n of pack.names || []) if (!findByForm(names(), n.canon)) names().list.push(cleanEntry(n));
        for (const t of pack.threads || []) { const x = addPlot(plotOverlay(), { type: 'thread', kind: t.kind, text: t.text, at: 0, src: 'carry' }); if (x) items.push({ type: 'thread', ref: x.id, text: t.text }); }
        for (const t of pack.divergences || []) addPlot(plotOverlay(), { type: 'divergence', text: t, at: 0, src: 'carry' });
        for (const t of pack.world || []) addPlot(plotOverlay(), { type: 'world', text: t, at: 0, src: 'carry' });
        for (const b of pack.bonds || []) for (const t of b.pins || []) { const x = addPin(overlay(), resolveName(b.name), t); if (x) x.src = 'carry'; }
        logChange(d, 'carry', `이전 채팅에서 인계 · 인연 ${pack.bonds.length}명`, items, { undoable: true });
        bump(d); builtCache = null; plotCache = null; state.injCache = null;
        await saveDiary(d).catch(() => {});
        notify('success', '이전 채팅의 기억을 이어받았습니다. 지난 줄거리는 ① 맨 앞에, 인연록은 밑바탕으로 들어갑니다.');
        ui.render();
    },
    declineCarry: async () => {
        const d = state.diary, k = cardKey(), pack = k ? state.settings.carry[k] : null;
        if (!d || !pack) return;
        (d.carryDeclined ||= []).push(pack.at);
        await saveDiary(d).catch(() => {}); ui.render();
    },
    dropCarry: () => { const k = cardKey(); if (k) { delete state.settings.carry[k]; ctx().saveSettingsDebounced(); ui.render(); } },
    // 페르소나
    persona: () => ({ name: ctx().name1 || '', data: persona() }),
    savePersona: async data => {
        const me = ctx().name1 || '';
        if (!me) return;
        const p = cleanPersona(data, me);
        if (!p.forms.length && !p.appearance) delete state.settings.personas[personaKey(me)];
        else state.settings.personas[personaKey(me)] = p;
        ctx().saveSettingsDebounced();
        builtCache = null; state.injCache = null;
        notify('success', `페르소나 「${me}」 공용 명부를 저장했습니다. 이 이름을 쓰는 모든 채팅에 적용됩니다.`);
        ui.render();
    },
    // 다른 확장 연동
    rosterJSON: () => JSON.stringify(rosterExport(), null, 2),
    // 변경 기록
    changes: () => (state.diary?.changes || []).slice().reverse(),
    canUndo: () => (state.diary?.undo ? { label: state.diary.undo.label, at: state.diary.undo.at } : null),
    revertItem: async (changeId, k) => {
        const d = state.diary, ch = d?.changes?.find(x => x.id === changeId), it = ch?.items[k];
        if (!it || it.reverted) return;
        if (it.type === 'entry') d.entries = d.entries.filter(e => e.id !== it.ref);
        else if (it.type === 'fact') editItem(overlay(), it.ref, { hidden: true });
        else if (it.type === 'thread' || it.type === 'divergence' || it.type === 'world') editPlot(plotOverlay(), it.ref, { hidden: true });
        else if (it.type === 'resolved') editPlot(plotOverlay(), it.ref, { status: 'open' });
        else if (it.type === 'act') d.acts = d.acts.filter(a => a.id !== it.ref);
        else if (it.type === 'volume') d.volumes = d.volumes.filter(v => v.id !== it.ref);
        else if (it.type === 'pin') removePin(overlay(), it.ref);
        else return;
        it.reverted = true;
        if (it.type === 'entry' || it.type === 'act') resolveLayers(d);
        bump(d); builtCache = null; plotCache = null;
        await saveDiary(d).catch(() => {});
        if (it.type === 'entry') { refreshPending(); reconcileSoon(); }
        ui.render();
    },
    /** 마지막 가져오기·인계 직전으로 통째로 되돌립니다. */
    undoLast: async () => {
        const d = state.diary, c = ctx();
        if (!d?.undo) return;
        if (recorder.running || layerJob) { notify('warning', '기록·막 묶기가 끝난 뒤에 되돌리세요.'); return; }
        const ok = await c.callGenericPopup(`<p>「${escapeHtml(d.undo.label)}」 직전 상태로 기억 전체를 되돌릴까요? 그 뒤에 쓴 기록도 함께 사라집니다.</p>`, c.POPUP_TYPE.CONFIRM, '', { okButton: '되돌리기', cancelButton: '취소' });
        if (ok !== 1) return;
        const prev = JSON.parse(d.undo.data), changes = d.changes || [];
        for (const k of Object.keys(d)) delete d[k];
        Object.assign(d, prev, { changes, vectors: {} });
        logChange(d, 'import', '되돌림: 가져오기·인계 직전으로', []);
        bump(d); builtCache = null; plotCache = null; state.injCache = null;
        await saveDiary(d).catch(() => {});
        refreshPending(); reconcileSoon(true); ui.render();
    },
});
/** 다른 확장용 명부: 이름·표기·관계 단계(지금 채팅) */
function rosterExport() {
    const d = state.diary, me = ctx().name1 || '';
    if (!d) return null;
    const b = built(), byName = new Map(b.bonds.map(x => [x.name, x]));
    const sc = sceneState(d.entries);
    return {
        source: 'bimangrok', version: VERSION, chatId: state.chatId, rev: d.rev || 0,
        user: { name: me, aliases: persona()?.forms || [], appearance: persona()?.appearance || '' },
        present: presentNames(sc, resolveName, me, fallbackPresent()),
        people: names().list.filter(e => e.kind === 'person').map(e => ({
            name: e.canon, ko: e.forms?.ko || '', aliases: [...new Set([...Object.values(e.forms || {}), ...(e.variants || [])])].filter(x => x !== e.canon),
            stage: byName.get(e.canon)?.stage || '', callsUser: byName.get(e.canon)?.callsUser || '', userCalls: byName.get(e.canon)?.userCalls || '',
        })),
    };
}
globalThis.Bimangrok = Object.freeze({
    version: VERSION,
    /** 지금 채팅의 인물 명부(이름·별칭·관계 단계)와 장면에 있는 인물. 기억이 없으면 null */
    roster: () => { try { return rosterExport(); } catch { return null; } },
    /** 이름 하나를 명부의 대표 표기로 */
    resolve: name => resolveName(name),
    /** 'bimangrok:updated' 이벤트(document)로 바뀐 때를 알 수 있습니다 */
    event: 'bimangrok:updated',
});

async function touchPlot() { bump(state.diary); plotCache = null; await saveDiary(state.diary).catch(() => {}); ui.render(); }

const d0rev = () => state.diary?.rev || 0;
async function touchBonds() { bump(state.diary); builtCache = null; await saveDiary(state.diary).catch(() => {}); ui.render(); }
const ui = new DiaryWindow(app);
globalThis.__bimangrok = app; // 콘솔 점검·내부 시험용

// ---------- 시작 ----------
(function init() {
    const c = ctx();
    state.settings = loadSettings(c);
    const ev = c.eventSource, T = c.eventTypes || c.event_types;
    ev.on(T.CHAT_CHANGED, () => { loadChat(); });
    ev.on(T.MESSAGE_SENT, onSent);
    if (T.MESSAGE_RECEIVED) ev.on(T.MESSAGE_RECEIVED, () => { onReceived().catch(e => console.warn(TAG, '상태창 확인 오류', e)); });
    ev.on(T.GENERATION_STARTED, onGenerationStarted);
    for (const t of [T.MESSAGE_EDITED, T.MESSAGE_SWIPED, T.MESSAGE_DELETED, T.MESSAGE_SWIPE_DELETED]) if (t) ev.on(t, () => onChanged());
    ui.registerMenu();
    console.info(TAG, `v${VERSION} 준비됨 (설정 키: ${KEY})`);
    if (c.getCurrentChatId?.()) loadChat();
})();
