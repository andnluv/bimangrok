// D. 이름 명부 — 다국어 이름·표기를 채팅마다 하나로 모읍니다.
// 서기가 기록할 때 새 이름·다른 표기를 제안하고, 창에서 승인한 것만 명부에 들어갑니다.
// 승인된 명부는 서기에게 대표 표기로 함께 보내 기록 속 이름을 하나로 맞춥니다(주입에는 쓰지 않음 — 캐시 영향 없음).
// 다락방에는 복사 버튼으로만 넘깁니다(다른 확장 설정은 고치지 않음).

export const LANGS = ['ko', 'zh', 'ja', 'en'];
export const KIND_LABEL = { person: '인물', place: '장소', group: '세력·집단', term: '용어' };
const uid = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
import { nameKey, foldHan, isBareTitle } from './namekey.js';
// 표기 비교는 괄호 메모·번체/간체 차이를 무시합니다(namekey.js).
const norm = nameKey;

export function emptyNames() { return { list: [], pending: [], ignored: [] }; }

/** 명부 항목의 모든 표기 */
export function formsOf(e) {
    return [e.canon, ...LANGS.map(l => e.forms?.[l]), ...(e.variants || [])].filter(Boolean);
}
export function findByForm(names, form) {
    const f = norm(form);
    return names.list.find(e => formsOf(e).some(x => norm(x) === f)) || null;
}

/**
 * 승인 전 임시 합치기: 서기가 "명부의 누구와 같은 사람"(same_as)이라고 제안한 표기면 그 대표 표기.
 * 명부 자체는 바꾸지 않습니다. 제안을 무시하면 합치기도 풀립니다.
 */
export function findPendingSame(names, form) {
    const f = norm(form);
    const p = names.pending.find(x => x.sameAs && (!x.seed || seedCanBulk(x)) && norm(x.name) === f);
    return p ? names.list.find(e => e.id === p.sameAs) || null : null;
}

const CASED = '\\p{Script=Latin}\\p{Script=Cyrillic}\\p{N}';
const isCased = s => /[\p{Script=Latin}\p{Script=Cyrillic}]/u.test(s);
/** 글에 그 말이 나오는지. 로마자 이름은 낱말 단위로 봅니다(Ann이 planned에 걸리지 않게). */
function appears(hay, word) {
    if (!word || !hay.includes(word)) return false;
    return !isCased(word) || new RegExp(`(?<![${CASED}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![${CASED}])`, 'u').test(hay);
}

/**
 * 명부가 max명을 넘을 때 보낼 사람을 고릅니다. 글에 표기가 그대로 나온 사람은 max를 넘어도 모두,
 * 남는 자리는 이름 일부만 나온 사람(Nora Vale의 Nora) → 명부 앞쪽 순서로 채웁니다.
 */
function pickRoster(list, text, max) {
    if (list.length <= max) return list;
    const raw = foldHan(String(text || '').normalize('NFKC')), hay = raw.toLowerCase();
    const full = [], part = [], rest = [];
    for (const e of list) {
        const forms = formsOf(e);
        if (forms.some(f => appears(hay, norm(f)))) { full.push(e); continue; }
        const words = forms.flatMap(f => foldHan(String(f).normalize('NFKC')).split(/[\s·・]+/)).filter(w => !isBareTitle(w) && (isCased(w) ? w.length >= 3 && /^\p{Lu}/u.test(w) : w.length >= 2));
        (words.some(w => appears(raw, w)) ? part : rest).push(e);
    }
    return [...full, ...[...part, ...rest].slice(0, Math.max(0, max - full.length))];
}

export const ROSTER_MAX = 80;
/** 서기에게 보내는 명부(대표 표기 한 줄씩). text는 이번에 기록할 원문 — 명부가 길면 거기 나온 이름부터 보냅니다. */
export function rosterText(names, { max = ROSTER_MAX, text = '' } = {}) {
    return pickRoster(names.list, text, max).map(e => {
        const other = formsOf(e).filter(x => x !== e.canon);
        return `${e.canon}${other.length ? ` (also: ${[...new Set(other)].join(', ')})` : ''}`;
    }).join('\n');
}

export const PROPOSAL_MAX = 200;
/** 서기가 기록하며 낸 제안 수(카드·로어북에서 가져온 것 제외) */
export const proposalCount = names => names.pending.filter(x => !x.seed).length;
// 기존 판에서 키워드가 확정 표기로 들어간 제안까지 일괄 승인하지 않습니다. 명부는 그대로 둡니다.
export const seedCanBulk = p => !!p.seed && p.seedValidated === true && !p.card;

