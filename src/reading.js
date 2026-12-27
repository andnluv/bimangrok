// A. 다시 열기 — 지난 이야기 카드, 회차 목록, 한국어 보기, 전략 브리핑, 상대 시점 일기.
// 여기 있는 것은 모두 읽기용입니다. 주입에는 쓰지 않으므로 프롬프트 캐시와 상관없습니다.
import { hash } from './clean.js';
import { stripThinking } from './scribe.js';
import { FACT_LABEL } from './bonds.js';
import { THREAD_LABEL } from './plot.js';

const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

// ---------- 회차 ----------
/** 한 줄 줄거리: 서기가 준 logline, 없으면(v0.3 이전 기록) 요약의 첫 문장 */
export function logline(e) {
    if (e.logline) return e.logline;
    const s = String(e.summary || '').trim();
    const m = /^.{20,}?[.!?。！？](?=\s|$)/s.exec(s);
    return (m ? m[0] : s).slice(0, 220);
}

/** 회차 목록 — 기록 하나가 한 회. 막으로 묶는 것은 v0.5에서 */
export function episodes(entries) {
    return entries.filter(e => !e.empty).sort((a, b) => a.from.i - b.from.i)
        .map((e, k) => ({ no: k + 1, id: e.id, from: e.from.i, to: e.to.i, title: e.title || '', logline: logline(e), stale: !!e.stale }));
}

/** 지난 이야기 카드에 쓸 최근 기록 n개 */
export function recapEntries(entries, n = 3) {
    return entries.filter(e => !e.empty && !e.stale).sort((a, b) => a.from.i - b.from.i).slice(-Math.max(1, n));
}

// ---------- 한국어 보기(번역 캐시) ----------
// diary.ko = { [영어 지문]: 한국어 } — 영어 글이 바뀌면 지문이 바뀌어 그 항목만 다시 번역합니다.
export const koKey = t => `${hash(String(t))}:${String(t).length}`;
export function koOf(diary, t) { return t ? diary?.ko?.[koKey(t)] ?? null : null; }
/** 예전 번역 규칙으로 중국어·일본어가 그대로 남은 번역은 다시 번역합니다. */
export function untranslated(ko) {
    const s = String(ko || ''); const han = (s.match(/[\u3040-\u30ff\u4e00-\u9fff]/g) || []).length;
    return han >= 6 && han / Math.max(1, s.replace(/\s/g, '').length) > 0.2;
}
export function missingKo(diary, texts) {
    const seen = new Set(), out = [];
    for (const t of texts) {
        if (!t || !String(t).trim() || seen.has(t)) continue;
        seen.add(t);
        const k = koOf(diary, t);
        if (k === null || untranslated(k)) out.push(String(t));
    }
    return out;
}
export function putKo(diary, en, ko) {
    diary.ko ||= {};
    diary.ko[koKey(en)] = ko;
    const keys = Object.keys(diary.ko);
    if (keys.length > 6000) for (const k of keys.slice(0, keys.length - 5000)) delete diary.ko[k];
}

/** 한 번에 보낼 묶음(글자 수·개수 제한) */
export function chunks(texts, maxChars = 3000, maxN = 20) {
    const out = [];
    let cur = [], size = 0;
    for (const t of texts) {
        if (cur.length && (size + t.length > maxChars || cur.length >= maxN)) { out.push(cur); cur = []; size = 0; }
        cur.push(t); size += t.length;
    }
    if (cur.length) out.push(cur);
    return out;
}

