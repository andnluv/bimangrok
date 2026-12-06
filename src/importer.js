// 가져오기 — 다른 기억 요약 확장 내보내기(memoria-export)와 다른 기억 요약 확장의 장기 기억(long_memory)를 비망록 기록으로 바꿉니다.
// 여기서는 계산만 합니다(순수 함수). 지문(hash)·보낸 시각은 index.js가 지금 채팅에서 채웁니다.
//
// 다른 기억 요약 확장 → 비망록
//   turns(턴 요약, mesId=응답 메시지 번호) → 장(기록). 몇 턴씩 묶되 다른 기억 요약 확장 묶음 요약 경계에서 끊음
//   arcSummaries·chunkSummaries → 막   ·   memories.excerpt → 남길 대사
//   bonds.log·pivots → 인연록 단계·호칭 / 관계선   ·   memories(promise·secret·preference) → 인연록 항목
//   locks → 약속·복선(풀림 포함)   ·   worldRules → 세계 사실   ·   characters → 이름 명부(+외형 못박기)
//   entityStates(scene) → 마지막 장 장면 상태

const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const str = (v, n = 400) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const uid = p => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const HANGUL = /[가-힣]/, KANA = /[぀-ヿ]/, HAN = /[㐀-鿿]/;
export const langOf = s => (HANGUL.test(s) ? 'ko' : KANA.test(s) ? 'ja' : HAN.test(s) ? 'zh' : 'en');

/** 파일 종류 */
export function detect(obj) {
    if (!obj || typeof obj !== 'object') return null;
    if (obj.type === 'memoria-export' && obj.store) return 'memoria';
    if (Array.isArray(obj.turns) && Array.isArray(obj.memories)) return 'memoria-store';
    if (obj.memoria && Array.isArray(obj.memoria.turns)) return 'memoria-meta';
    const lm = obj.long_memory || obj.longMemory || obj;
    if (lm && typeof lm === 'object' && ['cast', 'canon', 'hooks', 'timeline', 'ledger'].some(k => k in lm)) return 'elephant';
    return null;
}

const LOCK_KIND = { keep_unresolved: 'mystery', foreshadow: 'foreshadow', loose_end: 'conflict', keep_secret: 'mystery', feeling: 'conflict', promise: 'promise', goal: 'goal' };
const MEM_FACT = { promise: 'promise', secret: 'secret', preference: 'like' };

/**
 * 다른 기억 요약 확장 내보내기를 비망록 계획으로 바꿉니다.
 * @param {object} raw 내보내기 JSON(또는 store)
 * @param {object} o
 * @param {number} o.chatLength 지금 채팅 메시지 수
 * @param {number} [o.lastUser] 지금 채팅 마지막 유저 메시지 번호(그 앞까지만 장으로)
 * @param {string} [o.userName] 지금 페르소나 이름
 * @param {number} [o.turnsPerEntry] 장 하나에 넣을 턴 수
 * @returns {{source, chatId, entries, acts, names, threads, world, pins, persona, warnings, stats}}
 */
