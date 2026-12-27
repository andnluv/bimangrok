// 약속·복선과 원작과 달라진 점.
// 서기가 장마다 새로 생긴 것과 풀린 것을 기록(entry.plot)에 함께 남기고, 여기서 접어 목록을 만듭니다.
// 사용자가 고친 것(숨김·해결 표시·글 고침·직접 추가)은 diary.plot 덧씌움에 둡니다 — 기록을 다시 써도 남습니다.

import { relevantItems } from './relevance.js';

export const THREAD_KINDS = ['promise', 'foreshadow', 'mystery', 'goal', 'conflict'];
export const THREAD_LABEL = { promise: '약속', foreshadow: '복선', mystery: '수수께끼', goal: '목표', conflict: '갈등' };

export const emptyPlot = () => ({ edits: {}, added: [] });
const str = (v, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/** 서기 응답의 plot 부분 */
export function parsePlot(obj) {
    const p = obj?.plot && typeof obj.plot === 'object' ? obj.plot : {};
    const opened = Array.isArray(p.opened) ? p.opened : [];
    return {
        opened: opened.filter(x => x && str(x.text)).slice(0, 8).map(x => ({ kind: THREAD_KINDS.includes(x.kind) ? x.kind : 'foreshadow', text: str(x.text) })),
        resolved: [...new Set((Array.isArray(p.resolved) ? p.resolved : []).map(x => (typeof x === 'string' ? x.trim() : typeof x?.id === 'string' ? x.id.trim() : '')).filter(Boolean))].slice(0, 30),
        diverged: (Array.isArray(p.diverged) ? p.diverged : []).map(x => str(typeof x === 'string' ? x : x?.text)).filter(Boolean).slice(0, 6),
    };
}

/**
 * 장 목록과 덧씌움을 접습니다.
 * @returns {{threads:object[], divergences:object[], world:object[]}} world: 가져오기·인계로 들어온 세계 사실(직접 추가 포함) threads: {id,kind,text,status:'open'|'resolved',from,resolvedAt,age,user}
 */
export function buildPlot({ entries, overlay = emptyPlot() }) {
    const list = entries.filter(e => !e.empty && !e.stale).sort((a, b) => a.from.i - b.from.i);
    const threads = new Map(), divergences = [], world = [];
    // 덧씌움 약속·복선을 먼저 올려 둡니다 — 서기가 가져오기·인계로 들어온 항목의 id를 풀림으로 돌려줄 수 있게.
    for (const a of overlay.added || []) {
        if (a.type === 'divergence' || a.type === 'world') continue;
        threads.set(a.id, { id: a.id, kind: a.kind || 'foreshadow', text: a.text, status: a.status === 'resolved' ? 'resolved' : 'open', from: a.at ?? 0, order: a.src ? -1 : Infinity, resolvedAt: null, user: true, src: a.src });
    }
    list.forEach((e, k) => {
        const p = e.plot;
        if (!p) return;
        (p.opened || []).forEach((t, j) => threads.set(`${e.id}:t${j}`, { id: `${e.id}:t${j}`, kind: t.kind, text: t.text, status: 'open', from: e.from.i, order: k, resolvedAt: null }));
        for (const rid of p.resolved || []) { const t = threads.get(rid); if (t && t.status === 'open') { t.status = 'resolved'; t.resolvedAt = e.to.i; } }
        (p.diverged || []).forEach((text, j) => divergences.push({ id: `${e.id}:d${j}`, text, from: e.from.i }));
    });
    for (const a of overlay.added || []) {
        if (a.type === 'divergence') divergences.push({ id: a.id, text: a.text, from: a.at ?? 0, user: true, src: a.src });
        else if (a.type === 'world') world.push({ id: a.id, text: a.text, from: a.at ?? 0, user: true, src: a.src });
    }
    const total = list.length;
    const apply = x => {
        const ed = overlay.edits?.[x.id];
        if (!ed) return x;
        if (ed.hidden) return null;
        return { ...x, ...(ed.text ? { text: ed.text } : {}), ...(ed.status ? { status: ed.status } : {}), edited: true };
    };
    const ts = [...threads.values()].map(apply).filter(Boolean).map(t => ({ ...t, age: t.order === Infinity ? 0 : t.order < 0 ? total : total - 1 - t.order }));
    return { threads: ts.sort((a, b) => a.from - b.from), divergences: divergences.map(apply).filter(Boolean).sort((a, b) => a.from - b.from), world: world.map(apply).filter(Boolean) };
}

/** 최근 20개와 이전 항목 최대 10개를 순환합니다. 직접 추가·수정은 보호합니다. */
export function openForScribe(built, excerpt = '') {
    const all = built.threads.filter(t => t.status === 'open' && !t.edited && (!t.user || t.src));
    if (all.length <= 30) return all;
    const old = all.slice(0, -20), start = ((old[0].age || 0) * 5) % old.length;
    const chosen = new Set([...relevantItems(old, excerpt, 5), ...old.slice(start), ...old.slice(0, start)]);
    const keep = new Set([...chosen].slice(0, 10));
    return old.filter(t => keep.has(t)).concat(all.slice(-20));
}

export function plotForScribe(built, open = openForScribe(built)) {
    const rows = open.map(t => `${t.id} [${t.kind}] ${t.text}`);
    const manual = built.threads.filter(t => t.status === 'open' && (t.edited || (t.user && !t.src))).slice(-6);
    const dv = built.divergences.slice(-15).map(d => `- ${d.text}`);
    return [rows.length ? `Open threads:\n${rows.join('\n')}` : 'Open threads: (none)', manual.length ? 'Read-only threads (do not repeat or resolve):\n' + manual.map(t => '- ' + t.text).join('\n') : '', dv.length ? `Known divergences from canon:\n${dv.join('\n')}` : ''].filter(Boolean).join('\n');
}

/**
 * 주입용 블록. slowEvents(프리셋 사건 줄이기)가 켜져 있으면 오래 묻힌 복선·수수께끼는 넣지 않습니다(약속·목표·갈등은 넣음).
 */
export function plotText(built, { slowEvents = false, buriedAfter = 10, maxThreads = 20, divergences = true } = {}) {
    const open = built.threads.filter(t => t.status === 'open')
        .filter(t => !(slowEvents && (t.kind === 'foreshadow' || t.kind === 'mystery') && t.age >= buriedAfter))
        .slice(-maxThreads);
    const parts = [];
    if (built.world?.length) parts.push(`<world_facts>\nEstablished facts about this story's world and situation. Newer messages override them.\n${built.world.map(w => `- ${w.text}`).join('\n')}\n</world_facts>`);
    if (open.length) parts.push(`<open_threads>\nUnresolved promises, setups and goals so far. Keep them consistent; pay them off only when the story naturally reaches them.\n${open.map(t => `- [${t.kind}] ${t.text}`).join('\n')}\n</open_threads>`);
    if (divergences && built.divergences.length) parts.push(`<divergences_from_canon>\nThis story has departed from the source material in these ways. They override canon.\n${built.divergences.map(d => `- ${d.text}`).join('\n')}\n</divergences_from_canon>`);
    return parts.join('\n\n');
}

export function addPlot(overlay, { type, kind, text, at, src, status }) {
    const t = str(text, 400);
    if (!t) return null;
    const item = { id: `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, type: ['divergence', 'world'].includes(type) ? type : 'thread', kind: THREAD_KINDS.includes(kind) ? kind : 'foreshadow', text: t, at: at ?? 0 };
    if (src) item.src = src;          // 'import' | 'carry' — 가져오기·인계를 되돌릴 때 함께 지움
    if (status === 'resolved') item.status = 'resolved';
    (overlay.added ||= []).push(item);
    return item;
}
export function editPlot(overlay, id, patch) {
    overlay.edits ||= {};
    if (String(id).startsWith('u') && patch.hidden) { overlay.added = (overlay.added || []).filter(a => a.id !== id); return; }
    overlay.edits[id] = { ...(overlay.edits[id] || {}), ...patch };
}
