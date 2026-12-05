// D. 이름 명부 — 다국어 이름·표기를 채팅마다 하나로 모읍니다.
// 서기가 기록할 때 새 이름·다른 표기를 제안하고, 창에서 승인한 것만 명부에 들어갑니다.
// 승인된 명부는 서기에게 대표 표기로 함께 보내 기록 속 이름을 하나로 맞춥니다(주입에는 쓰지 않음 — 캐시 영향 없음).
// 다락방에는 복사 버튼으로만 넘깁니다(다른 확장 설정은 고치지 않음).

export const LANGS = ['ko', 'zh', 'ja', 'en'];
export const KIND_LABEL = { person: '인물', place: '장소', group: '세력·집단', term: '용어' };
const uid = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
import { nameKey } from './namekey.js';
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
    const p = names.pending.find(x => x.sameAs && norm(x.name) === f);
    return p ? names.list.find(e => e.id === p.sameAs) || null : null;
}

/** 서기에게 보내는 명부(대표 표기 한 줄씩) */
export function rosterText(names, max = 80) {
    return names.list.slice(0, max).map(e => {
        const other = formsOf(e).filter(x => x !== e.canon);
        return `${e.canon}${other.length ? ` (also: ${[...new Set(other)].join(', ')})` : ''}`;
    }).join('\n');
}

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
    if (names.pending.length > 200) names.pending.splice(0, names.pending.length - 200);
    return added;
}

/** 제안 승인. mergeInto가 있으면 그 항목의 다른 표기로, 없으면 새 항목으로. */
export function approve(names, pendingId, mergeInto = null) {
    const k = names.pending.findIndex(x => x.id === pendingId);
    if (k < 0) return null;
    const p = names.pending[k];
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
    names.ignored.push(names.pending[k].name);
    names.pending.splice(k, 1);
}

/** 창에서 고친 항목을 정리합니다. */
export function cleanEntry(e) {
    const forms = {};
    for (const l of LANGS) { const v = String(e.forms?.[l] || '').trim(); if (v) forms[l] = v.slice(0, 60); }
    const canon = String(e.canon || '').trim().slice(0, 60) || Object.values(forms)[0] || '';
    const variants = [...new Set((Array.isArray(e.variants) ? e.variants : String(e.variants || '').split(/[,，、\n]/)).map(x => String(x).trim()).filter(Boolean))]
        .filter(x => x !== canon && !Object.values(forms).includes(x)).slice(0, 20);
    return { id: e.id || uid(), canon, kind: KIND_LABEL[e.kind] ? e.kind : 'person', forms, variants };
}

/** 다락방 용어집 형식: "원어 = 한국어" (한국어 표기가 있는 항목만) */
export function glossaryText(names) {
    const lines = [];
    for (const e of names.list) {
        const ko = e.forms?.ko;
        if (!ko) continue;
        for (const f of new Set([e.canon, e.forms.zh, e.forms.ja, e.forms.en].filter(x => x && x !== ko))) lines.push(`${f} = ${ko}`);
    }
    return [...new Set(lines)].join('\n');
}
/** 다락방 이름 치환용: 흔들린 표기 → 대표 표기 */
export function substitutionText(names) {
    const lines = [];
    for (const e of names.list) for (const v of e.variants || []) if (v !== e.canon) lines.push(`${v} → ${e.canon}`);
    return lines.join('\n');
}