/**
 * 서기 제안을 대기열에 넣습니다. 이미 명부에 있거나 무시한 표기, 대기 중인 같은 표기는 건너뜁니다.
 * @returns {number} 새로 들어간 제안 수
 */
export function addProposals(names, proposals, from, kinds = null) {
    let added = 0;
    for (const p of proposals || []) {
        if (kinds && !kinds.includes(p?.kind || 'person')) continue;
        const name = String(p?.name || '').trim();
        if (!name || name.length > 60) continue;
        if (findByForm(names, name)) continue;
        if (names.ignored.some(x => norm(x) === norm(name))) continue;
        if (names.pending.some(x => norm(x.name) === norm(name))) continue;
        const target = p.same_as ? findByForm(names, p.same_as) : null;
        names.pending.push({ id: uid(), name, lang: p.lang || '', kind: p.kind || 'person', sameAs: target ? target.id : null, sameAsText: target ? '' : String(p.same_as || ''), from: from ?? null, at: Date.now() });
        added++;
    }
    // 서기 제안은 최근 PROPOSAL_MAX개만 둡니다(뺀 수는 dropped에 세어 이름 탭에 보임). 카드·로어북 제안은 세지도 빼지도 않습니다.
    let over = proposalCount(names) - PROPOSAL_MAX;
    if (over > 0) {
        names.dropped = (names.dropped || 0) + over;
        names.pending = names.pending.filter(x => x.seed || over-- <= 0);
    }
    return added;
}

/**
 * 카드·로어북에서 찾은 이름 묶음을 제안으로 넣습니다(묶음 하나 = 한 사람, 표기 여러 개).
 * 표기가 전부 명부에 있으면 건너뛰고, 일부만 있으면 그 항목에 합치는 제안으로 둡니다.
 * @param {{forms:string[], kw:string[], src:string[], ai?:boolean}[]} groups
 * @returns {number} 새 제안 수
 */
export function addSeedGroups(names, groups, langOf = () => '') {
    let added = 0;
    // 예전에 한 사람으로 묶어 둔 제안이 이번에는 여러 사람으로 나뉘었으면, 묶은 제안을 빼고 나뉜 대로 다시 넣습니다.
    const heads = (groups || []).filter(g => !g.ai && g.forms?.length).map(g => norm(g.forms[0]));
    names.pending = names.pending.filter(p => {
        if (!p.seed) return true;
        const own = new Set([p.name, ...(p.forms || []), ...(p.kw || [])].map(norm));
        return new Set(heads.filter(k => own.has(k))).size < 2;
    });
    for (const g of groups || []) {
        const forms = (g.forms || []).filter(Boolean);
        if (!forms.length) continue;
        if (forms.some(f => names.ignored.some(x => norm(x) === norm(f)))) continue;
        const hits = forms.map(f => findByForm(names, f)).filter(Boolean);
        const fresh = forms.filter(f => !findByForm(names, f));
        const kw = (g.kw || []).filter(f => !findByForm(names, f));
        if (!fresh.length && !kw.length) continue;
        const keys = new Set(forms.map(norm));
        const dup = names.pending.find(x => [x.name, ...(x.forms || [])].some(f => keys.has(norm(f))));
        if (dup) {
            // 이미 대기 중인 제안과 겹치면 표기만 보탭니다.
            const have = new Set([dup.name, ...(dup.forms || [])].map(norm));
            dup.forms = [...(dup.forms || []), ...fresh.filter(f => !have.has(norm(f)))];
            dup.kw = [...new Set([...(dup.kw || []), ...kw])].filter(f => !dup.forms.some(x => norm(x) === norm(f)) && norm(f) !== norm(dup.name));
            if (!g.card) delete dup.card;
            dup.src = [...new Set([...(dup.src || []), ...(g.src || [])])];
            continue;
        }
        const hitIds = [...new Set(hits.map(e => e.id))];
        if (!fresh.length && hitIds.length !== 1) continue;
        // Never put an unconfirmed keyword in the mandatory name slot, even when only aliases are new.
        const head = fresh[0] || hits[0].canon;
        names.pending.push({ id: uid(), name: head, lang: langOf(head), kind: 'person', forms: fresh.filter(f => f !== head), kw: kw.filter(f => f !== head),
            sameAs: hitIds.length === 1 ? hitIds[0] : null, sameAsText: '', from: null, src: g.src || [], seed: g.ai ? 'ai' : 'scan', seedValidated: true, ...(g.card ? { card: true } : {}), at: Date.now() });
        added++;
    }
    // 사용자가 직접 가져온 제안이라 많아도 버리지 않습니다(창에서는 나눠 보임).
    return added;
}

