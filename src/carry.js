// 새 채팅 인계 · 페르소나 공용 명부 · 변경 기록.
//
// 인계: 기록은 메시지 번호에 묶여 있어 새 채팅으로 그대로 옮길 수 없습니다. 그래서 보내는 채팅에서 「인계 묶음」
// (지난 줄거리·인연록·열린 약속·세계 사실·이름 명부)을 만들어 카드별로 설정에 맡겨 두고, 같은 카드의 새 채팅에서 받습니다.
// 받은 줄거리는 ① 덩어리 맨 앞 <previous_chat>으로, 인연록은 접을 때 밑바탕으로 들어갑니다(새 기록이 위에 쌓임).
//
// 페르소나 공용 명부: 같은 이름의 페르소나는 채팅이 달라도 이름 표기·고정 외형을 같이 씁니다(사건은 채팅별).
//
// 변경 기록: 서기·가져오기·인계가 바꾼 내용을 항목별로 남기고, 항목별(또는 묶음 전체)로 되돌립니다.

const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const str = (v, n = 400) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
const uid = p => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// ---------- 인계 ----------
/**
 * @param {object} p
 * @param {string} p.story ① 장면 요약 본문(막·권으로 접힌 것)
 * @param {{bonds:object[], ties:object[]}} p.built 인연록
 * @param {{threads:object[], divergences:object[], world:object[]}} p.plot
 * @param {object[]} p.names 명부 목록
 * @param {object|null} p.scene 마지막 장면 상태
 */
export function makeCarry({ chatId, card, story, built, plot, names, scene, itemsPerBond = 12 }) {
    return {
        v: 1, from: chatId, card, at: Date.now(),
        story: typeof story === 'string' ? story.trim().slice(-60000) : '', // 넘치면 오래된 앞쪽을 자름
        scene: scene ? { location: scene.location || '', time: scene.time || '', present: scene.present || [] } : null,
        bonds: (built?.bonds || []).map(b => ({
            name: b.name, stage: b.stage || '', callsUser: b.callsUser || '', userCalls: b.userCalls || '', selfRef: b.selfRef || '',
            items: (b.items || []).slice(-itemsPerBond).map(x => ({ kind: x.kind, text: x.text, knownBy: x.knownBy || [], ...(x.unconfirmed ? { unconfirmed: true } : {}) })),
            pins: (b.pins || []).map(p => p.text), lines: (b.lines || []).map(l => l.text),
        })).filter(b => b.stage || b.items.length || b.pins.length || b.callsUser || b.userCalls),
        ties: (built?.ties || []).map(t => ({ from: t.from, to: t.to, feeling: t.feeling, note: t.note || '', calls: t.calls || '' })),
        threads: (plot?.threads || []).filter(t => t.status === 'open').map(t => ({ kind: t.kind, text: t.text })),
        divergences: (plot?.divergences || []).map(d => d.text),
        world: (plot?.world || []).map(w => w.text),
        names: (names || []).map(e => ({ canon: e.canon, kind: e.kind, forms: { ...(e.forms || {}) }, variants: [...(e.variants || [])] })),
    };
}

/** 인계 묶음 요약(받기 전에 보여 줌) */
export function carryStats(c) {
    return { bonds: c.bonds.length, ties: c.ties.length, threads: c.threads.length, divergences: c.divergences.length, world: c.world.length, names: c.names.length, storyChars: c.story.length };
}

/** 인계받은 인연록을 buildBonds의 밑바탕으로 씁니다. */
export function carryBase(diary) {
    const c = diary?.carry;
    if (!c?.bonds?.length) return [];
    return c.bonds.map(b => ({ ...b, at: '이전 채팅' }));
}

export function carryText(diary) {
    const c = diary?.carry;
    if (!c?.story) return '';
    const sc = c.scene && (c.scene.location || c.scene.time) ? `\nWhere it left off: ${[c.scene.location, c.scene.time].filter(Boolean).join(', ')}` : '';
    return `<previous_chat>\nThis chat continues a story from an earlier chat. What happened there:\n${c.story}${sc}\n</previous_chat>`;
}

// ---------- 페르소나 공용 명부 ----------
export const personaKey = name => norm(name);
export function personaOf(settings, name) { return name ? settings.personas?.[personaKey(name)] || null : null; }
export function cleanPersona(p, name) {
    const forms = [...new Set((Array.isArray(p?.forms) ? p.forms : String(p?.forms || '').split(/[,，、\n]/)).map(x => String(x).trim()).filter(Boolean))].filter(x => norm(x) !== norm(name)).slice(0, 20);
    return { name, forms, appearance: str(p?.appearance, 1200), at: Date.now() };
}
export function personaText(p, name) {
    if (!p?.appearance && !p?.forms?.length) return '';
    const rows = [];
    if (p.forms?.length) rows.push(`Also called: ${p.forms.join(', ')}`);
    if (p.appearance) rows.push(`Fixed appearance: ${p.appearance}`);
    return `<user_character name="${name}">\n${rows.join('\n')}\n</user_character>`;
}

// ---------- 변경 기록 ----------
export const CHANGE_KIND = { record: '서기 기록', import: '가져오기', carry: '인계', layer: '막·권', names: '이름' };
export const ITEM_LABEL = { entry: '장', stage: '관계 단계', address: '호칭', fact: '인연 항목', tie: '관계선', thread: '약속·복선', resolved: '풀림', divergence: '달라진 점', names: '이름 제안', act: '막', volume: '권', world: '세계 사실', pin: '못박기' };
/** 되돌릴 수 있는 항목 종류 */
export const REVERTIBLE = new Set(['entry', 'fact', 'thread', 'resolved', 'divergence', 'act', 'volume', 'world', 'pin']);

/** 서기 기록 하나가 바꾼 것 */
export function recordChanges(entry, resolveName = x => x) {
    const items = [{ type: 'entry', ref: entry.id, text: `#${entry.from.i}–#${entry.to.i} ${entry.title || ''}` }];
    (entry.bonds || []).forEach((b, k) => {
        const who = resolveName(b.with);
        if (b.stage) items.push({ type: 'stage', ref: who, text: `${who}: ${b.stage}` });
        if (b.callsUser || b.userCalls) items.push({ type: 'address', ref: who, text: `${who}: ${[b.callsUser && `→유저 「${b.callsUser}」`, b.userCalls && `유저→ 「${b.userCalls}」`].filter(Boolean).join(' · ')}` });
        (b.facts || []).forEach((f, j) => items.push({ type: 'fact', ref: `${entry.id}:${k}:${j}`, text: `${who}: ${f.text}` }));
    });
    for (const t of entry.ties || []) items.push({ type: 'tie', ref: `${t.from}>${t.to}`, text: `${t.from} → ${t.to}: ${[t.feeling, t.calls && `「${t.calls}」`].filter(Boolean).join(' · ')}` });
    (entry.plot?.opened || []).forEach((t, j) => items.push({ type: 'thread', ref: `${entry.id}:t${j}`, text: t.text }));
    for (const rid of entry.plot?.resolved || []) items.push({ type: 'resolved', ref: rid, text: rid });
    (entry.plot?.diverged || []).forEach((d, j) => items.push({ type: 'divergence', ref: `${entry.id}:d${j}`, text: d }));
    return items;
}

export function logChange(diary, kind, label, items, extra = {}) {
    diary.changes ||= [];
    const ch = { id: uid('c'), at: Date.now(), kind, label, items: items.map(x => ({ ...x, reverted: false })), ...extra };
    diary.changes.push(ch);
    if (diary.changes.length > 120) diary.changes.splice(0, diary.changes.length - 120);
    return ch;
}
