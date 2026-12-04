// C. 상태창 연속성 — 카드 응답의 상태창 블록을 칸으로 읽고(모델 호출 없음), 직전 확정값과 비교합니다.
// - 규칙은 카드마다 하나. 자동 감지가 기본이고, 틀리면 외부 AI(Claude·GPT)에 내보내 고친 규칙을 붙여 넣습니다.
// - 확정값은 채팅 전체를 처음부터 다시 훑어 계산합니다(리롤·편집·삭제에도 결과가 같음).
//   사용자가 인정한 값·창에서 고친 값만 기억 파일(diary.status)에 남깁니다.
// - 정정: 유저 메시지의 <OOC: 칸=값, …>를 자동으로 읽습니다(다락방 번역 전 원문도 봄).

export const RULE_FORMAT = 'bimangrok-status/1';
export const KINDS = ['time', 'missing', 'jump'];
export const POLICY = ['correct', 'note', 'off'];

/** "/pattern/flags" 또는 그냥 패턴 → 전역 RegExp. 잘못되면 null */
export function toRegex(src, extra = 'g') {
    const s = String(src ?? '');
    if (!s) return null;
    const m = s.match(/^\/([\s\S]+)\/([a-z]*)$/);
    const body = m ? m[1] : s, flags = m ? m[2] : '';
    try { return new RegExp(body, [...new Set((flags + extra).split(''))].filter(f => 'dgimsuvy'.includes(f)).join('')); } catch { return null; }
}
const reSrc = re => `/${re.source}/${re.flags.replace(/[gd]/g, '')}`;
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- 칸 읽기 ----------
const stripTags = s => String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li|tr|td|th|span|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ');
export const normKey = k => String(k ?? '').replace(/[*_`]/g, '').replace(/[\p{Extended_Pictographic}️]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
const PAIR = /^\s*[-*•·▶►◆◇◈▪︎]?\s*(?:\[([^\]\n]{1,24})\]\s*[:：=]?\s*|([^:：=\n\[\]]{1,24}?)\s*[:：=]\s*)(\S[^\n]*?)\s*$/u;

/** 블록 글에서 'key: value', '[key] value' 쌍을 읽습니다. 순서 유지, 같은 key는 처음 것. */
export function genericPairs(text) {
    const out = new Map();
    let t = stripTags(text);
    if (/^\s*\[[^\[\]]*\]\s*$/.test(t)) t = t.trim().slice(1, -1); // [칸: 값 | …] 한 줄
    for (const piece of t.split(/\n|\||｜|◆|◇|◈/)) {
        const m = piece.match(PAIR);
        if (!m) continue;
        const key = (m[1] ?? m[2] ?? '').replace(/[*_`]/g, '').trim();
        const val = m[3].replace(/[*_`]+$/g, '').trim();
        if (!key || !val || /^https?$/i.test(key) || key.length > 24) continue;
        if (!out.has(key)) out.set(key, val);
    }
    return out;
}

/**
 * 메시지 원문에서 규칙대로 상태 칸을 읽습니다. 블록이 여러 번 나오면 마지막 것.
 * @returns {null | {values: Object<string,string>, block: string}}
 */
export function parseStatus(mes, rule) {
    if (!rule?.blocks?.length) return null;
    const text = String(mes ?? '');
    const values = {}; let block = '', found = false;
    for (const b of rule.blocks) {
        const re = toRegex(b.find);
        if (!re) continue;
        let m, last = null;
        while ((m = re.exec(text))) { last = m; if (!m[0]) re.lastIndex++; }
        if (!last) continue;
        found = true; block += (block ? '\n' : '') + last[0];
        const pairs = genericPairs(last[0]);
        const fields = b.fields?.length ? b.fields : [...pairs.keys()].map(key => ({ key }));
        for (const f of fields) {
            let v;
            if (f.group) v = typeof f.group === 'number' ? last[f.group] : last.groups?.[f.group];
            else if (f.pattern) { const pr = toRegex(f.pattern, ''); const pm = pr && last[0].match(pr); v = pm ? (pm[1] ?? pm[0]) : undefined; }
            else {
                const want = [f.key, f.label, ...(f.aliases || [])].filter(Boolean).map(normKey);
                for (const [k, val] of pairs) if (want.includes(normKey(k))) { v = val; break; }
            }
            v = v == null ? '' : stripTags(v).replace(/\s+/g, ' ').trim();
            if (v && !(f.key in values)) values[f.key] = v;
        }
    }
    return found ? { values, block } : null;
}

// ---------- 값 비교 ----------
export function firstNumber(v) {
    const m = String(v ?? '').replace(/,(?=\d{3})/g, '').match(/-?\d+(?:\.\d+)?/);
    return m ? Number(m[0]) : null;
}
/** "80/100"의 100 */
const maxOf = v => { const m = String(v ?? '').replace(/,(?=\d{3})/g, '').match(/\d+(?:\.\d+)?\s*\/\s*(\d+(?:\.\d+)?)/); return m ? Number(m[1]) : null; };

const SLOTS = [
    [0, /새벽|dawn|清晨|凌晨|黎明|未明|明け方/i], [1, /아침|morning|早上|早晨|朝/i], [2, /오전|forenoon|上午|午前/i],
    [3, /정오|점심|noon|midday|中午|正午|昼/i], [4, /오후|afternoon|下午|午後/i], [5, /저녁|evening|dusk|傍晚|黄昏|夕方|夕/i],
    [6, /심야|자정|midnight|深夜|半夜|子夜/i], [6, /밤|night|晚上|夜/i],
];
/** 작중 시간을 비교 가능한 값으로. 모르면 null. {day, min, slot} 중 아는 것만 */
export function parseTime(v) {
    const s = String(v ?? '');
    const out = {};
    let m;
    if ((m = s.match(/(\d{3,4})\s*[-./年]\s*(\d{1,2})\s*[-./月]\s*(\d{1,2})/))) out.day = Number(m[1]) * 372 + Number(m[2]) * 31 + Number(m[3]);
    else if ((m = s.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/) || s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/))) out.day = Number(m[1]) * 31 + Number(m[2]);
    else if ((m = s.match(/\bday\s*(\d+)|\bD\s*-?\s*(\d+)\b|(\d+)\s*(?:일차|日目|天目)|第\s*(\d+)\s*[天日]/i))) out.day = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
    if ((m = s.match(/(\d{1,2})\s*[:：時时시]\s*(\d{1,2})?/))) {
        let hh = Number(m[1]); const mm = Number(m[2] || 0);
        if (/오후|pm|p\.m|下午|午後|晚上|저녁|밤/i.test(s) && hh < 12) hh += 12;
        if (hh <= 24 && mm < 60) out.min = hh * 60 + mm;
    }
    for (const [n, re] of SLOTS) if (re.test(s)) { out.slot = n; break; }
    return Object.keys(out).length ? out : null;
}
/** a보다 b가 확실히 이른가(시간 역행) */
export function timeBackwards(a, b) {
    const A = parseTime(a), B = parseTime(b);
    if (!A || !B) return false;
    if (A.day != null && B.day != null && A.day !== B.day) return B.day < A.day;
    const sameDayKnown = A.day != null && B.day != null; // 같은 날로 명시됨
    if (A.min != null && B.min != null) return (sameDayKnown || (A.day == null && B.day == null)) && A.min - B.min > 60;
    // 날짜가 둘 다 같다고 적혀 있을 때만 시간대 비교(밤 → 새벽은 날이 넘어간 것일 수 있으므로 새벽은 제외)
    if (sameDayKnown && A.slot != null && B.slot != null && B.slot !== 0) return A.slot - B.slot >= 2;
    return false;
}

export function numberJump(a, b, ratio) {
    const p = firstNumber(a), n = firstNumber(b);
    if (p === null || n === null || p === n) return false;
    const scale = Math.max(Math.abs(p), maxOf(a) || 0, maxOf(b) || 0, 1);
    return Math.abs(n - p) / scale > ratio;
}

// ---------- OOC 정정 ----------
const OOC = /[<(\[（【]\s*OOC\s*[:：]\s*([\s\S]*?)\s*[>)\]）】]/gi;
// 괄호를 닫지 않았거나 괄호 없이 줄 맨 앞에서 ooc:로 시작하는 줄 — 그 줄 끝까지
const OOC_LINE = /^[ \t]*[<(\[（【]?[ \t]*OOC[ \t]*[:：][ \t]*(.*)$/gim;
/** 유저 글에서 OOC 메모 본문들을 꺼냅니다(괄호형 → 줄 맨 앞 ooc: 줄). */
export function oocBodies(text) {
    const s = String(text ?? ''), out = [];
    let m;
    OOC.lastIndex = 0;
    while ((m = OOC.exec(s))) out.push(m[1]);
    const rest = s.replace(OOC, '');
    OOC_LINE.lastIndex = 0;
    while ((m = OOC_LINE.exec(rest))) out.push(m[1]);
    return out;
}
/** OOC 메모를 뺀 글(서기에게 보낼 때) */
export function stripOOC(text) {
    return String(text ?? '').replace(OOC, '').replace(OOC_LINE, '');
}
/** 유저 글의 OOC에서 칸=값 정정을 읽습니다. 규칙에 있는 칸만. */
export function parseCorrections(text, rule) {
    const fields = allFields(rule);
    if (!fields.length) return {};
    const out = {};
    for (const body of oocBodies(text)) {
        for (const piece of body.split(/[,，、;；\n]/)) {
            const pm = piece.match(/^\s*([^=:：]{1,24}?)\s*(?:=|:|：|→|->)\s*(.+?)\s*$/);
            if (!pm) continue;
            const k = normKey(pm[1]);
            const f = fields.find(x => [x.key, x.label, ...(x.aliases || [])].filter(Boolean).map(normKey).includes(k));
            if (f) out[f.key] = pm[2];
        }
    }
    return out;
}
export function allFields(rule) {
    const seen = new Map();
    for (const b of rule?.blocks || []) for (const f of b.fields || []) if (!seen.has(f.key)) seen.set(f.key, f);
    return [...seen.values()];
}
const fieldOf = (rule, key) => allFields(rule).find(f => f.key === key) || { key, type: guessTypeByKey(key) };
const TIME_KEY = /time|date|day|clock|시간|시각|날짜|일자|일차|날|時間|时间|日期|日付|時刻|时刻|天/i;
const guessTypeByKey = k => (TIME_KEY.test(k) ? 'time' : 'text');

// ---------- 연속성 계산 ----------
/**
 * 채팅을 처음부터 훑어 확정값과 이상 값을 계산합니다(순수 함수).
 * @param {object} p
 * @param {object[]} p.chat
 * @param {(m:object)=>boolean} p.isStory
 * @param {object} p.rule
 * @param {object} p.settings  settings.status
 * @param {{accepts?:object[], manual?:object[]}} [p.log] 사용자가 인정·수정한 값({key,value,i,date})
 * @param {number} [p.until] 이 번호까지만 봄(리롤 중인 마지막 응답 제외용)
 * @param {(m:object)=>string} [p.userText] 유저 메시지 글(번역 전 원문 포함)
 */
export function track({ chat, isStory, rule, settings, log = {}, until = chat.length - 1, userText = m => m.mes }) {
    const confirmed = {}, anomalies = {};
    let lastBlockAt = null, latest = null;
    const at = (list, i, date) => (list || []).filter(x => x.i === i && (!x.date || !date || x.date === date));
    const setVal = (key, v, i, src) => { confirmed[key] = { v, i, src }; delete anomalies[key]; };
    const policy = k => settings.policy?.[k] || 'note';
    for (let i = 0; i <= Math.min(until, chat.length - 1); i++) {
        const m = chat[i];
        if (!isStory(m)) continue;
        if (m.is_user) {
            const corr = { ...parseCorrections(m.mes, rule), ...parseCorrections(userText(m), rule) };
            for (const [k, v] of Object.entries(corr)) setVal(k, v, i, 'ooc');
        } else {
            const st = parseStatus(m.mes, rule);
            if (st) {
                lastBlockAt = i; latest = st.values;
                for (const f of allFields(rule)) {
                    if (f.required && !(f.key in st.values) && confirmed[f.key] && policy('missing') !== 'off') anomalies[f.key] = { kind: 'missing', prev: confirmed[f.key].v, next: '', i };
                }
                for (const [k, v] of Object.entries(st.values)) {
                    const f = fieldOf(rule, k), prev = confirmed[k], pend = anomalies[k];
                    if (!prev) { setVal(k, v, i, 'status'); continue; }
                    if (prev.v === v) { setVal(k, v, i, 'status'); continue; }
                    let kind = null;
                    if ((f.type || guessTypeByKey(k)) === 'time' && timeBackwards(prev.v, v)) kind = 'time';
                    else if (f.type === 'number' && numberJump(prev.v, v, settings.jumpRatio ?? 0.5)) kind = 'jump';
                    if (kind && policy(kind) !== 'off') {
                        // 참고만(note) 종류는 다음 상태창이 같은 새 값을 다시 쓰면 정상으로 봅니다.
                        if (pend && pend.kind === kind && pend.next === v && policy(kind) === 'note') { setVal(k, v, i, 'status'); continue; }
                        anomalies[k] = { kind, prev: prev.v, next: v, i };
                    } else setVal(k, v, i, 'status');
                }
            }
        }
        for (const a of at(log.accepts, i, m.send_date)) if (anomalies[a.key]?.next === a.value || !anomalies[a.key]) setVal(a.key, a.value, i, 'accepted');
        for (const a of at(log.manual, i, m.send_date)) setVal(a.key, a.value, i, 'manual');
    }
    return { confirmed, anomalies, lastBlockAt, latest };
}

/** 주입 블록(③ 아래, 낮은 깊이). 매 턴 바뀔 수 있는 작은 변동 블록입니다. */
export function statusBlock(tr, settings, rule) {
    if (!tr || settings.inject === 'off') return '';
    const keys = Object.keys(tr.confirmed);
    const an = Object.entries(tr.anomalies).filter(([, a]) => (settings.policy?.[a.kind] || 'note') !== 'off');
    if (!keys.length) return '';
    if (settings.inject === 'anomaly' && !an.length) return '';
    const order = allFields(rule).map(f => f.key);
    keys.sort((a, b) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999));
    const lines = keys.map(k => `${k}: ${tr.confirmed[k].v}`);
    const notes = [];
    for (const [k, a] of an) {
        const correct = settings.policy[a.kind] === 'correct';
        if (a.kind === 'time') notes.push(correct
            ? `Correction: "${k}" went backwards in the latest status (${a.next} after ${a.prev}). Continue from ${a.prev} unless the story explicitly moved back in time.`
            : `Note: the latest status shows "${k}" as ${a.next} after ${a.prev}.`);
        else if (a.kind === 'missing') notes.push(correct
            ? `Correction: "${k}" was missing from the latest status. Keep it in the status display; last value: ${a.prev}.`
            : `Note: "${k}" was missing from the latest status; last value: ${a.prev}.`);
        else notes.push(correct
            ? `Correction: "${k}" changed from ${a.prev} to ${a.next} without clear cause. Continue from ${a.prev} unless the story justifies the change.`
            : `Note: the latest status changed "${k}" from ${a.prev} to ${a.next}. Keep the new value only if the story justifies it.`);
    }
    const asOf = Math.max(...keys.map(k => tr.confirmed[k].i));
    return `<status_continuity as_of="#${asOf}">\nLast confirmed status values. Numbers and dates continue from these.\n${lines.join('\n')}${notes.length ? `\n\n${notes.join('\n')}` : ''}\n</status_continuity>`;
}

// ---------- 자동 감지 ----------
const TAG_BLOCK = /<((?:status|state|stat|info|hud|panel|board)[\w-]*)\b[^>]*>[\s\S]*?<\/\1>/gi;
const FENCE = /```[^\n]*\n[\s\S]*?```/g;
const BRACKET = /\[[^\[\]\n]{1,40}[:：][^\[\]\n]*\|[^\[\]\n]*\]/g;
const NUMERIC = v => /^[^\d\n-]{0,8}-?\d[\d,]*(?:\.\d+)?\s*(?:\/\s*\d[\d,]*)?\s*(?:%|점|pt|p|hp|mp|g|원|金|两|円|개|명)?\s*$/i.test(String(v).trim());

/** printedGroups 비슷하게, 치환문에서 그룹 앞에 보이는 글자를 이름표로 */
function groupLabels(replace) {
    const s = String(replace ?? ''), out = new Map();
    const re = /\$(\d{1,2})|\$<([A-Za-z_$][\w$]*)>/g;
    let m;
    while ((m = re.exec(s))) {
        const key = m[1] != null ? Number(m[1]) : m[2];
        if (key === 0) continue;
        const before = s.slice(0, m.index);
        if (before.lastIndexOf('<') > before.lastIndexOf('>')) continue; // 태그 속성 안
        const label = stripTags(before.slice(-160)).split('\n').map(x => x.trim()).filter(Boolean).pop() || '';
        const clean = label.replace(/[:：=\s|·•]+$/u, '').replace(/^.*[|·•]\s*/u, '').trim();
        if (!out.has(key)) out.set(key, clean.length && clean.length <= 24 ? clean : typeof key === 'number' ? `$${key}` : key);
    }
    return out;
}

function fieldsFromSamples(blocks) {
    const counts = new Map(), vals = new Map();
    for (const b of blocks) for (const [k, v] of genericPairs(b)) {
        counts.set(k, (counts.get(k) || 0) + 1);
        (vals.get(k) || vals.set(k, []).get(k)).push(v);
    }
    const fields = [];
    for (const [k, c] of counts) {
        if (c / blocks.length < 0.4) continue;
        const vs = vals.get(k);
        const type = TIME_KEY.test(k) || vs.filter(v => parseTime(v)?.day != null || parseTime(v)?.min != null).length / vs.length >= 0.6 ? 'time'
            : vs.filter(NUMERIC).length / vs.length >= 0.8 ? 'number' : 'text';
        fields.push({ key: k, type, required: c / blocks.length >= 0.8 });
    }
    return fields;
}

/**
 * 최근 응답들을 보고 규칙을 제안합니다.
 * @param {string[]} samples  최근 캐릭터 응답 원문(새 것이 뒤)
 * @param {{re:RegExp, replace:string}[]} scripts 화면용 정규식(마크다운 전용·AI 출력)
 * @returns {{rule:object|null, candidates:object[]}}
 */
export function detectRule(samples, scripts = []) {
    const cands = [];
    const add = (name, find, fields, kind) => {
        const re = toRegex(find);
        if (!re) return;
        const hits = [];
        for (const s of samples) { re.lastIndex = 0; let m, last = null; while ((m = re.exec(s))) { last = m; if (!m[0]) re.lastIndex++; } if (last) hits.push(last); }
        if (!hits.length) return;
        const f = fields ?? fieldsFromSamples(hits.map(h => h[0]));
        if (!f.length) return;
        cands.push({ name, find, fields: f, kind, coverage: hits.length / samples.length, hits: hits.length });
    };
    for (const sc of scripts) {
        const labels = groupLabels(sc.replace);
        if (labels.size) {
            const fields = [...labels].map(([g, label]) => ({ key: label, group: g, type: 'text' }));
            add('화면용 정규식', reSrc(sc.re), fields, 'script');
            // 그룹 값으로 종류 추정
            const c = cands.at(-1);
            if (c?.kind === 'script') {
                const re = toRegex(c.find);
                for (const f of c.fields) {
                    const vs = [];
                    for (const s of samples) { re.lastIndex = 0; const m = re.exec(s); const v = m && (typeof f.group === 'number' ? m[f.group] : m.groups?.[f.group]); if (v) vs.push(stripTags(v).trim()); }
                    if (vs.length) {
                        f.type = TIME_KEY.test(f.key) ? 'time' : vs.filter(NUMERIC).length / vs.length >= 0.8 ? 'number' : 'text';
                        f.required = vs.length / Math.max(1, c.hits) >= 0.8;
                    }
                }
            }
        } else add('화면용 정규식', reSrc(sc.re), null, 'script');
    }
    const tags = new Set();
    for (const s of samples) { TAG_BLOCK.lastIndex = 0; let m; while ((m = TAG_BLOCK.exec(s))) tags.add(m[1].toLowerCase()); }
    for (const t of tags) add(`<${t}> 블록`, `/<${esc(t)}\\b[^>]*>[\\s\\S]*?<\\/${esc(t)}>/i`, null, 'tag');
    if (samples.some(s => { FENCE.lastIndex = 0; return FENCE.test(s); })) add('``` 코드 블록', reSrc(/```[^\n]*\n[\s\S]*?```/), null, 'fence');
    if (samples.some(s => { BRACKET.lastIndex = 0; return BRACKET.test(s); })) add('[칸: 값 | …] 줄', reSrc(BRACKET), null, 'bracket');
    // 많이 나오고 칸이 많은 것
    cands.sort((a, b) => b.coverage - a.coverage || b.fields.length - a.fields.length);
    const best = cands.find(c => c.coverage >= 0.3 && c.fields.length >= 2) || null;
    const rule = best ? { format: RULE_FORMAT, source: 'auto', blocks: [{ name: best.name, find: best.find, fields: best.fields }] } : null;
    return { rule, candidates: cands };
}

// ---------- 규칙 검사·내보내기 ----------
/** 붙여 넣은 글에서 규칙 JSON을 꺼내 검사합니다. @returns {{rule?:object, error?:string}} */
export function importRule(text) {
    let s = String(text ?? '').trim();
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1];
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return { error: 'JSON을 찾지 못했습니다.' };
    let o;
    try { o = JSON.parse(s.slice(a, b + 1)); } catch (e) { return { error: `JSON 해석 실패: ${e.message}` }; }
    return validateRule(o);
}
export function validateRule(o) {
    if (!o || !Array.isArray(o.blocks) || !o.blocks.length) return { error: 'blocks 배열이 비어 있습니다.' };
    const blocks = [];
    for (const [n, b] of o.blocks.entries()) {
        if (!toRegex(b?.find)) return { error: `blocks[${n}].find 정규식이 잘못됐습니다.` };
        const fields = [];
        for (const [j, f] of (Array.isArray(b.fields) ? b.fields : []).entries()) {
            const key = String(f?.key ?? '').trim();
            if (!key) return { error: `blocks[${n}].fields[${j}]에 key가 없습니다.` };
            if (f.pattern && !toRegex(f.pattern, '')) return { error: `${key}의 pattern 정규식이 잘못됐습니다.` };
            const g = f.group == null || f.group === '' ? undefined : /^\d+$/.test(String(f.group)) ? Number(f.group) : String(f.group);
            fields.push({
                key, ...(f.label ? { label: String(f.label) } : {}), ...(g !== undefined ? { group: g } : {}), ...(f.pattern ? { pattern: String(f.pattern) } : {}),
                type: ['number', 'time', 'text'].includes(f.type) ? f.type : 'text', required: f.required === true,
                ...(Array.isArray(f.aliases) && f.aliases.length ? { aliases: f.aliases.map(String).slice(0, 10) } : {}),
            });
        }
        blocks.push({ name: String(b.name || `블록 ${n + 1}`), find: String(b.find), fields });
    }
    return { rule: { format: RULE_FORMAT, source: o.source === 'auto' ? 'auto' : 'imported', blocks } };
}