export function fromFormatA(raw, { chatLength, lastUser = chatLength, userName = '', turnsPerEntry = 4 } = {}) {
    const st = raw?.store || raw?.memoria || raw;
    const warnings = [];
    const turns = (st.turns || []).filter(t => Number.isInteger(t?.mesId)).sort((a, b) => a.turnIndex - b.turnIndex);
    const chars = (st.characters || []).filter(c => c && !c.disabled && str(c.name, 60));

    // 유저 캐릭터 찾기: 지금 페르소나 이름이 캐릭터 이름·별칭과 맞으면 그 인물
    const formsOfChar = c => [c.name, ...(c.aliases || [])].map(x => str(x, 60)).filter(Boolean);
    const userChar = userName ? chars.find(c => formsOfChar(c).some(f => norm(f) === norm(userName))) : null;
    const userForms = new Set([userName, ...(userChar ? formsOfChar(userChar) : [])].filter(Boolean).map(norm));
    const isUser = n => userForms.has(norm(n));
    if (userName && !userChar) warnings.push(`지금 페르소나 이름(${userName})이 다른 기억 요약 확장 인물 목록에 없습니다. 관계는 인물끼리의 관계선으로 들어갈 수 있습니다.`);

    // ---------- 장 경계 ----------
    const usable = turns.filter(t => t.mesId < lastUser && t.mesId < chatLength);
    if (usable.length < turns.length) warnings.push(`지금 채팅보다 뒤에 있는 다른 기억 요약 확장 턴 ${turns.length - usable.length}개는 장으로 만들지 않았습니다(채팅이 더 짧음).`);
    const breaks = new Set([...(st.chunkSummaries || []), ...(st.arcSummaries || [])].map(s => s.toTurn));
    const groups = [];
    let cur = [];
    for (const t of usable) {
        cur.push(t);
        if (cur.length >= turnsPerEntry || breaks.has(t.turnIndex)) { groups.push(cur); cur = []; }
    }
    if (cur.length) groups.push(cur);

    const memsByTurn = new Map();
    for (const m of st.memories || []) { if (!m || m.disabled) continue; (memsByTurn.get(m.turnIndex) || memsByTurn.set(m.turnIndex, []).get(m.turnIndex)).push(m); }
    const milestones = (st.milestones || []).slice().sort((a, b) => a.turnIndex - b.turnIndex);

    let prevEnd = -1;
    const entries = groups.map(g => {
        const t0 = g[0].turnIndex, t1 = g.at(-1).turnIndex;
        const from = prevEnd + 1, to = g.at(-1).mesId;
        prevEnd = to;
        const ms = milestones.filter(m => m.turnIndex >= t0 && m.turnIndex <= t1);
        const major = ms.find(m => m.grade && m.grade !== 'minor') || ms[0];
        const summary = g.map(t => str(t.summary, 2000)).filter(s => s && !/placeholder/i.test(s)).join(' ');
        const mems = g.flatMap(t => memsByTurn.get(t.turnIndex) || []);
        const quotes = mems.filter(m => str(m.excerpt, 300) && (m.importance ?? 0) >= 0.7)
            .sort((a, b) => (b.importance ?? 0) - (a.importance ?? 0)).slice(0, 3)
            .map(m => (m.by ? `${m.by}: ${str(m.excerpt, 300)}` : str(m.excerpt, 300)));
        return {
            id: uid('e'), turns: [t0, t1], from: { i: from }, to: { i: to },
            title: str(major?.title, 120) || `Imported turns ${t0}–${t1}`,
            summary: summary || '(no summary)', quotes, state: {}, bonds: [], ties: [],
            plot: { opened: [], resolved: [], diverged: [] }, imported: 'memoria',
            _mems: mems,
        };
    }).filter(e => e.to.i >= e.from.i);
    const entryOfTurn = turn => entries.find(e => turn >= e.turns[0] && turn <= e.turns[1]) || (turn > (entries.at(-1)?.turns[1] ?? 0) ? entries.at(-1) : entries[0]);

    // ---------- 인연록 ----------
    const bondOf = (e, other) => {
        let b = e.bonds.find(x => norm(x.with) === norm(other));
        if (!b) { b = { with: other, stage: '', why: '', callsUser: '', userCalls: '', facts: [], intimacy: '' }; e.bonds.push(b); }
        return b;
    };
    for (const bd of st.bonds || []) {
        if (!bd || bd.disabled) continue;
        const logs = (bd.log || []).slice().sort((a, b) => a.turn - b.turn);
        for (const l of logs) {
            const e = entryOfTurn(l.turn);
            if (!e) continue;
            const stage = str(l.stage, 160);
            if (isUser(bd.to) && !isUser(bd.from)) { const b = bondOf(e, bd.from); b.stage = stage || b.stage; b.why = str(l.basis, 200); if (l.calls) b.callsUser = str(String(l.calls).split(/[—–;]/)[0], 60); }
            else if (isUser(bd.from) && !isUser(bd.to)) { const b = bondOf(e, bd.to); if (l.calls) b.userCalls = str(String(l.calls).split(/[—–;]/)[0], 60); if (!b.stage && stage) { b.stage = stage; b.why = str(l.basis, 200); } }
            else if (stage) e.ties.push({ from: bd.from, to: bd.to, feeling: str(stage, 80), note: str(l.basis, 200) });
        }
    }
    for (const p of st.pivots || []) {
        if (!p?.who || !p?.with) continue;
        const e = entryOfTurn(p.turn);
        if (!e) continue;
        if (isUser(p.who) || isUser(p.with)) {
            const other = isUser(p.who) ? p.with : p.who;
            if (isUser(other)) continue;
            const b = bondOf(e, other);
            if (!b.stage) { b.stage = str(p.now, 160); b.why = str(p.why, 200); }
        } else e.ties.push({ from: p.who, to: p.with, feeling: str(p.now, 80), note: str(p.why, 200) });
    }
    for (const e of entries) {
        for (const m of e._mems) {
            const kind = MEM_FACT[m.kind];
            if (!kind || (m.importance ?? 0) < 0.6) continue;
            const others = (m.entities || []).filter(x => !isUser(x));
            const touchesUser = (m.entities || []).some(isUser) || isUser(m.by) || isUser(m.to);
            if (!touchesUser || !others.length) continue;
            const b = bondOf(e, others[0]);
            if (b.facts.length >= 4) continue;
            const knownBy = m.visibility === 'private' || m.knowers?.length ? (m.knowers || []).filter(x => !isUser(x)).map(x => str(x, 60)) : [];
            b.facts.push({ kind, text: str(m.summary, 300), knownBy });
        }
        delete e._mems;
    }

    // ---------- 약속·복선 ----------
    let threads = 0;
    for (const l of st.locks || []) {
        if (!l || l.disabled) continue;
        const e = entryOfTurn(l.createdTurn ?? l.turnIndex);
        if (!e) continue;
        const text = str(l.latest?.text, 300) || str(l.summary, 300);
        if (!text) continue;
        const kind = LOCK_KIND[l.kind] || 'foreshadow';
        const j = e.plot.opened.length;
        e.plot.opened.push({ kind, text: l.kind === 'keep_secret' ? `Secret: ${text}` : text });
        threads++;
        if (l.status === 'resolved') {
            const end = entryOfTurn(l.latest?.turn ?? l.turnIndex ?? l.createdTurn);
            const target = end && entries.indexOf(end) >= entries.indexOf(e) ? end : entries.at(-1);
            if (target) target.plot.resolved.push(`${e.id}:t${j}`);
        }
    }

    // ---------- 마지막 장 장면 상태 ----------
    const last = entries.at(-1);
    if (last) {
        const sc = Object.fromEntries((st.entityStates || []).filter(s => s.entity === 'scene').map(s => [s.slot, str(s.value, 200)]));
        last.state = { location: sc.location || '', time: sc.time || sc.when || '', present: [], ongoing: sc.mood || '' };
    }

    // ---------- 막 ----------
    const acts = [];
    const covered = new Set();
    for (const s of [...(st.arcSummaries || []), ...(st.chunkSummaries || [])].sort((a, b) => a.fromTurn - b.fromTurn)) {
        const es = entries.filter(e => e.turns[0] >= s.fromTurn && e.turns[1] <= s.toTurn && !covered.has(e.id));
        if (es.length < 2) continue;
        es.forEach(e => covered.add(e.id));
        const text = String(s.text || '');
        const whenLine = (/^WHEN:\s*(.+)$/m.exec(text) || [])[1] || '';
        const body = text.replace(/^WHEN:.*$/m, '').trim();
        acts.push({ entryIds: es.map(e => e.id), title: `Imported turns ${s.fromTurn}–${s.toTurn}`, logline: str(whenLine, 300), summary: body || text, quotes: [] });
    }

    // ---------- 이름 명부 ----------
    const names = chars.map(c => {
        const forms = {}, variants = [];
        for (const f of formsOfChar(c)) { const l = langOf(f); if (!forms[l]) forms[l] = f; else if (f !== forms[l]) variants.push(f); }
        return { canon: c.name, kind: 'person', forms, variants };
    });

    // ---------- 세계 사실·외형 ----------
    const world = (st.worldRules || []).filter(w => w && !w.disabled && str(w.value)).map(w => str(w.value, 400));
    const pins = chars.filter(c => c !== userChar && str(c.appearance)).map(c => ({ name: c.name, text: `Appearance: ${str(c.appearance, 380)}` }));
    const persona = userChar ? { forms: formsOfChar(userChar), appearance: str(userChar.appearance, 600) } : null;

    const stats = { turns: turns.length, entries: entries.length, acts: acts.length, names: names.length, threads, world: world.length, pins: pins.length,
        bonds: new Set(entries.flatMap(e => e.bonds.map(b => norm(b.with)))).size };
    if (!entries.length) warnings.push('장으로 만들 턴이 없습니다.');
    return { source: 'memoria', chatId: raw?.chatId || '', entries, acts, names, threads, world, pins, persona, warnings, stats };
}

