// B. 인연록 — 유저와 상대마다 하나, 상대끼리는 관계선.
// 서기가 기록마다 남긴 변화(entry.bonds·entry.ties)를 기록 순서대로 접어서 만듭니다(순수 함수).
// 그래서 기록을 지우거나 다시 쓰면 인연록도 저절로 따라 바뀝니다.
// 사용자가 손댄 것(못박기·숨긴 항목·고친 글·인지 범위)은 diary.bonds에 따로 두고 위에 덮습니다.

import { relevantItems } from './relevance.js';
import { nameKey, stripNotes, titleBase, foldHan, isBareTitle } from './namekey.js';

export const FACT_KINDS = ['first', 'promise', 'gift', 'date', 'like', 'secret', 'fact'];
export const FACT_LABEL = { first: '처음', promise: '약속·조건', gift: '선물', date: '기념일', like: '취향', secret: '비밀', fact: '사실' };
const uid = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
// 이름 비교는 괄호 메모·번체/간체 차이를 무시합니다(namekey.js).
const norm = nameKey;
export const bondKey = nameKey;

/**
 * 이름 → 인연록 대표 이름. 명부(resolve)로 맞춘 뒤 괄호 메모를 떼고,
 * 호칭이 붙어 있으면 이미 아는 이름으로 합칩니다(한서 장군 → 한서).
 * @param {(n:string)=>string} resolve
 * @param {string[]} raw 기록에 나온 이름 전부(어느 이름이 '아는 이름'인지 정함)
 */
export function makeCanon(resolve, raw, userName = '') {
    const show = new Map();
    const add = n => {
        const r = stripNotes(resolve(n));
        if (!r) return;
        if (!show.has(norm(r))) show.set(norm(r), r);
        // 원래 표기도 같은 대표 이름을 가리키게(명부로 합쳐진 한글 표기에 호칭이 붙어도 찾도록)
        const raw = norm(n);
        if (raw && !show.has(raw)) show.set(raw, show.get(norm(r)));
    };
    if (userName) add(userName);
    for (const n of raw) if (n) add(n);
    const known = k => show.has(k);
    const cache = new Map();
    return n => {
        const s = String(n ?? '').trim();
        if (!s) return '';
        if (cache.has(s)) return cache.get(s);
        let r = stripNotes(resolve(s));
        let base = titleBase(r, known);
        if (!base) { const r2 = stripNotes(resolve(stripNotes(s))); if (norm(r2) !== norm(r)) { r = r2; base = titleBase(r, known); } }
        const out = base ? show.get(base) : (show.get(norm(r)) || r);
        cache.set(s, out);
        return out;
    };
}

/** 기록·밑바탕에 나온 이름 전부 */
function rawNames(entries, base, baseTies) {
    const out = [];
    for (const b of base) out.push(b.name);
    for (const t of baseTies) out.push(t.from, t.to);
    for (const e of entries) {
        for (const b of e.bonds || []) { out.push(b.with); for (const f of b.facts || []) out.push(...(f.knownBy || [])); }
        for (const t of e.ties || []) out.push(t.from, t.to);
        out.push(...(e.state?.present || []));
    }
    return out.filter(Boolean);
}