export const TRANSLATE_SYSTEM = {
    ko: `You translate story records of a roleplay into natural Korean for the user to read. Records may mix English with Chinese or Japanese.
Rules:
- Translate every item faithfully, including violence and sexual content, plainly and without softening, omitting or adding anything.
- Translate all English, Chinese and Japanese sentences and quoted lines into Korean. Nothing may stay in Chinese or Japanese except as noted below.
- Write personal and place names in Korean: use the established Korean form when one exists, otherwise the Korean reading of the Chinese characters (e.g. 韓瑞 → 한서) or a Korean transcription for Japanese and English names.
- Use plain written Korean (해라체 past tense for records, 짧은 명사형 for short labels).
Input is a JSON object of numbered items. Return only a JSON object with the same keys, each mapped to its translation. Translate each item separately: never merge, split, skip or reorder items. Write each value on one line and escape any double quote inside a value as \\". No code fence.`,
    en: `You translate Korean text written by the user back into English for a roleplay story record.
Rules:
- Translate faithfully, including violence and sexual content, without softening, omitting or adding anything.
- Keep names, nicknames, honorifics, terms of address and quoted lines in their original script (Korean, Chinese, Japanese) exactly as written.
- Match the style of a factual English record (past tense, concise).
Input is a JSON object of numbered items. Return only a JSON object with the same keys, each mapped to its translation. Write each value on one line and escape any double quote inside a value as \\". No code fence.`,
};
/** 번호 붙인 객체로 보냅니다 — 모델이 항목을 합치거나 빠뜨려도 받은 번호만 살릴 수 있게. */
export const buildTranslate = texts => `Translate each item.\n${JSON.stringify(Object.fromEntries(texts.map((t, k) => [String(k + 1), t])), null, 1)}`;

/** 줄마다 "키": "값" 또는 "값" 하나씩인 응답을, 값 속 날것 따옴표가 있어도 읽습니다(마지막 따옴표까지가 값). */
function lineParse(s) {
    const obj = {}, arr = [];
    for (const line of s.split(/\r?\n/)) {
        const m = /^\s*"(\d+)"\s*:\s*"(.*)"\s*,?\s*$/.exec(line);
        if (m) { obj[m[1]] = m[2]; continue; }
        const a = /^\s*"(.*)"\s*,?\s*$/.exec(line);
        if (a) arr.push(a[1]);
    }
    const unq = v => { try { return JSON.parse(`"${v.replace(/(?<!\\)"/g, '\\"')}"`); } catch { return v.replace(/\\"/g, '"'); } };
    if (Object.keys(obj).length) return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, unq(v)]));
    return arr.length ? arr.map(unq) : null;
}

/**
 * 번역 응답 → 길이 n 배열. 받지 못한 번호는 null(다음에 다시 번역).
 * 번호 객체를 기본으로, 예전 형식(배열)은 개수가 맞을 때만 받습니다. 하나도 못 읽으면 null.
 */