/**
 * 다른 기억 요약 확장의 long_memory를 계획으로 바꿉니다. 실제 내보내기 파일로 형식을 확인하지 못해 알려진 칸만 너그럽게 읽습니다.
 * timeline 항목에 메시지 번호가 있으면 장으로, 없으면 세계 사실 쪽 요약으로만 넣습니다.
 */
export function fromFormatB(raw, { chatLength, lastUser = chatLength } = {}) {
    const lm = raw?.long_memory || raw?.longMemory || raw;
    const warnings = ['이 형식은 실제 파일로 확인하지 못했습니다. 들어간 내용을 꼭 확인하세요.'];
    const arr = v => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
    const text = x => (typeof x === 'string' ? x : str(x?.text || x?.summary || x?.content || x?.desc || x?.description || x?.value, 2000));
    const idx = (x, ...ks) => { for (const k of ks) { const n = Number(x?.[k]); if (Number.isInteger(n)) return n; } return null; };
    const entries = [], world = [];
    let prevEnd = -1;
    for (const t of arr(lm.timeline)) {
        const to = idx(t, 'to', 'end', 'mesId', 'msg', 'until', 'message');
        const body = text(t);
        if (!body) continue;
        if (to === null || to <= prevEnd || to >= lastUser || to >= chatLength) { world.push(`Earlier: ${body}`); continue; }
        entries.push({ id: uid('e'), from: { i: prevEnd + 1 }, to: { i: to }, title: str(t.title || t.label, 120) || `Imported #${prevEnd + 1}–#${to}`, summary: body, quotes: [], state: {}, bonds: [], ties: [], plot: { opened: [], resolved: [], diverged: [] }, imported: 'elephant' });
        prevEnd = to;
    }
    for (const c of arr(lm.canon)) { const v = text(c) || (typeof c === 'object' && c ? Object.entries(c).map(([k, v]) => `${k}: ${v}`).join('; ') : ''); if (v) world.push(str(v, 400)); }
    const hooks = arr(lm.hooks).map(text).filter(Boolean);
    if (entries.length) entries.at(-1).plot.opened.push(...hooks.slice(0, 30).map(t => ({ kind: 'foreshadow', text: str(t, 300) })));
    const looseThreads = entries.length ? [] : hooks;
    const names = arr(lm.cast).map(c => (typeof c === 'string' ? c : str(c?.name, 60))).filter(Boolean).map(n => ({ canon: n, kind: 'person', forms: { [langOf(n)]: n }, variants: [] }));
    const pins = arr(lm.cast).filter(c => c && typeof c === 'object' && str(c.name, 60) && text(c)).map(c => ({ name: str(c.name, 60), text: str(text(c), 400) }));
    const ledger = arr(lm.ledger).map(text).filter(Boolean);
    world.push(...ledger.map(l => str(l, 400)));
    if (!entries.length) warnings.push('타임라인에 메시지 번호가 없어 장은 만들지 않고 세계 사실·약속으로만 넣습니다.');
    return { source: 'elephant', chatId: '', entries, acts: [], names, threads: entries.length ? hooks.length : 0, looseThreads, world: world.slice(0, 80), pins, persona: null, warnings,
        stats: { turns: 0, entries: entries.length, acts: 0, names: names.length, threads: hooks.length, world: world.length, pins: pins.length, bonds: 0 } };
}

export function plan(raw, opts) {
    const kind = detect(raw);
    if (!kind) return { error: '지원하는 기억 내보내기 파일이 아닙니다.' };
    return kind === 'elephant' ? fromFormatB(raw, opts) : fromFormatA(raw, opts);
}
