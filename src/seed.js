// 이름 미리 잡기 — 카드·로어북·채팅 정보의 앞 몇 줄에서 인물 이름을 찾아 이름 탭에 제안합니다(v0.6.8).
// 1단계(기본): 모델 없이 표시가 붙은 줄만 읽습니다(이름: / Name: / 姓名: / 字: / # 제목 / [Character: X] …).
// 2단계(선택): 1단계에서 이름을 못 찾은 항목의 앞 몇 줄을 서기에게 보내 인물만 고릅니다.
// 키워드는 보조: 이름을 찾은 로어북 항목의 키워드 중 이름처럼 생긴 것을 '키워드에서' 표기로 함께 제안합니다.
import { nameKey, stripNotes, baseName, variantOf, variantIn } from './namekey.js';

const NAME_LABEL = /^(이름|성명|본명|진명|풀네임|full\s*name|real\s*name|true\s*name|character\s*name|name|姓名|名字|名前|氏名|本名|真名|角色名|人物名)$/i;
const ALIAS_LABEL = /^(자|字|표자|호|號|号|별명|별칭|애칭|이명|통칭|alias(?:es)?|nicknames?|aka|also\s+known\s+as|courtesy\s*names?|style\s*names?|art\s*names?|通称|通稱|あだ名|別名|别名|外号|外號|昵称|暱稱|小名|乳名)$/i;
const CHAR_BRACKET = /^\[(?:character|char|캐릭터|인물|등장인물|角色|人物|キャラクター)\s*[:：]\s*([^\]]+)\]$/i;
const SENT = /[.。!?！？…]|\s(?:is|was|the|a|an)\s|입니다|이다|했다|한다|である|です/;