/** 표기 하나를 항목에 넣습니다(언어 칸이 비어 있으면 그 칸, 아니면 다른 표기). */
function putForm(target, form, lang) {
    if (!form || formsOf(target).some(x => norm(x) === norm(form))) return;
    if (lang && !target.forms[lang]) target.forms[lang] = form;
    else target.variants.push(form);
}

/**
 * 제안 승인. mergeInto가 있으면 그 항목의 다른 표기로, 없으면 새 항목으로.
 * 카드·로어북 묶음 제안은 표기 전부를 넣고, withKw가 false면 키워드에서 온 표기는 뺍니다.
 */
export function approve(names, pendingId, mergeInto = null, { withKw = false, selectedKw = null, langOf = null } = {}) {
    const k = names.pending.findIndex(x => x.id === pendingId);
    if (k < 0) return null;
    const p = names.pending[k];
    if (p.forms || p.kw) {
        names.pending.splice(k, 1);
        const lg = f => (langOf ? langOf(f) : '');
        const picked = Array.isArray(selectedKw) ? (p.kw || []).filter(k => selectedKw.includes(k)) : (withKw ? p.kw || [] : []);
        const all = [p.name, ...(p.forms || []), ...picked];
        let target = mergeInto ? names.list.find(e => e.id === mergeInto) : null;
        if (!target) { target = { id: uid(), canon: p.name, kind: p.kind || 'person', forms: lg(p.name) ? { [lg(p.name)]: p.name } : {}, variants: [] }; names.list.push(target); }
        for (const f of all) putForm(target, f, lg(f));
        return target;
    }
    names.pending.splice(k, 1);
    const target = mergeInto ? names.list.find(e => e.id === mergeInto) : null;
    if (target) {
        if (p.lang && !target.forms[p.lang]) target.forms[p.lang] = p.name;
        else if (!formsOf(target).some(x => norm(x) === norm(p.name))) target.variants.push(p.name);
        return target;
    }
    const e = { id: uid(), canon: p.name, kind: p.kind, forms: p.lang ? { [p.lang]: p.name } : {}, variants: [] };
    names.list.push(e);
    return e;
}
export function ignore(names, pendingId) {
    const k = names.pending.findIndex(x => x.id === pendingId);
    if (k < 0) return;
    const p = names.pending[k];
    names.ignored.push(p.name, ...(p.forms || []));
    if (names.ignored.length > 500) names.ignored.splice(0, names.ignored.length - 500);
    names.pending.splice(k, 1);
}

/** 창에서 고친 항목을 정리합니다. */
export function cleanEntry(e) {
    const forms = {};
    for (const l of LANGS) { const v = String(e.forms?.[l] || '').trim(); if (v) forms[l] = v.slice(0, 60); }
    const canon = String(e.canon || '').trim().slice(0, 60) || Object.values(forms)[0] || '';
    const variants = [...new Set((Array.isArray(e.variants) ? e.variants : String(e.variants || '').split(/[,，、\n]/)).map(x => String(x).trim()).filter(Boolean))]
        .filter(x => x !== canon && !Object.values(forms).includes(x)).slice(0, 20);
    const out = { id: e.id || uid(), canon, kind: KIND_LABEL[e.kind] ? e.kind : 'person', forms, variants };
    // 한국어 짝(원어 표기 → 한국어 표기)은 두 표기가 아직 남아 있는 것만 둡니다.
    const all = new Set([canon, ...Object.values(forms), ...variants]);
    const pairs = Object.entries(e.koPairs || {}).filter(([src, ko]) => all.has(src) && all.has(ko) && hasHangul(ko) && !hasHangul(src));
    if (pairs.length) out.koPairs = Object.fromEntries(pairs);
    return out;
}

// ---------- 한국어 표기 ----------
export const hasHangul = s => /[\uac00-\ud7a3]/.test(String(s || ''));
/** 항목의 한국어 표기 전부(ko 칸 + 한글로 된 다른 표기) */
export function koFormsOf(e) { return [...new Set([e.forms?.ko, ...(e.variants || []).filter(hasHangul)].filter(Boolean))]; }