/** 외부 AI에 넘길 수정 요청 문서(마크다운) */
export function exportForAI({ rule, samples, scripts, cardName }) {
    const ex = samples.slice(-3).map((s, n) => {
        const st = rule ? parseStatus(s, rule) : null;
        const tail = s.length > 2500 ? '…' + s.slice(-2500) : s;
        return `### 예시 ${n + 1}\n원문(끝부분):\n\`\`\`\n${tail}\n\`\`\`\n지금 규칙으로 읽은 값: ${st ? '`' + JSON.stringify(st.values) + '`' : '(상태창을 찾지 못함)'}`;
    }).join('\n\n');
    const sc = scripts.length ? scripts.map(x => `- find: \`${reSrc(x.re)}\`\n  replace(앞 300자): \`${String(x.replace || '').slice(0, 300).replace(/`/g, 'ˋ')}\``).join('\n') : '(없음)';
    return `# 비망록 상태창 규칙 수정 요청${cardName ? ` — ${cardName}` : ''}

SillyTavern 확장 「비망록」이 롤플레이 응답 속 상태창을 칸별로 읽는 규칙입니다. 아래 예시 응답의 상태창을 정확히 읽도록 규칙 JSON을 고쳐 주세요.

## 규칙 형식
\`\`\`json
{
  "format": "${RULE_FORMAT}",
  "blocks": [
    {
      "name": "블록 이름(아무거나)",
      "find": "/상태창 블록 전체에 맞는 정규식/플래그",
      "fields": [
        { "key": "칸 이름", "type": "number | time | text", "required": true,
          "group": 1,
          "pattern": "/블록 글 안에서 값을 찾는 정규식(첫 캡처 그룹이 값)/",
          "aliases": ["OOC 정정에서 쓸 다른 이름"] }
      ]
    }
  ]
}
\`\`\`
- \`find\`는 자바스크립트 정규식입니다. 한 응답에 여러 번 맞으면 마지막 것을 씁니다. 응답 안 다른 부분(본문 대사 등)에 맞지 않게 해 주세요.
- 칸 값을 찾는 방법은 셋 중 하나입니다. \`group\`(find의 캡처 그룹 번호나 이름), \`pattern\`(블록 글 안에서 찾는 정규식), 둘 다 없으면 블록 안의 \`칸: 값\`·\`[칸] 값\` 줄에서 key·aliases와 같은 이름을 찾습니다.
- \`fields\`를 비우면 블록 안의 \`칸: 값\` 줄을 전부 읽습니다.
- \`type\`: number(HP·돈처럼 급변을 감시), time(작중 날짜·시간, 역행을 감시), text(나머지).
- \`required\`: true면 상태창에서 이 칸이 빠졌을 때 알립니다.

## 지금 규칙
\`\`\`json
${rule ? JSON.stringify(rule, null, 2) : '(자동 감지 실패 — 새로 만들어 주세요)'}
\`\`\`

## 이 카드의 화면용 정규식(참고)
${sc}

## 최근 응답 예시
${ex || '(예시 없음)'}

## 고칠 점
(여기에 원하는 점을 적어 주세요. 예: 「시간」 칸이 빠짐, HP를 number로)

## 답 형식
규칙 JSON 하나만 \`\`\`json 코드 블록으로 답해 주세요.
`;
}