// 쌍점 대신 줄표로 이은 줄: "True Name - Wren - 설명"
const DASH_LINE = /^([^:：=—–―]{1,20}?)(?:\s+[-—–―]+\s+|\s*[—–―]+\s*)(.+)$/;
// 이름 칸에 이름 대신 적는 말
const NO_NAME = /^(?:unknown|unnamed|undisclosed|redacted|none|n\/?a|tbd|\?+|불명|미상|미정|없음|비공개|알\s*수\s*없음|不明|未知|未定|无|無|なし)$/i;
// "Rowan the Bold"처럼 별호가 붙은 이름(the 때문에 문장으로 걸리지 않게 — 양쪽이 모두 대문자로 시작할 때만)
const EPITHET = /^\p{Lu}[\p{L}'’-]*(?:\s\p{Lu}[\p{L}'’-]*){0,2}\sthe\s\p{Lu}[\p{L}'’-]+$/u;
const PARTICLE = /^(?:of|the|de|da|di|du|del|van|von|der|den|la|le|al|el|bin|ibn|mac|no|y)$/;
const FIELD_WORD = /^(?:age|class|type|rank|role|title|gender|race|description|나이|종류|등급|역할|직업|설명|성별|종족|비밀|年齢|年龄|種類|职业|職業|説明|说明)$/i;

/** 스크립트로 언어 짐작 */
export function langOf(s) {
    if (/[가-힣]/.test(s)) return 'ko';
    if (/[぀-ヿ]/.test(s)) return 'ja';
    if (/[一-鿿]/.test(s)) return 'zh';
    if (/[a-z]/i.test(s)) return 'en';
    return '';
}

/** 이름처럼 생겼는지(짧고 문장이 아님) */
export function nameLike(s) {
    const t = String(s || '').trim().replace(/\s*\(([^)]*)\)$/, (m, x) => (variantOf(x) ? '' : m));
    // Dr. Han · J. Smith처럼 줄임말 뒤 점은 문장 끝으로 보지 않습니다.
    if (!t || t.length > 24 || SENT.test(t.replace(/\b(?:Dr|Mr|Mrs|Ms|St|Jr|Sr|Prof|Capt|Lt|Sgt|[A-Z])\.(?=\s|[A-Z]|$)/g, m => m.slice(0, -1)))) return false;
    if (/^\/.*\/[a-z]*$/i.test(t) || /[{}<>=*#@]/.test(t)) return false;
    if (t.split(/\s+/).length > 4) return false;
    return true;
}

/** 사람 이름 칸의 값·서기의 답처럼 이름인 것이 분명한 자리에서는 별호(X the Y)도 받습니다. */
const personLike = s => nameLike(s) || (s.length <= 32 && EPITHET.test(s));

/**
 * 쌍점 없는 줄은 보통 문장일 수 있어 이름 모양이 뚜렷할 때만 받습니다.
 * 대소문자가 있는 글자는 낱말마다 대문자로 시작, 그 밖의 글자는 조사·어미가 붙은 말이 아닐 때.
 */
function surelyName(s) {
    s = baseName(s);
    if (FIELD_WORD.test(s)) return false;
    const words = s.split(/\s+/);
    if (/\p{Ll}|\p{Lu}/u.test(s)) return /^\p{Lu}/u.test(s) && words.every(w => /^\p{Lu}/u.test(w) || PARTICLE.test(w));
    if (/[一-鿿][はがをにのでと]|され|した|ない|する/.test(s)) return false;
    return words.length === 1 || (words.length <= 3 && !words.some(w => /(?:다|요|까|죠|것|말|는|은|을|를|의|에게|에서|으로|기|한|된)$/.test(w)));
}

const clean = s => String(s || '').replace(/\*\*|__|[`"“”「」『』]/g, '').trim();

/** 모두 대문자인 로마자 이름(LIN QING)은 읽기 좋게(Lin Qing) */
const tidyCase = s => (/[a-z]/.test(s) || !/[A-Z]{2}/.test(s) ? s : s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()));

// 괄호 안이 이름이 아니라 모습을 적은 말("Winter Form")
const LOOK = /\s(?:form|mode)$|(?:폼|모드|形態)$/i;

/** "韓瑞 (한서), 字 瑞之 / Han Rui" → ['韓瑞', '한서', '瑞之', 'Han Rui'] */
export function splitNames(value, like = nameLike) {
    const out = [];
    // "Shuye (書夜) — chosen by his teacher…"처럼 줄표 뒤 설명은 뗍니다.
    const head = clean(value).split(/\s[—–-]\s|—|――/)[0];
    for (let piece of head.split(/[,，、/／|;；]/)) {
        piece = piece.trim();
        if (!piece) continue;
        const inner = [...piece.matchAll(/[(（]([^)）]+)[)）]/g)].filter(m => !variantOf(m[1]) && !LOOK.test(m[1].trim())).flatMap(m => splitNames(m[1], like));
        out.push(tidyCase(stripNotes(piece).replace(/^(?:자|字|호|號|号|aka|also\s+(?:called|known\s+as))\s+/i, '').trim()), ...inner);
    }
    return [...new Set(out.map(x => x.trim()).filter(like))];
}

/** 이름 칸의 값에서 이름을 읽습니다. 「Unknown」「불명」처럼 이름이 없다는 말은 뺍니다. */
function namesIn(value) {
    const head = stripNotes(clean(value).split(/\s[—–-]\s|—|――/)[0]);
    return NO_NAME.test(head) ? [] : splitNames(value, personLike).filter(n => !NO_NAME.test(n));
}

/** 이름 줄 하나. notes는 괄호 안에만 나온 이름 — 다른 표기일 수도, 관련된 다른 인물일 수도 있습니다. */
function nameLine(value) {
    const names = namesIn(value), outside = new Set(namesIn(value.replace(/[(（][^)）]*[)）]/g, ' ')));
    return { type: 'name', names, notes: names.slice(1).filter(n => !outside.has(n)) };
}

/** 한 줄에서 표시를 읽습니다. @returns {{type:'name'|'alias'|'heading', names:string[], notes?:string[]}|null} */
export function readLine(line) {
    const t = clean(String(line || '').replace(/^\s*(?:[-*•>]\s*)+/, '')).trim();
    if (!t) return null;
    const br = CHAR_BRACKET.exec(t);
    if (br) return { type: 'name', names: splitNames(br[1]) };
    const dash = DASH_LINE.exec(t);
    if (dash && NAME_LABEL.test(dash[1].trim())) {
        const names = namesIn(dash[2]);
        return { type: 'name', names: names.length && surelyName(names[0]) ? names.filter(surelyName) : [] };
    }
    const lab = /^([^:：=]{1,20}?)\s*[:：=]\s*(.+)$/.exec(t);
    if (lab) {
        const label = lab[1].trim();
        if (NAME_LABEL.test(label)) return nameLine(lab[2]);
        if (ALIAS_LABEL.test(label)) return { type: 'alias', names: splitNames(lab[2]) };
        return null;
    }
    const hd = /^(?:#{1,4}\s+(.+)|【([^】]+)】|〔([^〕]+)〕)$/.exec(t);
    if (hd) return { type: 'heading', names: splitNames(hd[1] || hd[2] || hd[3]) };
    return null;
}

/**
 * 자료 하나의 앞 몇 줄에서 이름 묶음을 찾습니다.
 * 제목줄(# X)은 같은 항목의 키워드·제목에 있거나 카드 이름일 때만 이름으로 봅니다(# 세계관 같은 제목을 거르려고).
 * @param {{text:string, keys?:string[], title?:string, cardName?:string}} src
 * @returns {string[][]} 이름 묶음들(묶음 하나 = 한 사람)
 */
export function scanSource(src, lines = 5) { return scanGroups(src, lines).map(g => g.forms); }

function scanGroups(src, lines) {
    const rows = String(src.text || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, lines);
    const hints = new Set([...(src.keys || []), src.title, src.cardName].filter(Boolean).map(nameKey));
    // 로어북 항목 제목(코멘트)이 이름처럼 생겼으면(# 임청) 그 항목 첫 줄의 제목줄은 인물 제목으로 봅니다.
    // 제목이 다른 표기(임청 ↔ LIN QING (林青))라 키워드로는 맞출 수 없는 경우를 위해 — 첫 줄만, 로어북 항목만.
    const titled = !!src.entry && nameLike(src.title) && !/^\d/.test(src.title || '');
    const groups = [];
    let cur = null, notes = null, currentGroup = null;
    rows.forEach((row, k) => {
        const r = readLine(row);
        if (!r || !r.names.length) return;
        if (r.type === 'heading') {
            // 키워드·제목만으로 인물인지 확정할 수 없습니다. 이름·별칭 표시가 없는 제목은 검토용 후보로 둡니다.
            // 설명용 항목 제목은 그대로 이름으로 넣지 않습니다.
            const matching = r.names.filter(n => hints.has(nameKey(n)));
            if (!matching.length && !(titled && k === 0)) return;
            const head = matching[0] || r.names[0];
            const sameScript = (a, b) => langOf(a) === langOf(b);
            const others = r.names.filter(n => n !== head && !sameScript(n, head));
            cur = uniq([head, ...others]); notes = [];
            currentGroup = { forms: cur, notes, heading: true, card: true,
                titleCandidate: !matching.length && !/[#@:\[\]—–]|\s-\s/.test(src.title || '') ? src.title : '' };
            groups.push(currentGroup);
        } else if (r.type === 'name') {
            // 같은 항목 안에서 이름 줄이 이어지면(예: 제목 뒤 이름:) 같은 사람으로 봅니다 — 겹치는 표기가 있을 때만.
            if (cur && r.names.some(n => cur.some(c => nameKey(c) === nameKey(n)))) {
                cur.push(...r.names); notes.push(...(r.notes || [])); currentGroup.card = false;
            } else {
                cur = [...r.names]; notes = [...(r.notes || [])];
                currentGroup = { forms: cur, notes }; groups.push(currentGroup);
            }
        } else if (r.type === 'alias' && cur) {
            if (currentGroup.heading && currentGroup.titleCandidate) cur.push(currentGroup.titleCandidate);
            currentGroup.card = false; cur.push(...r.names);
        }
    });
    return groups.map(g => ({ forms: uniq(g.forms), notes: g.notes, card: !!g.card })).filter(g => g.forms.length);
}

function uniq(list) {
    const seen = new Set(), out = [];
    for (const x of list) { const k = nameKey(x); if (k && !seen.has(k)) { seen.add(k); out.push(x); } }
    return out;
}

/** 이름을 찾은 항목의 키워드 중 이름처럼 생긴 것(이미 찾은 표기 제외) */
export function keywordForms(keys, found) {
    const have = new Set(found.map(nameKey));
    return uniq((keys || []).map(k => String(k || '').trim()).filter(k => nameLike(k) && !LOOK.test(k) && k.length <= 12 && !have.has(nameKey(k))));
}

const has = (list, n) => list.some(x => nameKey(x) === nameKey(n));
/**
 * 표기가 겹쳐도 서로 다른 인물인지. 로어북에 각자 항목이 있는 두 이름이
 * ① 다른 버전 표시가 다르거나(Rowan ↔ Rowan (Winter version)), ② 같은 언어의 다른 이름인데 괄호 안에서만 이어질 때(Ember Knight (Rowan Hale) ↔ Rowan Hale).
 */
function apart(a, b) {
    return a.heads.some(x => b.heads.some(y => {
        if (nameKey(x) === nameKey(y)) return false;
        if (variantIn(x) !== variantIn(y)) return true;
        const words = new Set(nameKey(x).split(/[\s·・]+/));
        return langOf(x) === langOf(y) && !nameKey(y).split(/[\s·・]+/).some(w => words.has(w)) && (has(a.notes, y) || has(b.notes, x));
    }));
}
/** 다른 인물끼리 겹친 표기는 그 이름의 주인(없으면 버전 표시가 없는 쪽, 그다음 먼저 나온 쪽)에게만 남깁니다. */
function settle(a, b) {
    const keep = variantIn(a.heads[0]) && !variantIn(b.heads[0]) ? b : a, drop = keep === a ? b : a;
    for (const k of ['forms', 'kw']) {
        keep[k] = keep[k].filter(n => has(keep.heads, n) || !has(drop.heads, n));
        drop[k] = drop[k].filter(n => has(drop.heads, n) || !has([...keep.forms, ...keep.kw], n));
    }
}

/**
 * 자료 전체에서 제안할 묶음을 만듭니다. 표기가 겹치는 묶음은 하나로 합칩니다.
 * @param {object[]} sources {label, text, keys?, title?, cardName?}
 * @returns {{groups:{forms:string[], kw:string[], src:string[], card?:boolean}[], missed:object[]}} missed: 이름을 못 찾은 자료(2단계용)
 */
export function scanAll(sources, lines = 5) {
    const groups = [], missed = [];
    for (const s of sources) {
        const found = scanGroups(s, lines);
        if ((!found.length || found.every(g => g.card)) && s.text?.trim()) missed.push(s);
        if (s.cardName && nameLike(s.cardName)) {
            // 카드 이름은 늘 후보. 설명의 이름 줄이 카드 이름을 품고 있으면(Kai ⊂ Kai Lee) 같은 사람으로.
            const ck = nameKey(s.cardName);
            const hit = found.find(g => g.forms.some(n => { const k = nameKey(n); return k === ck || k.includes(ck) || ck.includes(k); }));
            if (hit && !hit.card) hit.forms.unshift(s.cardName); else if (!hit) found.unshift({ forms: [s.cardName], notes: [], card: true }); // card: 카드 이름뿐이라 인물인지 모름(세계관·해설 카드)
        }
        if (!found.length) continue;
        // 키워드는 그 항목에서 한 사람만 찾았을 때만 붙입니다(여러 사람이면 누구 것인지 모름).
        const kw = found.length === 1 ? keywordForms(s.keys, found[0].forms) : [];
        for (const f of found) {
            const candidates = uniq(f.forms);
            // 제목의 괄호 표기는 다른 언어 이름일 수도, 무공/직함일 수도 있습니다.
            // 인물 표시가 없다면 대표 후보 한 개와 미확인 개별 선택으로만 둡니다.
            const forms = f.card ? candidates.slice(0, 1) : candidates;
            const tentative = uniq([...(f.card ? candidates.slice(1) : []), ...(f === found[0] ? kw : [])]);
            groups.push({ forms, heads: [forms[0]], notes: f.notes, card: !!f.card, kw: tentative, src: [s.label] });
        }
    }
    // 겹치는 표기로 합치기
    const merged = [];
    // 명시된 이름 표기가 겹칠 때만 같은 사람입니다. 키워드가 겹친다는 이유만으로 합치지 않습니다.
    for (const g of groups) {
        const keys = new Set(g.forms.map(nameKey));
        const near = merged.filter(m => m.forms.some(x => keys.has(nameKey(x)))
            || apart(m, g) && [...m.forms, ...m.kw].some(x => [...g.forms, ...g.kw].some(k => nameKey(k) === nameKey(x))));
        const into = near.find(m => !apart(m, g));
        for (const m of near) if (m !== into && apart(m, g)) settle(m, g);
        if (into) {
            into.heads.push(...g.heads); into.notes.push(...g.notes); into.card &&= g.card;
            into.forms = uniq([...into.forms, ...g.forms]);
            const fk = new Set(into.forms.map(nameKey));
            into.kw = uniq([...into.kw, ...g.kw]).filter(k => !fk.has(nameKey(k)));
            into.src = [...new Set([...into.src, ...g.src])];
        } else merged.push(g);
    }
    // 여러 인물에 겹치는 검색 키워드나 다른 인물의 이름은 해당 인물의 다른 표기로 제안하지 않습니다.
    const across = new Map();
    for (const m of merged) for (const k of new Set([...m.forms, ...m.kw].map(nameKey)))
        across.set(k, (across.get(k) || 0) + 1);
    for (const m of merged) m.kw = m.kw.filter(k => across.get(nameKey(k)) === 1);
    return { groups: merged.map(({ forms, kw, src, card }) => ({ forms, kw, src, ...(card ? { card } : {}) })), missed };
}

// ---------- 2단계(선택): 서기에게 인물 고르기 ----------
export const SEED_SYSTEM = `You read the opening lines of character cards and lorebook entries for a roleplay and list the PEOPLE they introduce.
Rules:
- Only people (characters). Skip places, factions, items, concepts and the world itself.
- Group every spelling of the same person together: names in different scripts, courtesy names (字), titles-free nicknames. Keep each spelling exactly as written; do not translate or romanize.
- A separate version of a character that shares the name is a different person: list it on its own, with the word the text uses for that version in parentheses after the name, and do not add the plain name to it.
- No titles or honorifics (write 韓瑞, not 韓瑞將軍). Do not invent names that are not in the text.
Return only JSON, no code fence: [{"src": <source number>, "names": ["form", "other form"]}]. Return [] if there are no people.`;

export function buildSeedPrompt(sources, lines = 5) {
    return sources.map((s, k) => `[${k + 1}] ${s.label}${s.keys?.length ? ` (keywords: ${s.keys.slice(0, 12).join(', ')})` : ''}\n${String(s.text || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, lines).join('\n')}`).join('\n\n');
}

export function parseSeed(text, sources) {
    const s = String(text || '').replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/^[\s\S]*?<\/(think|thinking|reasoning)>/i, '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('['), b = s.lastIndexOf(']');
    if (a < 0 || b < a) return null;
    let arr;
    try { arr = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
    if (!Array.isArray(arr)) return null;
    // 다른 버전(Rowan (Winter version))으로 답하면서 본래 이름을 함께 적었으면 본래 이름은 뺍니다(두 인물이 합쳐지지 않게).
    const own = list => list.filter(n => !list.some(o => baseName(o) !== stripNotes(o) && nameKey(baseName(o)) === nameKey(n)));
    return arr.filter(x => x && Array.isArray(x.names)).map(x => ({
        forms: own(uniq(x.names.map(n => stripNotes(String(n || ''))).filter(personLike))).slice(0, 8), kw: [],
        src: [sources[(Number(x.src) || 0) - 1]?.label || '서기'], ai: true,
    })).filter(g => g.forms.length);
}

/** 자료를 대략 maxChars씩 묶습니다(2단계 호출 단위). */
export function chunkSources(sources, lines = 5, maxChars = 6000) {
    const out = [];
    let cur = [], size = 0;
    for (const s of sources) {
        const n = buildSeedPrompt([s], lines).length;
        if (cur.length && size + n > maxChars) { out.push(cur); cur = []; size = 0; }
        cur.push(s); size += n;
    }
    if (cur.length) out.push(cur);
    return out;
}

// ---------- 자료 모으기(SillyTavern) ----------
async function loadBook(ctx, name) {
    if (!name) return null;
    try {
        if (typeof ctx.loadWorldInfo === 'function') return await ctx.loadWorldInfo(name);
        const res = await fetch('/api/worldinfo/get', { method: 'POST', headers: { ...(ctx.getRequestHeaders?.() || {}), 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
        return res.ok ? await res.json() : null;
    } catch { return null; }
}

/**
 * 정규식 키워드에서 글자만 꺼냅니다: /(?<![ァ-ヶ])ローワン(?![ァ-ヶ])/ → ローワン.
 * 앞뒤 조건을 떼고도 특수 기호가 남으면 그대로 둡니다(이름으로 쓰이지 않음).
 */
export function plainKeys(key) {
    const m = /^\/(.+)\/[a-z]*$/i.exec(String(key).trim());
    if (!m) return [key];
    const parts = m[1].replace(/\(\?<?[=!](?:\[[^\]]*\]|[^()[\]])*\)/g, '').replace(/\\b|^\^|\$$/g, '').split('|');
    return parts.every(p => p && !/[\\()[\]{}?*+.^$]/.test(p)) ? parts.filter(p => [...p].length >= 2) : [key];
}

function bookSources(book, label) {
    const entries = Array.isArray(book?.entries) ? book.entries : Object.values(book?.entries || {});
    return entries.filter(e => e && !e.disable && e.enabled !== false && String(e.content || '').trim()).map(e => {
        const keys = [...(Array.isArray(e.key) ? e.key : Array.isArray(e.keys) ? e.keys : [])].map(String).flatMap(plainKeys);
        const title = String(e.comment || e.name || '').trim().replace(/^#+\s*/, '');
        return { label: `${label}: ${title || keys[0] || '(제목 없음)'}`, text: String(e.content), keys, title, entry: true };
    });
}

function cardSources(ch) {
    if (!ch) return [];
    const d = ch.data || {};
    const name = ch.name || d.name || '';
    return [['설명', ch.description ?? d.description], ['성격', ch.personality ?? d.personality], ['시나리오', ch.scenario ?? d.scenario], ['첫 메시지', ch.first_mes ?? d.first_mes]]
        .filter(([, t]) => String(t || '').trim())
        .map(([what, t], k) => ({ label: `카드 ${name}: ${what}`, text: String(t).replace(/\{\{char\}\}/gi, name), keys: [], title: name, cardName: k === 0 ? name : '' }));
}

/**
 * 지금 채팅의 카드(그룹이면 멤버 전원)·카드 연결 로어북(없으면 카드 내장 로어북)·채팅 로어북·작가 노트를 모읍니다.
 * 전역 로어북·페르소나는 읽지 않습니다.
 */
export async function gatherSources(ctx) {
    const chars = [];
    if (ctx.groupId) {
        const g = (ctx.groups || []).find(x => x.id === ctx.groupId);
        for (const av of g?.members || []) { const c = (ctx.characters || []).find(x => x.avatar === av); if (c) chars.push(c); }
    } else if (ctx.characterId !== undefined && ctx.characters?.[ctx.characterId]) chars.push(ctx.characters[ctx.characterId]);
    const out = [], seenBooks = new Set();
    for (const c of chars) {
        out.push(...cardSources(c));
        const linked = c.data?.extensions?.world;
        if (linked && !seenBooks.has(linked)) {
            seenBooks.add(linked);
            const book = await loadBook(ctx, linked);
            if (book) out.push(...bookSources(book, `로어북 ${linked}`));
        } else if (!linked && c.data?.character_book) out.push(...bookSources(c.data.character_book, `카드 ${c.name} 내장 로어북`));
    }
    const chatBook = ctx.chatMetadata?.world_info;
    if (chatBook && !seenBooks.has(chatBook)) {
        seenBooks.add(chatBook);
        const book = await loadBook(ctx, chatBook);
        if (book) out.push(...bookSources(book, `채팅 로어북 ${chatBook}`));
    }
    const note = ctx.chatMetadata?.note_prompt;
    if (String(note || '').trim()) out.push({ label: '작가 노트', text: String(note), keys: [] });
    return { sources: out, chars: chars.length, books: [...seenBooks] };
}