/**
 * 이름으로 쓰이지만 글에서 평범한 낱말로도 자주 나오는 한국어 표기. 용어집에 넣으면 그 낱말까지 이름으로 번역될 수 있어
 * 주의로 표시하고 용어집 복사에서 뺍니다(이름으로 자주 쓰이는 것 위주).
 */
export const KO_COMMON = {
    장수: '「장군」이라는 뜻의 낱말', 장비: '「도구·설비」라는 뜻의 낱말', 서서: '「선 채로」', 노숙: '길에서 잠', 정보: '「정보(情報)」', 법정: '「재판정」',
    이전: '「이전(以前·移轉)」', 진군: '「군대가 나아감」', 정: '여러 한자 성씨가 모두 「정」', 공: '존칭 「공」', 부인: '존칭 「부인」', 선생: '존칭 「선생」',
};

/**
 * 한국어 표기 경고: 평범한 낱말과 겹침, 한 글자, 서로 다른 항목이 같은 한국어 표기를 씀.
 * extra로 아직 넣지 않은 제안을 함께 봅니다({id, forms:string[]}).
 * @returns {{id:string, canon:string, form:string, note:string}[]}
 */
export function koWarnings(names, extra = []) {
    const own = new Map(); // 표기 → 항목 id 집합
    const canonOf = new Map(names.list.map(e => [e.id, e.canon]));
    const rows = names.list.map(e => ({ id: e.id, forms: koFormsOf(e) }));
    for (const x of extra) { const k = rows.findIndex(r => r.id === x.id); if (k >= 0) rows[k] = { id: x.id, forms: [...new Set(x.forms.filter(Boolean))] }; else rows.push(x); }
    for (const r of rows) for (const f of r.forms) { const k = f.replace(/\s+/g, ''); if (!own.has(k)) own.set(k, new Set()); own.get(k).add(r.id); }
    const out = [];
    for (const r of rows) for (const f of r.forms) {
        const k = f.replace(/\s+/g, '');
        const others = [...own.get(k)].filter(id => id !== r.id).map(id => canonOf.get(id) || id);
        const notes = [];
        if (others.length) notes.push(`${others.join(', ')}도 「${f}」`);
        if (k in KO_COMMON) notes.push(KO_COMMON[k] || '평범한 낱말과 겹침');
        else if (k.length === 1) notes.push('한 글자라 다른 말과 겹치기 쉬움');
        if (notes.length) out.push({ id: r.id, canon: canonOf.get(r.id) || '', form: f, note: notes.join(' · ') });
    }
    return out;
}

/**
 * 다락방 용어집 형식: "원어 = 한국어" (한국어 표기가 있는 항목만).
 * 한국어 짝(koPairs)이 있으면 그 원어 표기와 한국어 표기를 한 줄로, 짝 없는 한글 다른 표기는 대표 표기와 묶습니다.
 * 경고가 붙은 표기(평범한 낱말·다른 항목과 같은 표기)는 빼고, 뺀 것은 skipped로 돌려줍니다.
 */
export function glossaryLines(names, { skipWarned = true } = {}) {
    const warned = new Set(skipWarned ? koWarnings(names).map(w => `${w.id}|${w.form}`) : []);
    const lines = [], skipped = [];
    const add = (e, src, ko) => { if (!src || !ko || src === ko) return; if (warned.has(`${e.id}|${ko}`)) { skipped.push(`${src} = ${ko}`); return; } lines.push(`${src} = ${ko}`); };
    for (const e of names.list) {
        const ko = e.forms?.ko;
        const pairs = e.koPairs || {};
        if (ko) for (const f of new Set([e.canon, e.forms.zh, e.forms.ja, e.forms.en].filter(x => x && x !== ko))) add(e, f, ko);
        const paired = new Set(Object.values(pairs));
        for (const [src, k] of Object.entries(pairs)) add(e, src, k);
        for (const v of (e.variants || []).filter(hasHangul)) if (v !== ko && !paired.has(v)) add(e, e.canon, v);
    }
    return { lines: [...new Set(lines)], skipped: [...new Set(skipped)] };
}
export function glossaryText(names) { return glossaryLines(names).lines.join('\n'); }