/** 예전 판(norm이 달랐을 때) 열쇠로 저장된 못박기·숨긴 관계선을 지금 열쇠로 다시 묶습니다. */
function rekey(obj, keyFn) {
    const m = new Map();
    for (const [k, v] of Object.entries(obj || {})) {
        const nk = keyFn(k);
        if (Array.isArray(v)) m.set(nk, [...(m.get(nk) || []), ...v]);
        else m.set(nk, { ...(m.get(nk) || {}), ...v });
    }
    return m;
}
const str = (v, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const list = (v, n = 12) => (Array.isArray(v) ? v.map(x => str(x, 60)).filter(Boolean).slice(0, n) : []);

export function emptyBonds() { return { pins: {}, edits: {}, ties: {} }; }

/** 서기 응답의 bonds·ties·transient를 정리합니다. */
export function parseBondParts(obj) {
    const bonds = Array.isArray(obj?.bonds) ? obj.bonds.filter(b => b && str(b.with, 60)).slice(0, 8).map(b => ({
        with: str(b.with, 60),
        stage: str(b.stage, 300), why: str(b.stage_why, 600),
        callsUser: str(b.calls_user, 120), userCalls: str(b.user_calls, 120), selfRef: str(b.self_ref, 120),
        facts: Array.isArray(b.facts) ? b.facts.filter(f => f && str(f.text)).slice(0, 8).map(f => ({
            kind: FACT_KINDS.includes(f.kind) ? f.kind : 'fact', text: str(f.text), knownBy: list(f.known_by),
            ...(str(f.evidence, 24) ? { evidence: str(f.evidence, 24) } : {}),
            ...(Number.isInteger(f.source) ? { source: f.source } : {}),
            ...(str(f.replaces, 100) ? { replaces: str(f.replaces, 100) } : {}),
        })) : [],
        intimacy: str(b.intimacy, 400),
    })) : [];
    const ties = Array.isArray(obj?.ties) ? obj.ties.filter(t => t && str(t.from, 60) && str(t.to, 60) && (str(t.feeling) || str(t.calls))).slice(0, 8).map(t => ({
        from: str(t.from, 60), to: str(t.to, 60), feeling: str(t.feeling, 300), note: str(t.note, 600), calls: str(t.calls, 120),
    })) : [];
    const st = obj?.state && typeof obj.state === 'object' ? obj.state : {};
    const transient = Array.isArray(st.transient) ? st.transient.filter(t => t && str(t.who, 60) && str(t.what, 200)).slice(0, 10).map(t => ({ who: str(t.who, 60), what: str(t.what, 200) })) : [];
    return { bonds, ties, transient };
}

/**
 * 인연록을 접습니다.
 * @param {object} p
 * @param {object[]} p.entries 기억 기록
 * @param {object} [p.overlay] diary.bonds
 * @param {(name:string)=>string} [p.resolve] 이름 → 대표 표기(명부)
 * @param {string} [p.userName]
 * @param {number} [p.sceneKeep] 관계별 최근 장면 이력 개수
 * @param {string[]} [p.knownNames] 명부·페르소나의 모든 표기(호칭을 뗄 때 '아는 이름'으로 씀)
 */
export function buildBonds({ entries, overlay = emptyBonds(), resolve = x => x, userName = '', sceneKeep = 3, base = [], baseTies = [], knownNames = [] }) {
    const map = new Map(), ties = new Map();
    const canon = makeCanon(resolve, [...knownNames, ...rawNames(entries, base, baseTies)], userName);
    resolve = canon;
    const userKey = userName ? norm(canon(userName)) : '';
    const isUser = n => !!userKey && norm(n) === userKey;
    const get = name => {
        let b = map.get(norm(name));
        if (!b) { b = { name, stage: '', stageHistory: [], callsUser: '', userCalls: '', selfRef: '', addressHistory: [], items: [], scenes: [], lines: [], last: -1 }; map.set(norm(name), b); }
        return b;
    };
    // 인계받은 인연록이 밑바탕(이전 채팅). 새 기록이 그 위에 쌓입니다.
    base.forEach((src, k) => {
        const name = resolve(src.name);
        if (!name || isUser(name)) return;
        const b = get(name);
        if (src.stage) { b.stage = src.stage; b.stageHistory.push({ stage: src.stage, why: '', at: '이전 채팅', from: '' }); }
        b.callsUser = src.callsUser || b.callsUser; b.userCalls = src.userCalls || b.userCalls; b.selfRef = src.selfRef || b.selfRef;
        (src.items || []).forEach((x, j) => b.items.push({ id: `carry:${k}:${j}`, kind: x.kind, text: x.text, knownBy: (x.knownBy || []).map(resolve), unconfirmed: !!x.unconfirmed, at: '이전 채팅', i: -1 }));
        for (const l of src.lines || []) b.lines.push({ text: l, at: '이전 채팅' });
    });
    for (const t of baseTies) {
        const from = resolve(t.from), to = resolve(t.to);
        if (from && to && norm(from) !== norm(to)) ties.set(`${norm(from)}>${norm(to)}`, { from, to, feeling: t.feeling, note: t.note, calls: t.calls || '', at: '이전 채팅', history: [] });
    }
    const pool = entries.filter(e => !e.stale && !e.empty).sort((a, b) => a.from.i - b.from.i);
    const links = new Map();
    for (const e of pool) {
        const at = `#${e.from.i}–#${e.to.i}`;
        (e.bonds || []).forEach((raw, k) => {
            const name = resolve(raw.with);
            if (!name || isUser(name)) return;
            const b = get(name);
            b.last = e.to.i;
            if (raw.stage && norm(raw.stage) !== norm(b.stage)) {
                b.stageHistory.push({ stage: raw.stage, why: raw.why, at, from: b.stage });
                b.stage = raw.stage;
            }
            for (const [key, label] of [['callsUser', 'calls user'], ['userCalls', 'user calls'], ['selfRef', 'self']]) {
                if (raw[key] && norm(raw[key]) !== norm(b[key])) { b.addressHistory.push({ who: label, form: raw[key], prev: b[key], at }); b[key] = raw[key]; }
            }
            (raw.facts || []).forEach((f, j) => {
                const id = `${e.id}:${k}:${j}`;
                // 숨긴 중간 항목은 바로 위의 유효한 선행 항목으로 연결합니다.
                // 직접 고친 사실과 충돌하는 자동 갱신은 그 후속 갱신까지 보류합니다.
                const edit = overlay.edits?.[id];
                const ref = links.get(f.replaces) || f.replaces;
                const old = ref && b.items.find(x => x.id === ref && x.i < e.from.i);
                if (edit?.hidden) { if (old) links.set(id, old.id); return; }
                if (old && overlay.edits?.[old.id] && !edit) { links.set(id, old.id); return; }
                if (f.pending && !edit) return;
                if (old) b.items.splice(b.items.indexOf(old), 1);
                const knownBy = (f.knownBy || []).map(resolve).filter(Boolean);
                const unconfirmed = !knownBy.length && !!(f.unconfirmed || old?.knownBy.length || old?.unconfirmed);
                b.items.push({ id, kind: f.kind, text: f.text, knownBy, unconfirmed, at, i: e.to.i });
            });
            if (raw.intimacy) b.scenes.push({ text: raw.intimacy, at, i: e.to.i });
        });
        for (const q of e.quotes || []) {
            const m = /^([^:：]{1,40})[:：]\s*(.+)$/.exec(q);
            if (!m) continue;
            const who = resolve(m[1].trim());
            if (map.has(norm(who))) get(who).lines.push({ text: q, at });
        }
        for (const t of e.ties || []) {
            const from = resolve(t.from), to = resolve(t.to);
            if (!from || !to || norm(from) === norm(to)) continue;
            const key = `${norm(from)}>${norm(to)}`;
            const prev = ties.get(key);
            // 호칭만 바뀐 줄(feeling 없음)은 앞 감정을 이어 받습니다.
            const feeling = t.feeling || prev?.feeling || '', note = t.feeling ? t.note : (prev?.note || '');
            const calls = t.calls || prev?.calls || '';
            ties.set(key, { from, to, feeling, note, calls, at, history: [...(prev?.history || []), ...(prev && t.feeling ? [{ feeling: prev.feeling, at: prev.at }] : [])].slice(-5) });
        }
    }
    // 사용자 손질 덮기
    const ed = overlay.edits || {};
    for (const b of map.values()) {
        b.items = b.items.filter(x => !ed[x.id]?.hidden).map(x => {
            const o = ed[x.id];
            return o ? { ...x, unconfirmed: x.unconfirmed && !Array.isArray(o.knownBy), text: o.text || x.text, knownBy: Array.isArray(o.knownBy) ? o.knownBy.map(resolve).filter(Boolean) : x.knownBy, edited: true } : x;
        });
        b.scenes = sceneKeep > 0 ? b.scenes.slice(-sceneKeep) : [];
        b.lines = b.lines.slice(-3);
    }
    // 못박기: 열쇠를 지금 기준으로 다시 묶고(호칭·번체 차이 합침) 상대에 붙입니다.
    const pinMap = rekey(overlay.pins, k => norm(canon(k)));
    for (const b of map.values()) b.pins = pinMap.get(norm(b.name)) || [];
    // 기록에는 없지만 못박기만 있는 상대
    for (const [k, pins] of pinMap) {
        if (!pins?.length || map.has(k)) continue;
        const b = get(canon(pins[0].name) || k); b.pins = [...(b.pins || []), ...pins];
    }
    const hiddenTies = rekey(overlay.ties, k => k.split('>').map(x => norm(canon(x))).join('>'));
    const tieList = [...ties.values()].filter(t => !hiddenTies.get(`${norm(t.from)}>${norm(t.to)}`)?.hidden);
    return { bonds: [...map.values()].sort((a, b) => b.last - a.last), ties: tieList, canon, userKey };
}

// ---------- 못박기 ----------
export function addPin(overlay, name, text) {
    const t = String(text || '').trim();
    if (!name || !t) return null;
    const k = norm(name);
    const pin = { id: uid(), name, text: t.slice(0, 400), at: Date.now() };
    (overlay.pins[k] ||= []).push(pin);
    return pin;
}
export function removePin(overlay, id) {
    for (const k of Object.keys(overlay.pins)) {
        overlay.pins[k] = overlay.pins[k].filter(p => p.id !== id);
        if (!overlay.pins[k].length) delete overlay.pins[k];
    }
}
export function editItem(overlay, id, patch) {
    const cur = overlay.edits[id] || {};
    overlay.edits[id] = { ...cur, ...patch };
}

// ---------- 장면 상태(일시 상태는 장면이 바뀌면 만료) ----------
/**
 * 가장 최근 장면 상태와, 같은 장면이 이어지는 동안의 일시 상태(옷차림·부상·몸 상태 등).
 * 앞 기록이 장면이 끝났다고(continues=false) 했거나 장소가 바뀌면 그 앞의 일시 상태는 버립니다.
 */
export function sceneState(entries) {
    const pool = entries.filter(e => !e.stale && !e.empty).sort((a, b) => a.from.i - b.from.i);
    const last = pool.at(-1);
    if (!last) return null;
    const st = last.state || {};
    const trans = new Map();
    for (let k = pool.length - 1; k >= 0; k--) {
        const e = pool[k];
        if (k < pool.length - 1) {
            const s = e.state || {};
            if (s.continues === false) break;
            if (s.location && st.location && norm(s.location) !== norm(st.location)) break;
        }
        for (const t of e.state?.transient || []) if (!trans.has(norm(t.who))) trans.set(norm(t.who), t);
    }
    return { at: last.to.i, location: st.location || '', time: st.time || '', present: st.present || [], ongoing: st.ongoing || '', transient: [...trans.values()] };
}

/**
 * ③ 장면 상태 글. '지금' 줄은 그 장면에 함께 있는 인물 것만 넣습니다(Present가 비어 있으면 모두).
 * 갇히거나 떠난 인물의 일시 상태가 들어가 모델이 그 인물을 장면에 다시 불러오지 않게.
 * @param {{resolve?:(n:string)=>string}} [opt] 이름 맞추기(명부 대표 표기)
 */
export function sceneText(sc, { resolve = n => n } = {}) {
    if (!sc) return '';
    const rows = [['Location', sc.location], ['Time', sc.time], ['Present', sc.present.join(', ')], ['In progress', sc.ongoing]].filter(([, v]) => v);
    const here = new Set(sc.present.map(n => norm(resolve(n))).filter(Boolean));
    for (const t of sc.transient) if (!here.size || here.has(norm(resolve(t.who)))) rows.push([`Now (${t.who})`, t.what]);
    if (!rows.length) return '';
    return `<last_recorded_scene as_of="#${sc.at}">\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n"Now" lines are temporary and end with this scene. Newer messages override this.\n</last_recorded_scene>`;
}

// ---------- 주입 ----------
/** 장면에 있는 상대. 기록의 Present가 없으면 대신 쓸 이름(1:1 카드 이름 등). */
export function presentNames(sc, resolve, userName, fallback = []) {
    const isUser = n => userName && norm(n) === norm(resolve(userName));
    const p = (sc?.present || []).map(resolve).filter(n => n && !isUser(n));
    return p.length ? p : fallback.map(resolve).filter(n => n && !isUser(n));
}

/** 명단 누락으로 앎·모름을 단정하지 않습니다. 장면에 확인된 인물이나 유저가 있어야 보입니다. */
export function visibleTo(item, present, userKey = '') {
    if (item.unconfirmed) return { show: false, note: '' };
    if (!item.knownBy?.length) return { show: true, note: '' };
    const kb = new Set(item.knownBy.map(norm));
    if (!present.some(p => kb.has(norm(p))) && !kb.has(userKey)) return { show: false, note: '' };
    return { show: true, note: ` (recorded as known to: ${[...new Set(item.knownBy)].join(', ')})` };
}

const KEY_KINDS = new Set(['first', 'promise', 'secret']);
const LASTING_KINDS = new Set(['gift', 'date', 'like']);
/** 시간 순 목록에서 n개를 처음부터 끝까지 고르게 뽑습니다(하나면 가장 최근 것). */
function spread(list, n) {
    if (n <= 0) return [];
    if (list.length <= n) return list.slice();
    if (n === 1) return [list.at(-1)];
    return Array.from({ length: n }, (_, k) => list[Math.round(k * (list.length - 1) / (n - 1))]);
}
/**
 * 인연 항목 고르기. 원문이 아직 보이는 구간의 항목은 원문과 겹치므로, 숨긴 구간(boundary까지)의 항목을 먼저 넣습니다.
 * - 보이는 구간에서는 처음·약속·비밀만 최대 3개(limit의 1/4), 그리고 자리가 남을 때만 나머지.
 * - 숨긴 구간이 넘치면 절반은 처음·약속·비밀을 시기별로 고르게, 다음은 선물·기념일·취향 2개까지, 남는 자리는 최근 것부터.
 * - 숨긴 원문이 없으면(boundary가 null) 최근 것부터 limit개.
 * 인계받은 항목(i = -1)은 숨긴 구간으로 봅니다. 같은 판·같은 경계면 같은 결과입니다(캐시 유지).
 * @param {{i:number, kind:string}[]} items 오래된 것부터
 */
export function selectItems(items, limit, boundary = null) {
    if (limit <= 0) return [];
    if (items.length <= limit) return items.slice();
    if (boundary === null || boundary === undefined) return items.slice(-limit);
    const old = items.filter(x => x.i <= boundary), recent = items.filter(x => x.i > boundary);
    const picked = new Set();
    const take = (list, n) => { for (const x of list) { if (n <= 0) break; if (!picked.has(x)) { picked.add(x); n--; } } };
    take(recent.filter(x => KEY_KINDS.has(x.kind)).reverse(), Math.min(3, Math.floor(limit / 4)));
    const room = limit - picked.size;
    if (old.length > room) {
        take(spread(old.filter(x => KEY_KINDS.has(x.kind)), Math.ceil(room / 2)), room);
        take(old.filter(x => LASTING_KINDS.has(x.kind)).reverse(), Math.min(2, limit - picked.size));
    }
    take(old.slice().reverse(), limit - picked.size);
    take(recent.slice().reverse(), limit - picked.size);
    return items.filter(x => picked.has(x));
}

/** @param {number|null} [p.boundary] 숨긴 마지막 메시지 번호(없으면 null) */
export function bondsText({ built, present, userName, settings, boundary = null }) {
    const B = settings.bonds;
    // 장면 인물 이름도 인연록과 같은 기준(명부·괄호·호칭)으로 맞춥니다.
    if (built.canon) present = [...new Set(present.map(built.canon).filter(Boolean))];
    const userKey = built.userKey ?? (userName ? norm(userName) : '');
    const want = new Set(present.map(norm));
    const parts = [];
    for (const b of built.bonds) {
        if (!want.has(norm(b.name))) continue;
        const rows = [];
        if (b.stage) rows.push(`Stage: ${b.stage}${b.stageHistory.length > 1 ? ` (before: ${b.stageHistory.at(-1).from || '—'})` : ''}`);
        const addr = [b.callsUser && `${b.name} → ${userName || 'user'}: "${b.callsUser}"`, b.userCalls && `${userName || 'User'} → ${b.name}: "${b.userCalls}"`, b.selfRef && `${b.name} refers to himself/herself as "${b.selfRef}"`].filter(Boolean);
        if (addr.length) rows.push(`Address (who → whom): ${addr.join('; ')}`);
        for (const p of b.pins) rows.push(`Fixed (set by user, never contradict): ${p.text}`);
        const notes = new Map();
        for (const it of b.items) {
            const v = B.filterKnowledge ? visibleTo(it, present, userKey) : { show: true, note: '' };
            if (v.show) notes.set(it, v.note);
        }
        for (const it of selectItems([...notes.keys()], B.itemsPerBond, boundary)) rows.push(`- [${it.kind}] ${it.text}${notes.get(it)}`);
        if (b.lines.length) rows.push(`Lines to remember: ${b.lines.map(l => l.text).join(' / ')}`);
        if (b.scenes.length) rows.push(`Recent intimate scenes (vary; do not repeat the same acts or positions): ${b.scenes.map(s => s.text).join(' | ')}`);
        if (rows.length) parts.push(`## ${b.name}\n${rows.join('\n')}`);
    }
    const ties = present.length > 1 ? built.ties.filter(t => want.has(norm(t.from)) && want.has(norm(t.to))) : [];
    if (ties.length) parts.push(`## Between them\n${ties.map(t => `- ${t.from} → ${t.to}: ${[t.feeling && `${t.feeling}${t.note ? ` (${t.note})` : ''}`, t.calls && `calls ${t.to} "${t.calls}"`].filter(Boolean).join('; ')}`).join('\n')}`);
    if (!parts.length) return '';
    return `<relationships with="${userName || 'user'}">\nDo not skip relationship stages. Act only on witnessed or disclosed facts. Unlisted knowledge is unconfirmed. FIXED overrides recollections.\n\n${parts.join('\n\n')}\n</relationships>`;
}

/**
 * ② 인연록을 예산(settings.bonds.budget) 안에 맞춥니다.
 * 항목 → 장면 이력·대사 → 관계선 → 오래 안 나온 상대 → 관계 단계·호칭 순으로 줄입니다.
 * 못박기는 사용자가 정한 것이라 빼지 않습니다. 못박기만으로 예산을 넘으면 그대로 두고 over로 알립니다.
 * @returns {Promise<{text:string, tokens:number, dropped:string[], over:boolean}>} dropped: 예산 때문에 통째로 빠진 상대
 */
export async function fitBonds({ built, present, userName, settings, boundary = null, count }) {
    const budget = settings.bonds.budget, per = settings.bonds.itemsPerBond;
    const out = { text: '', tokens: 0, dropped: [], over: false };
    const attempt = async (b, items) => {
        out.text = bondsText({ built: b, present, userName, boundary, settings: { ...settings, bonds: { ...settings.bonds, itemsPerBond: items } } });
        out.tokens = out.text ? await count(out.text) : 0;
        return out.tokens <= budget;
    };
    if (await attempt(built, per)) return out;
    for (const div of [2, 4]) if (await attempt(built, Math.max(1, Math.floor(per / div)))) return out;
    let b = { ...built, bonds: built.bonds.map(x => ({ ...x, scenes: x.scenes.slice(-1), lines: [] })) };
    if (await attempt(b, Math.max(1, Math.floor(per / 8)))) return out;
    b = { ...b, bonds: b.bonds.map(x => ({ ...x, scenes: [] })) };
    if (await attempt(b, 0)) return out;
    b = { ...b, ties: [] };
    if (await attempt(b, 0)) return out;
    const canon = built.canon || (x => x);
    const here = new Set(present.map(n => norm(canon(n))));
    // built.bonds는 최근에 나온 상대부터라 뒤에서부터 뺍니다.
    for (const x of b.bonds.filter(x => here.has(norm(x.name)) && !x.pins?.length).reverse()) {
        b = { ...b, bonds: b.bonds.filter(y => y !== x) };
        out.dropped.push(x.name);
        if (await attempt(b, 0)) return out;
    }
    b = { ...b, bonds: b.bonds.map(x => ({ ...x, stage: '', callsUser: '', userCalls: '', selfRef: '' })) };
    out.over = !(await attempt(b, 0));
    return out;
}

// ---------- 장면 밖 인물(최근 대화에 이름이 나온 상대) ----------
const ASCII = /^[\x20-\x7e]+$/;
const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * 장면에 없지만 최근 글에 이름이 나온 인연록 상대. 마지막으로 나온 것부터 max명.
 * 찾는 표기: 인연록 이름 + 명부의 다른 표기(formsFor) + 유저가 그 인물을 부르는 호칭(호칭뿐인 말은 뺌).
 * 한 글자 한자·두 글자 이하 영문 표기는 너무 흔해 쓰지 않습니다.
 * @param {object} built buildBonds 결과
 * @param {string} text 최근 메시지 글(오래된 → 최근)
 * @param {string[]} present 장면 인물(대표 표기)
 */
export function mentionedNames(built, text, present, { formsFor = () => [], max = 2 } = {}) {
    if (!text || max <= 0) return [];
    const hay = foldHan(String(text).normalize('NFKC')).toLowerCase();
    const canon = built.canon || (x => x);
    const here = new Set(present.map(n => norm(canon(n))));
    const shared = new Map();
    for (const b of built.bonds) if (b.userCalls) shared.set(norm(b.userCalls), (shared.get(norm(b.userCalls)) || 0) + 1);
    const out = [];
    for (const b of built.bonds) {
        const k = norm(b.name);
        if (here.has(k) || (built.userKey && k === built.userKey)) continue;
        const forms = new Set([b.name, ...formsFor(b.name), ...(b.userCalls && shared.get(norm(b.userCalls)) === 1 && !isBareTitle(b.userCalls) ? [b.userCalls] : [])]
            .map(f => nameKey(f)).filter(f => (ASCII.test(f) ? f.length >= 3 : [...f].length >= 2) && !isBareTitle(f)));
        let at = -1;
        for (const f of forms) {
            if (ASCII.test(f)) { const m = [...hay.matchAll(new RegExp(`(?<![a-z0-9])${reEsc(f)}(?![a-z0-9])`, 'g'))].at(-1); if (m) at = Math.max(at, m.index); }
            else at = Math.max(at, hay.lastIndexOf(f));
        }
        if (at >= 0) out.push({ name: b.name, at });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, max).map(x => x.name);
}

/**
 * 장면 밖 인물의 인연록 요약 — 관계 단계·호칭·못박기와 최근 항목 몇 개.
 * 매 턴 바뀔 수 있어 ① 덩어리와 따로, 낮은 깊이에 넣습니다(캐시를 깨지 않게).
 * 인지 범위는 '장면에 있는 사람'을 기준으로 거릅니다(그 인물 본인은 장면에 없으므로).
 */
export function offstageText({ built, names, present, userName, settings }) {
    if (!names?.length) return '';
    const B = settings.bonds, M = B.mentioned || {};
    if (built.canon) present = [...new Set(present.map(built.canon).filter(Boolean))];
    const userKey = built.userKey ?? (userName ? norm(userName) : '');
    const want = new Set(names.map(norm)), here = new Set(present.map(norm));
    const parts = [];
    for (const b of built.bonds) {
        if (!want.has(norm(b.name))) continue;
        const rows = [];
        if (b.stage) rows.push(`Stage: ${b.stage}`);
        const addr = [b.callsUser && `${b.name} → ${userName || 'user'}: "${b.callsUser}"`, b.userCalls && `${userName || 'User'} → ${b.name}: "${b.userCalls}"`].filter(Boolean);
        if (addr.length) rows.push(`Address (who → whom): ${addr.join('; ')}`);
        for (const p of b.pins) rows.push(`Fixed (set by user, never contradict): ${p.text}`);
        const items = [];
        for (const it of b.items.slice().reverse()) {
            if (items.length >= (M.items ?? 3)) break;
            const v = B.filterKnowledge ? visibleTo(it, present, userKey) : { show: true, note: '' };
            if (v.show) items.unshift(`- [${it.kind}] ${it.text}${v.note}`);
        }
        rows.push(...items);
        const ties = built.ties.filter(t => (here.has(norm(t.from)) && norm(t.to) === norm(b.name)) || (norm(t.from) === norm(b.name) && here.has(norm(t.to))));
        for (const t of ties) rows.push(`- ${t.from} → ${t.to}: ${[t.feeling, t.calls && `calls ${t.to} "${t.calls}"`].filter(Boolean).join('; ')}`);
        if (rows.length) parts.push(`## ${b.name} (not in the scene)\n${rows.join('\n')}`);
    }
    if (!parts.length) return '';
    return `<offstage_relationships with="${userName || 'user'}">\nCharacters named in recent messages who are NOT in the current scene. Background for how they are talked about — do not bring them into the scene unless the story does.\n\n${parts.join('\n\n')}\n</offstage_relationships>`;
}

/** 이번에 실제로 보여 준 사실만 갱신 대상으로 인정합니다. 오래된 비밀·약속과 최근 항목을 함께 선택합니다. */
export function factsForScribe(built, max = 18, excerpt = '') {
    const pool = built.bonds.flatMap(b => b.items.filter(x => !x.edited)
        .map(x => ({ id: x.id, with: b.name, kind: x.kind, text: x.text, known_by: x.knownBy, i: x.i, ...(x.unconfirmed ? { unconfirmed: true } : {}) })))
        .sort((a, b) => a.i - b.i);
    const important = pool.filter(x => ['secret', 'promise'].includes(x.kind));
    const selected = new Set([...relevantItems(pool, excerpt, Math.floor(max / 3)), ...spread(important, Math.floor(max / 2)), ...pool.reverse()]);
    return [...selected].slice(0, max).sort((a, b) => a.i - b.i);
}

/** 서기에게 보내는 지금 인연록(관계 단계·호칭·못박기 한 줄씩) */
export function ledgerForScribe(built, max = 12) {
    return built.bonds.filter((b, i) => i < max || b.pins?.length).map(b => {
        const bits = [b.stage && `stage: ${b.stage}`, b.callsUser && `calls user "${b.callsUser}"`, b.userCalls && `user calls "${b.userCalls}"`, b.selfRef && `self: "${b.selfRef}"`, ...b.pins.map(p => `FIXED: ${p.text}`)].filter(Boolean);
        return bits.length ? `${b.name} — ${bits.join('; ')}` : '';
    }).filter(Boolean).join('\n');
}
