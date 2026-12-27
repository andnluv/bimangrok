// 서기 — 장면 기록을 쓰는 모델 호출.
import { parseBondParts, bondKey } from './bonds.js';
import { parsePlot } from './plot.js';
// 연결 프로필을 고르면 Connection Manager로 그 프로필만 따로 부르고(프리셋 프롬프트 없이),
// 비워 두면 지금 쓰는 연결로 generateRaw를 부릅니다.

export const SYSTEM_PROMPT = `You are the scribe for a long-form collaborative roleplay. You write factual records of story excerpts so the story can be recalled later after the original text is removed from context.

Rules:
- Prefer explicit names over pronouns in ALL fields. Respect FIXED and explicit profile labels. Never infer gender from appearance, anatomy, occupation, role, or prior pronouns. If unclear use the name.
- Anchor events to stable story milestones (first meeting night, following morning), not floating yesterday/today. Separate actor, recipient and owner. An on-page action outranks a contradictory later recollection. Attribute uncertain recollections as claims. Preserve amounts, units and conditions. Never turn guesses or one-off choices into preferences.
- For each earlier fact changed by direct evidence, add a standalone current fact under the SAME partner with "replaces": "exact prior fact id", "evidence": "direct", "source": integer message number from this excerpt. Keep the same kind. Use only for the same subject and confirmed changes. Never replace a first occurrence. Omit guesses and contradictory flashbacks. Include the complete confirmed known_by list for THIS fact (speaker, recipient, witnesses). Separate private details from shared knowledge. Never assume an unlisted person is ignorant. No replacement for unrelated events or an unsupported recollection.
- Check every listed thread for fulfilled, withdrawn, superseded or impossible plans. Put all matching ids in plot.resolved. For a revised plan close the old one and open only its outstanding part. Do not open guesses, passing gestures or tasks already completed. Update related promise facts too.
- Write in English. Keep personal names, nicknames, honorifics, terms of address, invented terms, and short quoted lines exactly as written in the original script (Korean, Chinese, Japanese, etc.). Do not romanize or translate them.
- Record what actually happened in the excerpt, including violence and sexual content, plainly and specifically, without euphemism, judgment, or warnings.
- Record only what happened. Ignore out-of-character notes, status panels, and options that were not chosen. Do not invent or speculate.
- Be concrete: who did what to whom, decisions, promises and conditions, firsts, changes in how characters address each other, secrets revealed (and who learned them), relationship shifts, injuries and physical states, important objects, dates and in-story time.
- When knowledge is limited, say who knows (e.g. "told only Y", "X overheard").
- The "Previous record" is context only. Do not repeat it.
- If a Name roster is given, write each listed name in its roster form, even when the excerpt spells it differently.
- In name fields ("with", "from", "to", "present", "known_by", "who"), write the bare name only: no titles, honorifics or notes in parentheses (write "韓瑞", not "韓瑞將軍" or "韓瑞（瑞之）"). Exception: a separate version of a character that shares the name is a different person from the original; always mark it after the name in parentheses with the word the story uses for that version, e.g. "Rowan (Winter version)", unless the roster lists it under its own name. Write the User character with the exact name given as [User character].

Return only one JSON object, no code fence, with this shape:
{
  "title": "short English title for this part (max 8 words)",
  "logline": "one English sentence (max 25 words) saying what this part is about, like an episode blurb",
  "summary": "English past-tense record, 3-10 sentences, dense with specifics",
  "quotes": ["0-3 lines worth remembering, verbatim in the original language, with speaker: 'Name: line'"],
  "state": {
    "location": "where the scene stands at the end of the excerpt",
    "time": "in-story date/time at the end, if known",
    "present": ["characters present at the end"],
    "ongoing": "what is in progress at the end, one sentence",
    "continues": true,
    "transient": [{"who": "Name", "what": "temporary condition right now: clothing, injury, drunk, aroused, soaked, etc."}]
  },
  "bonds": [],
  "ties": [],
  "plot": {"opened": [], "resolved": [], "diverged": []},
  "names": []
}
"transient": temporary physical states that end with the scene. Never put them in "bonds".
"names" (only when asked for in the task): people, places, groups and invented terms that appear in the excerpt and are NOT already in the Name roster exactly as written. Shape: [{"name": "form as written", "lang": "ko|zh|ja|en", "kind": "person|place|group|term", "same_as": "roster name if this is another spelling of it, else empty"}]. Max 12. Omit names that are already in the roster.
"bonds" (only when asked for in the task): what changed in this excerpt between the User character and each other character. One object per character, only if something changed. Shape: [{"with": "Name", "stage": "relationship stage now, only if it changed (e.g. strangers, wary allies, friends, mutual crush, confessed, lovers, engaged, estranged)", "stage_why": "the event that changed it", "calls_user": "new name/nickname this character now uses for the User character, if changed", "user_calls": "new name/nickname the User character now uses for them, if changed (add where it is used, e.g. 'only in private')", "self_ref": "how this character refers to himself/herself in speech, only if it is a name or unusual form or changed (e.g. his own given name); else empty", "facts": [{"kind": "first|promise|gift|date|like|secret|fact", "text": "lasting fact about the two of them, one sentence", "known_by": ["everyone who knows it, including the User character and this character when they know; only if knowledge is limited, else empty"]}], "intimacy": "if the User character and this character had a sexual or intimate scene: what passed between these two only — acts, positions and where, plainly in one or two sentences; mention others only as present; else empty"}]. Do not repeat facts already in the Relationship ledger. Never change or contradict anything marked FIXED.
"ties" (only when asked for in the task): feelings between two non-User characters that appeared or changed. Shape: [{"from": "A", "to": "B", "feeling": "short phrase (jealous of, rival of, tolerates, allied with, protective of...)", "note": "why, short", "calls": "name or form A uses to address B, only if it appeared or changed; else empty"}].
"plot" (only when asked for in the task): story threads. "opened": new promises, setups, foreshadowing, unanswered mysteries, goals or conflicts that this excerpt introduces and that are not resolved in it, [{"kind": "promise|foreshadow|mystery|goal|conflict", "text": "one sentence"}], max 8; do not repeat ones already in the Open threads list. "resolved": ids from the Open threads list that this excerpt fulfils, breaks, answers or settles. "diverged": if the characters or world come from an existing work you know, lasting ways the story now departs from that work's canon because of this excerpt (one sentence each, max 6, not already in Known divergences); else empty.
"continues" is true if the same scene is still going on at the end of the excerpt, false if it clearly ended or cut away.`;