export const KO_FILL_SYSTEM = `You give the standard Korean rendering of names from a Chinese or Japanese story, the way Korean translations of such stories write them (e.g. Korean editions of classical Chinese novels).

Rules:
- Chinese characters: use the Sino-Korean reading (한자음) with the usual initial-sound rule. Examples: 李白 → 이백, 李太白 → 이태백, 太白 → 태백, 柳宗元 → 유종원, 林青 → 임청, 王羲之 → 왕희지.
- Japanese names: Korean transcription of the Japanese pronunciation.
- Titles, roles and unnamed people (青山先生, 王使君): the natural Korean term (청산 선생, 왕 사군).
- Give one Korean form for the main name, and one for each listed other form.
- "warn": one short Korean sentence if any Korean form you give is also an everyday Korean word (张秀 → 장수 also means "general"; 卢宿 → 노숙 also means "sleeping rough"), or if the same Korean reading belongs to a different character that is common in names (成·盛·城 are all 성; 张·章·蒋 are all 장). Else "".

Return only one JSON object, no code fence:
{"items": [{"id": "the given id", "ko": "Korean form of the main name", "pairs": {"other form as given": "its Korean form"}, "warn": ""}]}`;

/** 한국어 표기를 물을 항목 목록 */
export function buildKoFill(entries) {
    const rows = entries.map(e => {
        const other = [...new Set([e.forms?.zh, e.forms?.ja, e.forms?.en, ...(e.variants || [])].filter(x => x && x !== e.canon && !hasHangul(x)))];
        return `${e.id} | ${KIND_LABEL[e.kind] ? e.kind : 'person'} | ${e.canon}${other.length ? ` | other forms: ${other.join(', ')}` : ''}`;
    });
    return `[Names — id | kind | main name | other forms]\n${rows.join('\n')}\n\n[Task]\nGive the Korean forms as JSON.`;
}

/** @returns {{id:string, ko:string, pairs:Object<string,string>, warn:string}[]|null} */
export function parseKoFill(text, entries) {
    let s = String(text || '').replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/^[\s\S]*?<\/(think|thinking|reasoning)>/i, '');
    s = s.replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let o; try { o = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
    const items = Array.isArray(o) ? o : Array.isArray(o?.items) ? o.items : null;
    if (!items) return null;
    const byId = new Map(entries.map(e => [e.id, e]));
    const out = [];
    for (const it of items) {
        const e = byId.get(String(it?.id || '').trim());
        const ko = String(it?.ko || '').trim().slice(0, 30);
        if (!e || !hasHangul(ko)) continue;
        const forms = new Set(formsOf(e));
        const pairs = {};
        for (const [src, k] of Object.entries(it.pairs && typeof it.pairs === 'object' ? it.pairs : {})) {
            const kk = String(k || '').trim().slice(0, 30);
            if (forms.has(src) && !hasHangul(src) && src !== e.canon && hasHangul(kk) && kk !== ko) pairs[src] = kk;
        }
        out.push({ id: e.id, ko, pairs, warn: String(it.warn || '').trim().slice(0, 200) });
    }
    return out;
}

/**
 * 고른 제안을 명부에 넣습니다. ko 칸이 비어 있으면 채우고, 이미 다른 값이 있으면 다른 표기로 둡니다(replace면 바꿈).
 * @returns {number} 바뀐 항목 수
 */
export function applyKoFill(names, items, { replace = false } = {}) {
    let n = 0;
    for (const it of items || []) {
        const e = names.list.find(x => x.id === it.id);
        const ko = String(it.ko || '').trim();
        if (!e || !hasHangul(ko)) continue;
        e.forms ||= {}; e.variants ||= [];
        const before = JSON.stringify([e.forms.ko, e.variants, e.koPairs]);
        if (!e.forms.ko) e.forms.ko = ko;
        else if (e.forms.ko !== ko) {
            if (replace) { if (!e.variants.includes(e.forms.ko)) e.variants.push(e.forms.ko); e.forms.ko = ko; e.variants = e.variants.filter(v => v !== ko); }
            else if (!e.variants.includes(ko)) e.variants.push(ko);
        }
        for (const [src, k] of Object.entries(it.pairs || {})) {
            if (!hasHangul(k) || !formsOf(e).includes(src)) continue;
            if (!formsOf(e).includes(k)) e.variants.push(k);
            (e.koPairs ||= {})[src] = k;
        }
        if (JSON.stringify([e.forms.ko, e.variants, e.koPairs]) !== before) n++;
    }
    return n;
}
/** 다락방 이름 치환용: 흔들린 표기 → 대표 표기 */
export function substitutionText(names) {
    const lines = [];
    for (const e of names.list) for (const v of e.variants || []) if (v !== e.canon) lines.push(`${v} → ${e.canon}`);
    return lines.join('\n');
}