export function parseTranslate(text, n) {
    const s = stripThinking(text).replace(/^\s*```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    let val = null;
    const oa = s.indexOf('{'), ob = s.lastIndexOf('}'), aa = s.indexOf('['), ab = s.lastIndexOf(']');
    const tryJSON = (a, b) => { if (a < 0 || b <= a) return null; try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } };
    if (oa >= 0 && (aa < 0 || oa < aa)) val = tryJSON(oa, ob);
    if (val === null) val = tryJSON(aa, ab);
    if (val === null && oa >= 0 && (aa < 0 || oa < aa)) val = tryJSON(oa, ob);
    if (val === null) val = lineParse(s);
    if (val === null) return null;
    if (Array.isArray(val)) {
        if (val.length !== n || !val.every(x => typeof x === 'string')) return null;
        return val.map(x => x.trim());
    }
    if (typeof val !== 'object') return null;
    if (val.translations && typeof val.translations === 'object') val = val.translations;
    const out = Array.from({ length: n }, (_, k) => { const v = val[String(k + 1)]; return typeof v === 'string' && v.trim() ? v.trim() : null; });
    return out.some(x => x !== null) ? out : null;
}

// ---------- 화면에 보일 영어 글 모으기(번역할 것) ----------
export function entryTexts(e) { return e.empty ? [] : [e.title, logline(e), e.summary].filter(Boolean); }
export function sceneTexts(sc) { return sc ? [sc.location, sc.time, sc.ongoing, ...sc.transient.map(t => t.what)].filter(Boolean) : []; }
export function bondTexts(b) {
    return [b.stage, ...b.stageHistory.map(x => x.why), ...b.items.map(x => x.text), ...b.scenes.map(x => x.text)].filter(Boolean);
}
export const tieTexts = t => [t.feeling, t.note].filter(Boolean);

// ---------- 전략 브리핑 ----------
/**
 * 상황판·인연록·최근 기록을 마크다운 하나로. tr(영어) → 보일 글(한국어 캐시 또는 그대로)
 * @param {object} p
 */
export function briefing({ plot = null, outline = [], title, date, scene, status, built, entries, names = [], userName = '', recent = 8, tr = x => x, lang = 'ko' }) {
    const L = lang === 'ko'
        ? { scene: '지금 장면', loc: '장소', time: '작중 시간', present: '함께 있음', ongoing: '진행 중', now: '지금', status: '상태창 확정값', bonds: '인연록', stage: '관계 단계', calls: '호칭', fixed: '못박기(유저 지정, 바꾸지 말 것)', known: '아는 사람', ties: '인물끼리', recent: '최근 이야기', names: '이름 명부', lines: '기억할 대사', none: '없음', also: '다른 표기', outline: '지난 줄거리(권·막)', threads: '열린 약속·복선', resolved: '풀린 것', diverge: '원작과 달라진 점' }
        : { scene: 'Current scene', loc: 'Location', time: 'Time', present: 'Present', ongoing: 'In progress', now: 'Now', status: 'Status panel (confirmed)', bonds: 'Relationships', stage: 'Stage', calls: 'Address', fixed: 'Fixed (set by user, never contradict)', known: 'known only to', ties: 'Between characters', recent: 'Recent story', names: 'Name roster', lines: 'Lines to remember', none: 'none', also: 'also', outline: 'Story so far (volumes and acts)', threads: 'Open threads', resolved: 'Resolved', diverge: 'Divergences from canon' };
    const out = [`# ${title}`, `${date}`, ''];
    out.push(`## ${L.scene}`);
    if (scene) {
        for (const [k, v] of [[L.loc, scene.location], [L.time, scene.time], [L.present, scene.present.join(', ')], [L.ongoing, scene.ongoing]]) if (v) out.push(`- ${k}: ${k === L.present ? v : tr(v)}`);
        for (const t of scene.transient) out.push(`- ${L.now} (${t.who}): ${tr(t.what)}`);
        out.push(`- (#${scene.at})`);
    } else out.push(`- ${L.none}`);
    if (status && Object.keys(status).length) {
        out.push('', `## ${L.status}`);
        for (const [k, c] of Object.entries(status)) out.push(`- ${k}: ${c.v}`);
    }
    out.push('', `## ${L.bonds}${userName ? ` (${userName})` : ''}`);
    if (!built?.bonds?.length) out.push(`- ${L.none}`);
    for (const b of built?.bonds || []) {
        out.push('', `### ${b.name}`);
        if (b.stage) out.push(`- ${L.stage}: ${tr(b.stage)}${b.stageHistory.length > 1 ? ` (← ${b.stageHistory.slice(0, -1).map(x => tr(x.stage)).join(' ← ')})` : ''}`);
        const addr = [b.callsUser && `${b.name} → ${userName || 'user'}: "${b.callsUser}"`, b.userCalls && `${userName || 'user'} → ${b.name}: "${b.userCalls}"`].filter(Boolean);
        if (addr.length) out.push(`- ${L.calls}: ${addr.join(' · ')}`);
        for (const p of b.pins) out.push(`- ${L.fixed}: ${p.text}`);
        for (const it of b.items) out.push(`- [${lang === 'ko' ? FACT_LABEL[it.kind] || it.kind : it.kind}] ${tr(it.text)}${it.knownBy?.length ? ` (${L.known}: ${it.knownBy.join(', ')})` : ''} · ${it.at}`);
        if (b.lines.length) out.push(`- ${L.lines}: ${b.lines.map(l => l.text).join(' / ')}`);
    }
    if (built?.ties?.length) {
        out.push('', `### ${L.ties}`);
        for (const t of built.ties) out.push(`- ${t.from} → ${t.to}: ${tr(t.feeling)}${t.note ? ` (${tr(t.note)})` : ''}`);
    }
    if (outline.length) {
        out.push('', `## ${L.outline}`);
        for (const o of outline) out.push(`- ${o.label} #${o.item.from.i}–#${o.item.to.i} · ${tr(o.item.title)} — ${tr(logline(o.item))}`);
    }
    if (plot) {
        const open = plot.threads.filter(t => t.status === 'open'), done = plot.threads.filter(t => t.status === 'resolved');
        const k = t => (lang === 'ko' ? THREAD_LABEL[t.kind] || t.kind : t.kind);
        out.push('', `## ${L.threads}`);
        if (!open.length) out.push(`- ${L.none}`);
        for (const t of open) out.push(`- [${k(t)}] ${tr(t.text)} · #${t.from}`);
        if (done.length) { out.push('', `### ${L.resolved}`); for (const t of done.slice(-10)) out.push(`- [${k(t)}] ${tr(t.text)} · #${t.from}→#${t.resolvedAt ?? '?'}`); }
        if (plot.divergences.length) { out.push('', `## ${L.diverge}`); for (const x of plot.divergences) out.push(`- ${tr(x.text)}`); }
    }
    const rec = entries.filter(e => !e.empty && !e.stale).sort((a, b) => a.from.i - b.from.i).slice(-recent);
    out.push('', `## ${L.recent}`);
    if (!rec.length) out.push(`- ${L.none}`);
    for (const e of rec) out.push('', `### #${e.from.i}–#${e.to.i} · ${tr(e.title)}`, tr(e.summary), ...(e.quotes?.length ? [`> ${e.quotes.join(' / ')}`] : []));
    if (names.length) {
        out.push('', `## ${L.names}`);
        for (const n of names) {
            const forms = [...Object.values(n.forms || {}), ...(n.variants || [])].filter(f => f && f !== n.canon);
            out.push(`- ${n.canon}${forms.length ? ` (${L.also}: ${[...new Set(forms)].join(', ')})` : ''}`);
        }
    }
    return out.join('\n') + '\n';
}

// ---------- 상대 시점 일기 ----------
// 읽기 전용, 주입하지 않음. 그 상대가 아는 것만(인지 범위) 넘겨 씁니다.
export const JOURNAL_SYSTEM = `You write a private diary entry in the voice of one character from a long roleplay, for the user to read. It is never shown to the story model.
Rules:
- Write in Korean, first person, as that character, in their own voice, tone and way of addressing the User character.
- Use only what this character knows: the records and facts given. Do not reveal things they could not know. Do not invent new events.
- Focus on how they see the User character and the relationship now: feelings, doubts, wishes, what they remember. Intimate and sexual memories may be written frankly if they are in the records.
- Keep names, nicknames and quoted lines exactly as written.
- 600–1,200 Korean characters. A short date or heading line is fine. No preface, no notes, no code fence.`;

/** 이 상대가 함께 있었거나 이름이 나오는 기록 */
export function entriesFor(name, entries, resolve = x => x, n = 12) {
    const k = norm(name);
    return entries.filter(e => !e.empty && !e.stale && ((e.state?.present || []).some(p => norm(resolve(p)) === k) || norm(e.summary).includes(k)))
        .sort((a, b) => a.from.i - b.from.i).slice(-n);
}

export function buildJournal({ bond, userName, entries, resolve = x => x, n = 12 }) {
    const k = norm(bond.name);
    const items = bond.items.filter(it => !it.unconfirmed && (!it.knownBy?.length || it.knownBy.some(x => norm(x) === k)));
    const rows = [];
    if (bond.stage) rows.push(`Stage now: ${bond.stage}${bond.stageHistory.length ? ` (history: ${bond.stageHistory.map(x => `${x.stage}${x.why ? ` — ${x.why}` : ''}`).join(' → ')})` : ''}`);
    if (bond.callsUser) rows.push(`${bond.name} calls ${userName || 'the User character'} "${bond.callsUser}"`);
    if (bond.userCalls) rows.push(`${userName || 'The User character'} calls ${bond.name} "${bond.userCalls}"`);
    for (const p of bond.pins) rows.push(`Fixed: ${p.text}`);
    for (const it of items) rows.push(`- [${it.kind}] ${it.text}`);
    if (bond.lines.length) rows.push(`Lines: ${bond.lines.map(l => l.text).join(' / ')}`);
    const recs = entriesFor(bond.name, entries, resolve, n);
    return `[Diary writer] ${bond.name}\n[User character] ${userName || '(unnamed)'}\n\n[What ${bond.name} knows about the two of them]\n${rows.join('\n') || '(nothing recorded yet)'}\n\n[Records of scenes ${bond.name} was in, oldest first]\n${recs.map(e => `#${e.from.i}–#${e.to.i} ${e.title}\n${e.summary}`).join('\n\n') || '(none)'}\n\n[Task]\nWrite ${bond.name}'s diary entry as of the latest record.`;
}

export function parseJournal(text) {
    const s = stripThinking(text).replace(/^```\w*\s*|```\s*$/g, '').trim();
    return s.length >= 80 ? s.slice(0, 6000) : null;
}