const REFUSAL = /\b(I can(?:'|no)t|I'm (?:not able|unable)|I am (?:not able|unable)|I won't|cannot (?:comply|assist|help|continue))\b|죄송하지만|도와드릴 수 없|申し訳|抱歉|无法(?:协助|提供)/i;

export class ScribeError extends Error {
    constructor(message, kind, detail = '') { super(message); this.kind = kind; this.detail = detail; }
}

/** 모델 응답에서 JSON 하나를 꺼냅니다. */
export function parseRecord(text) {
    let s = stripThinking(text);
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let obj;
    try { obj = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
    if (!obj || typeof obj.summary !== 'string' || !obj.summary.trim()) return null;
    const st = obj.state && typeof obj.state === 'object' ? obj.state : {};
    const str = v => (typeof v === 'string' ? v.trim() : '');
    const bp = parseBondParts(obj);
    return {
        title: str(obj.title).slice(0, 120) || 'Untitled',
        logline: str(obj.logline).slice(0, 300),
        summary: obj.summary.trim(),
        quotes: Array.isArray(obj.quotes) ? obj.quotes.filter(q => typeof q === 'string' && q.trim()).map(q => q.trim()).slice(0, 5) : [],
        state: {
            location: str(st.location), time: str(st.time),
            present: Array.isArray(st.present) ? st.present.filter(p => typeof p === 'string' && p.trim()).map(p => p.trim()) : [],
            ongoing: str(st.ongoing), continues: st.continues !== false, transient: bp.transient,
        },
        bonds: bp.bonds, ties: bp.ties, plot: parsePlot(obj),
        names: Array.isArray(obj.names) ? obj.names.filter(n => n && typeof n.name === 'string' && n.name.trim()).slice(0, 12).map(n => ({
            name: n.name.trim().slice(0, 60), lang: ['ko', 'zh', 'ja', 'en'].includes(n.lang) ? n.lang : '',
            kind: ['person', 'place', 'group', 'term'].includes(n.kind) ? n.kind : 'person', same_as: str(n.same_as).slice(0, 60),
        })) : [],
    };
}

// 1:1 카드와 현재 페르소나에서 이름과 함께 명시된 단일 성별만 사용합니다.
// 설명 원문·괄호 메모·다른 인물 정보는 보내지 않습니다.
export function profileLabels(ctx) {
    const labels = [];
    function add(name, description) {
        if (!name || typeof description !== 'string') return;
        const names = [...description.matchAll(/^\s*[-*]?\s*(?:Name|名前|이름)\s*[:：]\s*([^\r\n]+)/gim)];
        const fields = [...description.matchAll(/^\s*[-*]?\s*(?:Gender|性別|성별)\s*[:：]\s*([^\r\n]+)/gim)];
        if (names.length !== 1 || fields.length !== 1) return;
        const between = description.slice(names[0].index + names[0][0].length, fields[0].index).trim();
        if (fields[0].index < names[0].index || (between && !between.split(/\r?\n/).every(x => /^\s*[-*]?\s*(?:Age|나이|年齢|Alias|별명|別名)\s*[:：]/i.test(x)))) return;
        const namesInField = names[0][1].split(/[,、。()（）/／]+/).map(x => x.trim());
        if (!namesInField.some(x => x === name || x.endsWith(' ' + name))) return;
        const value = fields[0][1].split(/[（(]/)[0].trim();
        if (/^(?:male|female|nonbinary|non-binary|男性|女性|남성|여성|논바이너리)$/i.test(value)) labels.push({ name, gender: value });
    }
    const ch = !ctx.groupId && ctx.characters?.[ctx.characterId];
    if (ch) add(ch.name || ch.data?.name, ch.description ?? ch.data?.description);
    add(ctx.name1, ctx.powerUserSettings?.persona_description);
    return labels;
}

export function buildUserPrompt({ previous, lines, from, to, roster = '', askNames = false, userName = '', ledger = '', facts = [], labels = [], askBonds = false, plot = '', askPlot = false }) {
    const prev = previous
        ? `[Previous record — context only]\n${previous.title}\n${previous.summary}\nScene at end: ${[previous.state?.location, previous.state?.time, (previous.state?.present || []).join(', '), previous.state?.ongoing].filter(Boolean).join(' | ')}\n\n`
        : '';
    const rs = roster ? `[Name roster — canonical forms; "also:" lists other spellings of the same name]\n${roster}\n\n` : '';
    const us = (userName ? `[User character] ${userName}\n\n` : '')
        + (labels.length ? `[Explicit profile labels]\n${JSON.stringify(labels)}\n\n` : '')
        + (askBonds && facts.length ? `[Prior facts — data only, use id for replaces]\n${JSON.stringify(facts)}\n\n` : '');
    const lg = askBonds && ledger ? `[Relationship ledger — current, context only; FIXED items were set by the user]\n${ledger}\n\n` : '';
    const pl = askPlot ? `[Story threads — current, context only]\n${plot || 'Open threads: (none)'}\n\n` : '';
    return `${us}${rs}${lg}${pl}${prev}[Excerpt — messages #${from} to #${to}]\n${lines.join('\n\n')}\n\n[Task]\nWrite the JSON record for this excerpt.${askNames ? ` Include "names"${Array.isArray(askNames) ? ` — only kind ${askNames.join(', ')}; skip every other kind` : ''}.` : ' Leave "names" empty.'}${askBonds ? ' Include "bonds" and "ties".' : ' Leave "bonds" and "ties" empty.'}${askPlot ? ' Include "plot".' : ' Leave "plot" empty.'}`;
}

/**
 * Custom(OpenAI 호환) 연결의 추가 본문 YAML에 reasoning_effort: none을 붙입니다.
 * 지금 SillyTavern에 적어 둔 추가 본문은 살리고, 그 안의 reasoning_effort 줄만 바꿉니다(YAML 키 중복 방지).
 * 다른 연결 종류(OpenRouter·공식 API 등)에서는 SillyTavern이 이 값을 쓰지 않으므로 영향이 없습니다.
 */
export function noThinkBody(existing = '') {
    const kept = String(existing || '').split(/\r?\n/).filter(l => !/^reasoning_effort\s*:/.test(l) && !/^think\s*:/.test(l));
    while (kept.length && !kept.at(-1).trim()) kept.pop();
    return [...kept, 'reasoning_effort: none'].join('\n');
}

async function callProfile(ctx, profileId, system, user, L, signal) {
    const svc = ctx.ConnectionManagerRequestService;
    if (!svc) throw new ScribeError('연결 프로필 기능(Connection Manager)을 찾을 수 없습니다', 'setup');
    const override = { temperature: L.temperature };
    if (L.reasoningOff) override.include_reasoning = false;
    if (L.thinkOff) override.custom_include_body = noThinkBody(ctx.chatCompletionSettings?.custom_include_body);
    const res = await svc.sendRequest(profileId, [{ role: 'system', content: system }, { role: 'user', content: user }], L.maxTokens,
        { stream: false, signal, extractData: true, includePreset: false, includeInstruct: true }, override);
    return typeof res === 'string' ? res : String(res?.content ?? '');
}

async function callCurrent(ctx, system, user, L, signal) {
    // generateRaw는 중지 신호를 받지 않습니다. 중지하면 응답을 기다리지 않고 바로 끝냅니다(응답은 버림).
    const call = Promise.resolve(ctx.generateRaw({ prompt: user, systemPrompt: system, responseLength: L.maxTokens })).then(r => String(r ?? ''));
    call.catch(() => {}); // 중지 뒤에 늦게 실패해도 처리되지 않은 거부로 남지 않게
    if (!signal) return call;
    if (signal.aborted) throw new ScribeError('중지했습니다', 'aborted');
    return Promise.race([call, new Promise((_, reject) => signal.addEventListener('abort', () => reject(new ScribeError('중지했습니다', 'aborted')), { once: true }))]);
}

/** 추론 모델이 붙이는 생각 블록을 걷어냅니다(그 안의 { [ 때문에 JSON을 잘못 찾지 않게). */
export function stripThinking(text) {
    return String(text || '').replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '').replace(/^[\s\S]*?<\/(think|thinking|reasoning)>/i, '').trim();
}

export function profileName(ctx, id) {
    if (!id) return '지금 쓰는 연결';
    const p = ctx.extensionSettings?.connectionManager?.profiles?.find(x => x.id === id);
    return p?.name || '(지워진 프로필)';
}

export function listProfiles(ctx) {
    try { return ctx.ConnectionManagerRequestService?.getSupportedProfiles?.() || []; } catch { return []; }
}

/**
 * 서기 연결로 한 번 묻습니다. 호출 실패·거절·빈 응답일 때만 대체 프로필로 한 번 더 부릅니다.
 * 번역·상대 시점 일기도 이 길을 씁니다. profileId를 주면 서기 연결 대신 그 프로필을 먼저 부릅니다(번역 연결).
 * thinkOff를 주면 서기 설정 대신 그 값으로 생각 끄기를 정합니다(번역).
 * @returns {Promise<{value:any, profileId:string}>}
 */
export async function askScribe(ctx, settings, { system, user, maxTokens, parse, what = '서기', profileId, thinkOff }, signal) {
    const L = { ...settings.scribe, ...(maxTokens ? { maxTokens } : {}), ...(profileId ? { profileId } : {}), ...(thinkOff !== undefined ? { thinkOff } : {}) };
    const tries = [L.profileId];
    if (L.fallbackProfileId && L.fallbackProfileId !== L.profileId) tries.push(L.fallbackProfileId);
    let last = null;
    for (const pid of tries) {
        let text;
        try {
            text = pid ? await callProfile(ctx, pid, system, user, L, signal) : await callCurrent(ctx, system, user, L, signal);
        } catch (e) {
            if (signal?.aborted || e?.kind === 'aborted') throw new ScribeError('중지했습니다', 'aborted');
            last = new ScribeError(`${what} 호출 실패 (${profileName(ctx, pid)})`, 'call', String(e?.message || e));
            continue;
        }
        const value = parse(text);
        if (value !== null && value !== undefined) return { value, profileId: pid };
        const refused = !text.trim() || REFUSAL.test(text.slice(0, 400));
        if (!refused) console.warn(`[비망록] ${what} 응답 형식 오류 (${profileName(ctx, pid)}) — 앞부분:`, text.slice(0, 500), '… 뒷부분:', text.slice(-200));
        const err = new ScribeError(refused ? (what === '서기' ? `서기가 기록을 거절했습니다 (${profileName(ctx, pid)})` : `모델이 ${what} 요청을 거절했습니다 (${profileName(ctx, pid)})`) : `${what} 응답 형식이 맞지 않습니다 (${profileName(ctx, pid)})`,
            refused ? 'refused' : 'format', text.slice(0, 300));
        // 응답은 왔는데 형식만 틀린 경우는 대체 프로필로 넘기지 않습니다(같은 요청을 두 번 쓰지 않게).
        // 대체 프로필은 호출 실패·거절·빈 응답일 때만 씁니다.
        if (!refused) throw err;
        last = err;
    }
    throw last || new ScribeError(`${what} 호출 실패`, 'call');
}

/**
 * 기록 하나를 씁니다. 형식이 깨지거나 거절이면 대체 프로필로 한 번 더 부릅니다. 거절문은 저장하지 않습니다.
 * @returns {Promise<{record:object, profileId:string}>}
 */
export async function writeRecord(ctx, settings, payload, signal) {
    const { value, profileId } = await askScribe(ctx, settings, { system: SYSTEM_PROMPT, user: buildUserPrompt(payload), parse: parseRecord, what: '서기' }, signal);
    const refs = new Map((payload.askBonds ? payload.facts || [] : []).map(x => [x.id, x]));
    const canon = payload.canon || (n => n);
    for (const b of value.bonds) for (const f of b.facts) {
        const prior = refs.get(f.replaces);
        if (f.evidence && f.evidence !== 'direct') f.pending = true;
        if (!f.knownBy.length && (f.kind === 'secret' || f.replaces)) f.unconfirmed = true;
        if (!f.replaces) continue;
        const direct = f.evidence === 'direct' && Number.isInteger(f.source) && f.source >= payload.from && f.source <= payload.to
            && payload.lines.some(line => line.startsWith('#' + f.source + ' '));
        if (!direct || prior?.kind === 'first') f.pending = true;
        if (!direct || !prior || prior.kind !== f.kind || prior.kind === 'first' || bondKey(prior.with) !== bondKey(canon(b.with))) {
            // 참조만 해제하고 원래 사실은 기록에 보존합니다.
            f.rejectedRef = f.replaces;
            delete f.replaces;
        } else refs.delete(f.replaces);
    }
    const open = new Set(payload.askPlot ? payload.openIds : []);
    value.plot.resolved = value.plot.resolved.filter(id => open.has(id));
    return { record: value, profileId };
}

// ---------- 연결 시험 ----------
export const TEST_EXCERPT = [
    '#1 서윤: 「선배, 아직 안 갔어요?」 나는 우산을 접으며 연구실 문을 열었다.',
    '#2 하진: 하진은 모니터에서 눈을 떼지 않은 채 대답했다. 「너 기다렸지. 비 오잖아.」 그는 의자에서 일어나 내 젖은 머리카락을 손끝으로 털어 주었다. 「다음부턴 전화해. 데리러 갈게.」',
    '#3 서윤: 「…약속이에요?」',
    '#4 하진: 「약속.」 그는 처음으로 내 이름을 부르며 웃었다. 「서윤아.」',
];

/**
 * 프로필 하나만 따로 불러 기록 형식이 나오는지 봅니다. 대체 프로필로 넘기지 않습니다.
 * @returns {Promise<{ok:boolean, ms:number, title?:string, summary?:string, keepsNames?:boolean, kind?:string, message?:string, detail?:string}>}
 */
export async function testProfile(ctx, settings, profileId) {
    const one = { ...settings, scribe: { ...settings.scribe, profileId, fallbackProfileId: '' } };
    const t0 = Date.now();
    try {
        const { record } = await writeRecord(ctx, one, { previous: null, lines: TEST_EXCERPT, from: 1, to: 4 });
        const text = `${record.summary} ${record.quotes.join(' ')}`;
        return { ok: true, ms: Date.now() - t0, title: record.title, summary: record.summary, keepsNames: /서윤|하진/.test(text) };
    } catch (e) {
        return { ok: false, ms: Date.now() - t0, kind: e?.kind || 'call', message: e?.message || String(e), detail: e?.detail || '' };
    }
}
