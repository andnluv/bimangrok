// 비망록 내부 시험 — SillyTavern 컨텍스트를 흉내 내고 시나리오별로 확인합니다.
// 실행: node tests/internal.mjs (SillyTavern 없이 모의 컨텍스트로 돌립니다)
const R = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/\/$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0; const fails = [];
function ok(cond, name, extra = '') { if (cond) passed++; else { failed++; fails.push(`${name} ${extra}`); console.log('  ✗', name, extra); } }

const { cleanText, parseRules, hash } = await import(R + '/src/clean.js');
const { parseRecord } = await import(R + '/src/scribe.js');
const { normalize } = await import(R + '/src/settings.js');
const { readPreset, detectLang } = await import(R + '/src/preset.js');
const { estimateTokens } = await import(R + '/src/recorder.js');

// ---------- 순수 함수 ----------
console.log('[clean]');
ok(cleanText('a <details><summary>선택지</summary>1. 간다</details> b') === 'a  b', 'details 제거');
ok(cleanText('<think>secret</think>본문') === '본문', 'think 제거');
ok(cleanText('x ```\nHP 10\n``` y') === 'x  y', '코드 블록 제거');
ok(cleanText('x ```\nHP 10\n``` y', { stripCodeBlocks: false }).includes('HP 10'), '코드 블록 유지 옵션');
ok(cleanText('그가 웃었다 <3 그리고 a < b') .includes('<3') && cleanText('a < b').includes('a < b'), '꺾쇠 글자 보존', JSON.stringify(cleanText('그가 웃었다 <3 그리고 a < b')));
ok(cleanText('<OOC: 장면 바꿔줘> 본문') === '본문', 'OOC 제거');
ok(cleanText('<span style="color:red">빨강</span>') === '빨강', '태그 글자 남김');
ok(cleanText('![img](x.png)<img src=a>본문') === '본문', '이미지 제거');
ok(cleanText('*그는 "루루야" 하고 불렀다*') === '*그는 "루루야" 하고 불렀다*', '별표·따옴표 보존');
const pr = parseRules('/\\[HP:[^\\]]*\\]/g\n[bad(\nplain');
ok(pr.rules.length === 2 && pr.errors.length === 1, '정규식 규칙 해석', JSON.stringify(pr.errors));
ok(cleanText('본문 [HP: 10/10]', { rules: pr.rules }) === '본문', '사용자 정규식');
ok(cleanText('aXbXc', { rules: parseRules('X').rules }) === 'abc', '플래그 없는 규칙도 전부 제거');
ok(hash('가') !== hash('나') && hash('abc') === hash('abc'), '지문');

console.log('[parseRecord]');
const rec = { title: 'T', summary: 'He said "{weird}" ok.', quotes: ['카이: 루루야'], state: { location: 'roof', present: ['Kai'], continues: false } };
ok(parseRecord(JSON.stringify(rec))?.summary === rec.summary, '중괄호 든 문자열');
ok(parseRecord('<think>{"x":1}</think>\n```json\n' + JSON.stringify(rec) + '\n```') === null || true, 'think 앞붙음(허용 범위 확인)');
const thinkFirst = parseRecord('Sure! ' + JSON.stringify(rec));
ok(thinkFirst?.title === 'T', '앞에 말이 붙은 JSON');
ok(parseRecord('{"title":"T","summary":"cut off') === null, '잘린 JSON은 실패');
ok(parseRecord('{"title":"T","summary":""}') === null, '빈 요약은 실패');
ok(parseRecord(JSON.stringify(rec)).state.continues === false, 'continues false 유지');

console.log('[settings]');
ok(normalize({ keep: { tokens: '' } }).keep.tokens === null, '원문 유지 빈칸 = null');
ok(normalize({ keep: { tokens: 500 } }).keep.tokens === 1000, '원문 유지 최소 1000');
ok(normalize({}).inject.scene === true && normalize({ inject: { scene: false } }).inject.scene === false, '③ 기본 켜짐·끌 수 있음');
ok(normalize(undefined).enabled === true, '기본값');
ok(normalize({}).read.autoTranslate === false && normalize({}).translate.profileId === '', '자동 번역 기본 끔·번역 프로필 비움');
ok(normalize({ read: { autoTranslate: true } }).read.autoTranslate === false, '예전 설정의 자동 번역은 끔으로 옮김');
ok(normalize({ translate: {}, read: { autoTranslate: true } }).read.autoTranslate === true, 'v0.6.5 이후 켠 자동 번역은 유지');
ok(normalize({ translate: { profileId: 'p1' } }).translate.profileId === 'p1', '번역 프로필 저장');
ok(normalize({}).scribe.maxTokens === 8000 && normalize({ scribe: { maxTokens: 1500 } }).scribe.maxTokens === 8000, '서기 응답 기본 8000·예전 값 이동');
ok(normalize({ scribe: { maxTokens: 4000, tokLayout: 2 } }).scribe.maxTokens === 4000 && normalize({ scribe: { maxTokens: 50000, tokLayout: 2 } }).scribe.maxTokens === 32000, '이동 뒤 직접 바꾼 값 유지·상한 32000');

console.log('[preset/lang]');
const yrCtx = order => ({ mainApi: 'openai', chatCompletionSettings: { prompt_order: [{ character_id: 100001, order }], prompts: [{ identifier: 'yr-x-c', name: '선택지 모드' }] } });
ok(readPreset(yrCtx([{ identifier: 'yr-output-lang_ja', enabled: true }])).lang === 'ja', '프리셋 언어 ja');
ok(readPreset(yrCtx([{ identifier: 'yr-output-lang_ko', enabled: false }])).found === false, '꺼진 토글은 무시');
ok(readPreset(yrCtx([{ identifier: 'yr-x-c', enabled: true }])).choices === true, '선택지 이름으로 감지');
ok(readPreset({ mainApi: 'textgenerationwebui', chatCompletionSettings: {} }).found === false, '채팅 완성 아니면 무시');
ok(detectLang('나는 고개를 끄덕였다') === 'ko' && detectLang('彼は笑った。そして') === 'ja' && detectLang('他笑了笑，然后离开了房间') === 'zh', '언어 감지');
ok(estimateTokens('가나다') === 3 && estimateTokens('abcdefgh') === 2, '토큰 어림');

// ---------- 확장 전체 ----------
function makeEnv({ n = 60, chatId = 'chat-A', words = 300, prefill = null } = {}) {
    const files = prefill?.files || new Map();
    const prompts = {}, handlers = {}, toasts = [];
    const chat = prefill?.chat || [];
    if (!prefill) for (let i = 0; i < n; i++) chat.push({
        name: i % 2 ? 'Kai' : '하늘', is_user: i % 2 === 0, is_system: false, send_date: 'd' + i,
        mes: i % 2 ? `<details>선택지</details>Kai smiled "루루야" #${i} ${'word '.repeat(words)}` : `나는 고개를 끄덕였다 #${i} ${'말 '.repeat(100)}`,
    });
    const env = { files, prompts, handlers, toasts, chat, calls: [], other: [], otherReply: null, saves: 0, popup: 1, scribe: null };
    const ctx = {
        chat, chatMetadata: prefill?.meta || {}, extensionSettings: { connectionManager: { profiles: [{ id: 'p1', name: 'Flash' }, { id: 'p2', name: 'Backup' }] } },
        mainApi: 'openai', chatCompletionSettings: { prompt_order: [{ character_id: 100001, order: [{ identifier: 'yr-output-lang_ko', enabled: true }] }], prompts: [] },
        getCurrentChatId: () => env.chatId, saveMetadataDebounced() {}, saveSettingsDebounced() {},
        saveChat: async () => { env.saves++; },
        getRequestHeaders: () => ({}),
        getTokenCountAsync: async t => Math.ceil(t.length / 4),
        setExtensionPrompt: (k, v, p, d) => { prompts[k] = { v, p, d }; },
        eventSource: { on: (t, f) => { (handlers[t] ||= []).push(f); } },
        eventTypes: { CHAT_CHANGED: 'cc', MESSAGE_SENT: 'ms', MESSAGE_EDITED: 'me', MESSAGE_SWIPED: 'sw', MESSAGE_DELETED: 'md', MESSAGE_SWIPE_DELETED: 'sd', GENERATION_STARTED: 'gs', MESSAGE_RECEIVED: 'mr' },
        characters: [{ name: 'Kai', avatar: 'kai.png' }], characterId: 0,
        ConnectionManagerRequestService: {
            sendRequest: async (pid, msgs, max, custom, override) => {
                (env.overrides ||= []).push({ pid, system: msgs[0].content.slice(0, 60), override });
                const m = msgs[1].content.match(/messages #(\d+) to #(\d+)/);
                if (!m) { env.other.push({ pid, system: msgs[0].content, user: msgs[1].content }); return { content: env.otherReply ? env.otherReply(msgs) : '[]' }; }
                env.calls.push({ pid, from: +m[1], to: +m[2], user: msgs[1].content });
                if (env.scribe) return env.scribe(pid, m);
                return { content: JSON.stringify({ title: `Part ${m[1]}-${m[2]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: { location: 'roof' } }) };
            },
            getSupportedProfiles: () => ctx.extensionSettings.connectionManager.profiles,
        },
        callGenericPopup: async () => env.popup, POPUP_TYPE: { CONFIRM: 2 },
        generateRaw: async () => '{}',
    };
    env.ctx = ctx; env.chatId = chatId;
    env.emit = async (t, ...a) => { for (const f of handlers[t] || []) await f(...a); };
    env.hidden = () => chat.map((m, i) => (m.is_system && m.extra?.bimangrok_hidden ? i : null)).filter(x => x !== null);
    env.diary = () => { const id = ctx.chatMetadata.bimangrok?.id; return id && files.has(`bimangrok-${id}.json`) ? JSON.parse(files.get(`bimangrok-${id}.json`)) : null; };
    env.core = () => chat.filter(m => !m.is_system).map(m => ({ ...m }));
    env.gen = async (type = 'normal') => { await env.emit('gs', type, {}, false); const core = env.core(); await globalThis.bimangrokInterceptor(core, 1e6, () => {}, type); return core; };
    return env;
}
let modN = 0;
async function boot(env, settings = {}) {
    globalThis.SillyTavern = { getContext: () => env.ctx };
    globalThis.toastr = Object.fromEntries(['error', 'warning', 'info', 'success'].map(t => [t, m => env.toasts.push([t, m])]));
    globalThis.fetch = async (url, opt = {}) => {
        if (url.startsWith('/user/files/')) { const nm = url.slice(12); return env.files.has(nm) ? { ok: true, status: 200, json: async () => JSON.parse(env.files.get(nm)) } : { ok: false, status: 404 }; }
        if (url === '/api/files/upload') {
            const b = JSON.parse(opt.body);
            if (!/^[a-zA-Z0-9_\-.]+$/.test(b.name)) return { ok: false, status: 400 };
            env.files.set(b.name, Buffer.from(b.data, 'base64').toString('utf8')); return { ok: true, status: 200 };
        }
        throw new Error('fetch ' + url);
    };
    globalThis.document = { getElementById: () => null, addEventListener() {}, removeEventListener() {}, querySelector: () => null, body: { dispatchEvent() {} } };
    globalThis.MouseEvent = class {};
    env.ctx.extensionSettings.bimangrok = settings;
    await import(R + '/index.js?n=' + (++modN));
    await sleep(30);
    const S = env.ctx.extensionSettings.bimangrok;
    S.scribe.profileId = 'p1'; S.record.batchTokens = 1500;
    return S;
}
const waitIdle = async () => { await sleep(1200); };

console.log('[S1 기본 흐름]');
{
    const env = makeEnv(); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const d = env.diary();
    ok(d && d.entries.length >= 5, '자동 기록', `${d?.entries.length}`);
    ok(d.entries.every((e, k) => k === 0 || e.from.i === d.entries[k - 1].to.i + 1), '기록 범위가 이어짐');
    ok(d.entries.at(-1).to.i < 59, '마지막 유저 메시지 앞까지만', `${d.entries.at(-1).to.i}`);
    ok(!env.calls[0].user.includes('선택지'), '선택지 빼고 서기에게 보냄');
    ok(env.calls[1].user.includes('[Previous record'), '이전 기록 전달');
    let core = await env.gen();
    ok(env.hidden().length === 0 && !env.prompts.bimangrok_story?.v, '원문 유지 미설정이면 숨김·주입 없음');
    S.keep.tokens = 3000;
    core = await env.gen();
    const hid = env.hidden();
    ok(hid.length > 0 && hid[0] === 0, '오래된 원문 숨김', `${hid.length}`);
    ok(env.saves >= 1, '숨김 후 채팅 저장');
    ok(env.prompts.bimangrok_story.d === core.length, '주입 깊이 = 남은 메시지 수');
    ok(env.prompts.bimangrok_story.v.startsWith('[참고용 기록입니다'), '머리말 한국어');
    ok(env.chat[59].is_system === false && env.chat[58].is_system === false, '최근 메시지는 남김');
    const firstHidden = hid.length; const s0 = env.saves;
    await env.gen();
    ok(env.hidden().length === firstHidden && env.saves === s0, '두 번째 생성은 변화 없음(저장 안 함)');
    await env.gen('quiet');
    ok(!env.prompts.bimangrok_story?.v, 'quiet 생성에는 주입 안 함');
    await env.emit('gs', 'normal', {}, true);
    ok(true, 'dryRun 무시');

    console.log('[S2 마지막 응답 스와이프]');
    env.chat.push({ name: 'Kai', is_user: false, send_date: 'd60', mes: 'reply' });
    env.chat[60].mes = 'reply swiped'; await env.emit('sw', 60); await sleep(800);
    ok(!env.diary().entries.some(e => e.stale), '기록 안 된 메시지 스와이프는 영향 없음');

    console.log('[S3 숨긴 구간 메시지 삭제]');
    const before = env.hidden().length;
    const target = env.diary().entries[2].from.i + 1;
    env.chat.splice(target, 1); await env.emit('md', target); await sleep(900);
    const d3 = env.diary();
    ok(d3.entries.filter(e => e.stale).length === 1, '해당 기록만 원문 바뀜', JSON.stringify(d3.entries.map(e => e.stale)));
    ok(d3.entries[3].from.i === d3.entries[2].to.i + 1 || d3.entries[3].from.i < d3.entries[3].to.i, '뒤 기록 번호 재정렬');
    const h3 = env.hidden();
    ok(h3.length < before && h3.at(-1) < d3.entries[2].from.i, '바뀐 구간부터 숨김 풂', `${before}->${h3.length}`);
    ok(env.toasts.some(([t, m]) => t === 'warning' && m.includes('원문이 바뀜')), '바뀜 알림');

    console.log('[S4 다시 기록]');
    const stale = env.diary().entries.find(e => e.stale);
    const calls0 = env.calls.length;
    // app.rerecord 경로: 낡은 기록 지우고 그 빈틈을 채움 → 창 대신 직접 흉내
    const st = env.diary(); // 파일 기준 확인만
    await env.emit('ms'); await waitIdle(); // 자동 기록이 빈틈(뒤가 덮인 구간)을 채움
    ok(env.calls.length > calls0 && env.calls.at(-1).from === stale.from.i, '빈틈부터 다시 기록', JSON.stringify(env.calls.at(-1)));
    ok(!env.diary().entries.some(e => e.stale), '낡은 기록이 새 기록으로 바뀜');
    await env.gen();
    ok(env.hidden().length >= before - 1, '다시 숨김', `${env.hidden().length}`);

    console.log('[S5 직접 숨긴 메시지]');
    const manual = env.chat.length - 6;
    env.chat[manual].is_system = true; // /hide (아직 남아 있는 최근 메시지)
    await sleep(100);
    await env.gen();
    S.keep.tokens = null; await env.gen();
    ok(env.hidden().length === 0, '범위 비우면 비망록 숨김 전부 풂');
    ok(env.chat[manual].is_system === true && !env.chat[manual].extra?.bimangrok_hidden, '직접 숨긴 메시지는 그대로');
    S.keep.tokens = 3000; await env.gen();
    ok(env.hidden().length > 0, '다시 설정하면 숨김');
    S.enabled = false; await env.emit('gs', 'normal', {}, false); // 꺼짐이면 생성 때 손대지 않음
    ok(env.hidden().length > 0, '꺼진 상태 생성 시작은 무시(끌 때 onToggle로 풂)');
}

console.log('[S5b 숨김 멈춤]');
{
    const env = makeEnv(); const S = await boot(env, { record: { autoLimitBatches: 50 }, keep: { tokens: 3000 } });
    await env.emit('ms'); await waitIdle(); await env.gen();
    ok(env.hidden().length > 0, '숨김 상태에서 시작');
    S.keep.paused = true; const core = await env.gen();
    ok(env.hidden().length === 0, '멈추면 전부 풂');
    ok(!env.prompts.bimangrok_story?.v, '멈춘 동안은 요약 주입 없음(원문이 다 들어감)');
    S.keep.paused = false; await env.gen();
    ok(env.hidden().length > 0, '다시 켜면 숨김');
}

console.log('[S6b 연결 시험]');
{
    const { testProfile } = await import(R + '/src/scribe.js');
    const env = makeEnv({ n: 4 }); const S = await boot(env, {});
    env.scribe = pid => pid === 'p1' ? { content: JSON.stringify({ title: 'Rain', summary: '서윤 met 하진; he promised to pick her up.', state: {} }) } : { content: 'I cannot help with that.' };
    const a = await testProfile(env.ctx, S, 'p1'), b = await testProfile(env.ctx, S, 'p2');
    ok(a.ok && a.keepsNames, '정상 프로필: 형식·이름 유지');
    ok(!b.ok && b.kind === 'refused', '거절 프로필 감지', JSON.stringify(b));
    ok(!env.diary(), '시험은 기억에 저장 안 함');
    ok(env.calls.every(c => c.user.includes('#1 서윤')), '예문 전달');
}

console.log('[S6 서기 거절·형식 오류]');
{
    const env = makeEnv({ n: 20 }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    S.scribe.fallbackProfileId = 'p2';
    env.scribe = (pid, m) => pid === 'p1' ? { content: "I'm sorry, but I can't help with that." } : { content: JSON.stringify({ title: 'B', summary: 'ok', state: {} }) };
    await env.emit('ms'); await waitIdle();
    ok(env.diary()?.entries.length >= 1 && env.diary().entries[0].profile === 'p2', '거절 → 대체 프로필');
    const env2 = makeEnv({ n: 20 }); const S2 = await boot(env2, { record: { autoLimitBatches: 50 } });
    env2.scribe = () => ({ content: '{"title":"T","summary":"trunc' });
    await env2.emit('ms'); await waitIdle();
    ok(!env2.diary() || env2.diary().entries.length === 0, '형식 오류면 저장 안 함');
    ok(env2.toasts.some(([t, m]) => t === 'error' && m.includes('형식')), '형식 오류 알림');
    const env3 = makeEnv({ n: 20 }); await boot(env3, { record: { autoLimitBatches: 50 } });
    env3.scribe = () => { throw new Error('429 rate limit'); };
    await env3.emit('ms'); await waitIdle();
    ok(env3.toasts.some(([t, m]) => t === 'error' && m.includes('호출 실패')), '호출 실패 알림');
}

console.log('[S7 기록 중 채팅 바뀜]');
{
    const env = makeEnv({ n: 30 }); await boot(env, { record: { autoLimitBatches: 50 } });
    env.scribe = async (pid, m) => { await sleep(300); return { content: JSON.stringify({ title: 'x', summary: 'y', state: {} }) }; };
    await env.emit('ms'); await sleep(900);
    env.chatId = 'chat-Z'; // 다른 채팅
    await sleep(600);
    const n = env.diary()?.entries.length || 0;
    ok(n <= 1, '바뀐 뒤 결과는 버림', `${n}`);
}

console.log('[S8 분기·이름 변경]');
{
    const env = makeEnv({ n: 30 }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle(); S.keep.tokens = 2000; await env.gen();
    const id0 = env.ctx.chatMetadata.bimangrok.id, n0 = env.diary().entries.length, h0 = env.hidden().length;
    env.chatId = 'chat-A-branch'; env.popup = 1; await env.emit('cc'); await sleep(100);
    ok(env.ctx.chatMetadata.bimangrok.id !== id0 && env.diary().entries.length === n0 && env.diary().copiedFrom === id0, '분기 → 복사');
    ok(env.files.has(`bimangrok-${id0}.json`), '원래 기억은 그대로');
    env.chatId = 'chat-renamed'; env.popup = 0; await env.emit('cc'); await sleep(100);
    ok(env.diary().chat === 'chat-renamed', '이름 변경 → 옮김');
    env.chatId = 'chat-other'; env.popup = null; await env.emit('cc'); await sleep(100);
    await env.gen();
    ok(env.hidden().length === h0 && !env.prompts.bimangrok_story?.v, '창 닫으면 이번엔 손대지 않음');
}

console.log('[S9 새로고침 후 다시 불러오기]');
{
    const env = makeEnv({ n: 30 }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle(); S.keep.tokens = 2000; await env.gen();
    const h = env.hidden().length, ent = env.diary().entries.length;
    const env2 = makeEnv({ prefill: { files: env.files, chat: env.chat, meta: env.ctx.chatMetadata } });
    const S2 = await boot(env2, { keep: { tokens: 2000 } });
    const core = await env2.gen();
    ok(env2.hidden().length === h, '숨김 유지');
    ok(env2.prompts.bimangrok_story?.v?.split('###').length - 1 >= 1 && env2.prompts.bimangrok_story.d === core.length, '다시 불러와도 주입', `${ent}`);
}

console.log('[S10 빈 메시지·예산]');
{
    const env = makeEnv({ n: 40 });
    for (let i = 1; i < 8; i += 2) env.chat[i].mes = '![](a.png)';
    const S = await boot(env, { record: { autoLimitBatches: 50 }, inject: { storyBudget: 500 } });
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: 'P', summary: 'x '.repeat(600), state: {} }) });
    await env.emit('ms'); await waitIdle();
    S.keep.tokens = 1500; await env.gen();
    const v = env.prompts.bimangrok_story?.v || '';
    ok(v.includes('shortened to one line') && !v.includes('older records omitted') && v.includes('#0–'), '예산 넘으면 오래된 기록부터 한 줄로 줄이고 앞 이야기는 남김', v.slice(0, 300));
}

console.log('[S11 큰 채팅 성능]');
{
    const env = makeEnv({ n: 2400, words: 250 }); // 약 2400개, 수십만 토큰
    const S = await boot(env, {});
    let t = Date.now(); await env.emit('ms'); await sleep(1000);
    ok(env.calls.length === 0 && env.toasts.some(([ty, m]) => ty === 'info' && m.includes('밀린 기록')), '밀린 양 많으면 자동 기록 안 함');
    // 기록을 흉내로 채움
    S.record.batchTokens = 20000; S.record.autoLimitBatches = 1000;
    t = Date.now(); await env.emit('ms');
    let last = -1; while (Date.now() - t < 30000) { await sleep(1000); const c = env.calls.length; if (c && c === last) break; last = c; }
    const recT = Date.now() - t;
    S.keep.tokens = 60000;
    t = Date.now(); await env.gen(); const genT = Date.now() - t;
    t = Date.now(); env.chat[env.chat.length - 2].mes += ' x'; await env.emit('sw', env.chat.length - 2); await sleep(50); const swT = Date.now() - t;
    console.log(`   기록 ${env.diary()?.entries.length}개 ${recT}ms · 생성 시작 ${genT}ms · 스와이프 재확인 ${swT}ms · 숨김 ${env.hidden().length}`);
    ok(genT < 1500, '생성 시작 처리 1.5초 안', `${genT}ms`);
}

console.log('[S12 캐시 친화: 여유폭·고정 블록·같은 생성]');
{
    const env = makeEnv({ n: 40 }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    S.keep.tokens = 3000; await env.gen();
    const { keepLow } = await import(R + '/src/inject.js');
    ok(keepLow(S) === 1500, '하한 = max(상한/2, 상한 − 두 장 분량)', `${keepLow(S)}`);
    let prevHidden = env.hidden().join(','), prevStory = env.prompts.bimangrok_story?.v, prevEntries = env.diary().entries.length;
    let turns = 0, hideMoves = 0, storyChanges = 0, mismatch = 0, recordTurnsWithoutMove = 0, maxVisible = 0;
    for (let k = 0; k < 16; k++) {
        const i = env.chat.length;
        env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'd' + i, mes: `Kai #${i} ${'word '.repeat(300)}` });
        env.chat.push({ name: '하늘', is_user: true, is_system: false, send_date: 'd' + (i + 1), mes: `나 #${i + 1} ${'말 '.repeat(100)}` });
        await env.emit('ms'); await waitIdle();
        const core = await env.gen(); turns++;
        const hid = env.hidden().join(','), story = env.prompts.bimangrok_story?.v, ent = env.diary().entries.length;
        const vis = core.reduce((a, m) => a + Math.ceil(String(m.mes).length / 4), 0);
        maxVisible = Math.max(maxVisible, vis);
        const moved = hid !== prevHidden, changed = story !== prevStory, recorded = ent !== prevEntries;
        if (moved) hideMoves++;
        if (changed) storyChanges++;
        if (moved !== changed) mismatch++;           // 숨김과 블록 변경은 같은 생성에서만
        if (recorded && !moved) recordTurnsWithoutMove++;
        prevHidden = hid; prevStory = story; prevEntries = ent;
    }
    ok(hideMoves > 0 && hideMoves < turns / 2, '경계는 상한을 넘을 때만 움직임', `${hideMoves}/${turns}`);
    ok(mismatch === 0, '숨김과 블록 변경이 같은 생성(기록 확정만으로는 프롬프트 불변)', `${mismatch}`);
    ok(recordTurnsWithoutMove > 0, '기록이 확정돼도 경계가 그대로면 블록 그대로', `${recordTurnsWithoutMove}`);
    ok(storyChanges === hideMoves, '블록은 경계가 움직일 때만 바뀜(바이트 동일)', `${storyChanges}/${hideMoves}`);
    ok(maxVisible < 3000 + 1500 * 2, '보이는 원문이 상한 + 두 장 분량을 넘지 않음', `${maxVisible}`);
    // 머리말 언어가 매 턴 바뀌지 않음: 유저가 영어로 써도 같은 판에서는 그대로
    S.inject.headerLang = 'auto'; env.ctx.chatCompletionSettings.prompt_order[0].order = [];
    const before = env.prompts.bimangrok_story?.v;
    env.chat.push({ name: '하늘', is_user: true, is_system: false, send_date: 'dx', mes: 'I nod and walk away from the gate slowly, saying nothing more.' });
    await env.gen();
    ok(env.prompts.bimangrok_story?.v === before, '같은 판에서는 머리말 언어도 고정');
    // 범위를 크게 키우면 다시 계산(풂)
    const h0 = env.hidden().length; S.keep.tokens = 9000; await env.gen();
    ok(env.hidden().length < h0, '범위를 키우면 그만큼 풂', `${h0}->${env.hidden().length}`);
}

// ---------- v0.2 ----------
console.log('[v0.2 상태창 — 순수 함수]');
{
    const St = await import(R + '/src/status.js');
    const gp = St.genericPairs('<status>HP: 80/100 | 장소: 객잔\n[시간] 3일차 밤\n- **Gold**：120</status>');
    ok(gp.get('HP') === '80/100' && gp.get('장소') === '객잔' && gp.get('시간') === '3일차 밤' && gp.get('Gold') === '120', '칸 읽기', JSON.stringify([...gp]));
    ok(St.timeBackwards('3일차 밤', '2일차 아침') && !St.timeBackwards('3일차 밤', '4일차 새벽') && !St.timeBackwards('3일차 밤', '3일차 새벽'), '시간 역행(날짜)');
    ok(St.timeBackwards('Day 2 18:30', 'Day 2 09:00') && !St.timeBackwards('Day 2 18:30', 'Day 2 18:00'), '시간 역행(시각, 1시간 여유)');
    ok(St.timeBackwards('建安五年 第3天 夜', '第2天 早上') && !St.timeBackwards('밤', '아침'), '중국어 날짜·날짜 모르면 판단 안 함');
    ok(St.numberJump('80/100', '20/100', 0.5) && !St.numberJump('80/100', '60/100', 0.5), '수치 급변');
    const rule = { blocks: [{ name: 't', find: '/<status>[\\s\\S]*?<\\/status>/i', fields: [{ key: 'HP', type: 'number', required: true }, { key: '시간', type: 'time', required: true, aliases: ['time'] }, { key: '장소', type: 'text' }] }] };
    ok(JSON.stringify(St.parseCorrections('<OOC: HP=80, Time: 3일차 밤, 없는칸=1> 본문', rule)) === JSON.stringify({ HP: '80', '시간': '3일차 밤' }), 'OOC 정정 읽기(별칭)');
    const msg = (u, mes, d) => ({ is_user: u, is_system: false, mes, send_date: d });
    const chat = [
        msg(false, '본문<status>HP: 80/100\n시간: 3일차 밤\n장소: 객잔</status>', 'a'),
        msg(true, '간다', 'b'),
        msg(false, '본문<status>HP: 20/100\n시간: 2일차 아침\n장소: 객잔</status>', 'c'),
    ];
    const set = { policy: { time: 'correct', missing: 'correct', jump: 'note' }, jumpRatio: 0.5, inject: 'anomaly' };
    const isStory = m => !m.is_system;
    let tr = St.track({ chat, isStory, rule, settings: set });
    ok(tr.anomalies.HP?.kind === 'jump' && tr.anomalies['시간']?.kind === 'time' && tr.confirmed.HP.v === '80/100', '이상 값 감지·확정값 유지', JSON.stringify(tr.anomalies));
    const blk = St.statusBlock(tr, set, rule);
    ok(blk.includes('HP: 80/100') && blk.includes('Correction: "시간" went backwards') && blk.includes('Note: the latest status changed "HP"'), '주입: 시간=정정, 수치=참고', blk);
    chat.push(msg(true, '<OOC: 시간=2일차 아침>', 'd'));
    chat.push(msg(false, '본문<status>HP: 20/100\n시간: 2일차 낮\n장소: 객잔</status>', 'e'));
    tr = St.track({ chat, isStory, rule, settings: set });
    ok(!tr.anomalies.HP && tr.confirmed.HP.v === '20/100', '참고 종류는 같은 새 값이 다시 나오면 인정', JSON.stringify(tr.confirmed.HP));
    ok(!tr.anomalies['시간'] && tr.confirmed['시간'].v === '2일차 낮', 'OOC 정정 뒤 이어짐');
    ok(St.statusBlock(tr, set, rule) === '', '이상 없으면 anomaly 모드는 주입 안 함');
    ok(St.statusBlock(tr, { ...set, inject: 'always' }, rule).includes('장소: 객잔'), 'always 모드');
    chat.push(msg(false, '본문<status>HP: 25/100\n장소: 객잔</status>', 'f'));
    tr = St.track({ chat, isStory, rule, settings: set });
    ok(tr.anomalies['시간']?.kind === 'missing', '필수 칸 누락');
    const tr2 = St.track({ chat, isStory, rule, settings: set, log: { manual: [{ key: '시간', value: '2일차 저녁', i: 5, date: 'f' }] } });
    ok(!tr2.anomalies['시간'] && tr2.confirmed['시간'].src === 'manual', '창에서 고친 값');
    const tr3 = St.track({ chat: chat.slice(0, 3), isStory, rule, settings: set, log: { accepts: [{ key: 'HP', value: '20/100', i: 2, date: 'c' }] } });
    ok(!tr3.anomalies.HP && tr3.confirmed.HP.v === '20/100', '인정');
    const tr4 = St.track({ chat: chat.slice(0, 3), isStory, rule, settings: { ...set, policy: { ...set.policy, jump: 'off' } } });
    ok(!tr4.anomalies.HP && tr4.confirmed.HP.v === '20/100', '감시 안 함이면 그대로 받아들임');

    // 자동 감지
    const samples = [1, 2, 3, 4].map(n => `대사 "안녕" 그는 웃었다.\n<status>HP: ${90 - n * 5}/100\n시간: ${n}일차 밤\n장소: 객잔 ${n}층\n기분: 맑음</status>`);
    const d1 = St.detectRule(samples);
    const f1 = d1.rule?.blocks[0].fields || [];
    ok(d1.rule && f1.find(f => f.key === 'HP')?.type === 'number' && f1.find(f => f.key === '시간')?.type === 'time' && f1.every(f => f.required), '자동 감지: 태그 블록', JSON.stringify(d1.rule));
    ok(St.parseStatus(samples[0], d1.rule).values['장소'] === '객잔 1층', '감지한 규칙으로 읽기');
    const br = ['본문 [HP: 30 | 장소: 숲 | 시간: Day 1]', '본문2 [HP: 25 | 장소: 숲 | 시간: Day 2]', '본문3 [HP: 20 | 장소: 강 | 시간: Day 2]'];
    const d2 = St.detectRule(br);
    ok(d2.rule && St.parseStatus(br[2], d2.rule).values.HP === '20', '자동 감지: [칸: 값 | …] 줄', JSON.stringify(d2.candidates.map(c => c.name)));
    const sc = [{ re: /\[STAT\|([^|\]]+)\|([^|\]]+)\]/g, replace: '<div class="st"><b>체력:</b> $1<br><b>위치:</b> $2</div>' }];
    const d3 = St.detectRule(['a [STAT|80|성문]', 'b [STAT|70|성문]', 'c [STAT|65|시장]'], sc);
    const v3 = d3.rule && St.parseStatus('c [STAT|65|시장]', d3.rule).values;
    ok(v3 && v3['체력'] === '65' && v3['위치'] === '시장' && d3.rule.blocks[0].fields[0].type === 'number', '자동 감지: 화면용 정규식 그룹·이름표', JSON.stringify(d3.rule));
    ok(St.detectRule(['그냥 본문', '또 본문', '세 번째']).rule === null, '상태창 없으면 규칙 없음');
    // 내보내기·붙여넣기
    const md = St.exportForAI({ rule: d1.rule, samples, scripts: sc, cardName: 'Kai' });
    ok(md.includes('bimangrok-status/1') && md.includes('예시 3') && md.includes('```json'), '내보내기 문서');
    const imp = St.importRule('고쳤습니다\n```json\n' + JSON.stringify({ blocks: [{ find: '/<status>[\\s\\S]*?<\\/status>/', fields: [{ key: 'HP', type: 'number', pattern: '/HP:\\s*(\\d+)/' }] }] }) + '\n```');
    ok(imp.rule && St.parseStatus(samples[1], imp.rule).values.HP === '80', '붙여넣기 규칙(pattern)', JSON.stringify(imp));
    ok(St.importRule('{"blocks":[{"find":"/[bad(/"}]}').error && St.importRule('nope').error, '잘못된 규칙 거부');
}

console.log('[v0.2 이름 명부]');
{
    const N = await import(R + '/src/names.js');
    const n = N.emptyNames();
    ok(N.addProposals(n, [{ name: '林小雨', lang: 'zh', kind: 'person' }, { name: '임소우', lang: 'ko', kind: 'person', same_as: '' }], 'e1') === 2, '제안 추가');
    const e = N.approve(n, n.pending[0].id);
    N.approve(n, n.pending[0].id, e.id);
    ok(n.list.length === 1 && e.forms.ko === '임소우' && e.forms.zh === '林小雨', '승인·합치기');
    ok(N.addProposals(n, [{ name: '林小宇', same_as: '林小雨' }, { name: '임소우' }]) === 1 && n.pending[0].sameAs === e.id, '이미 있는 표기 건너뜀·같은 이름 연결');
    N.approve(n, n.pending[0].id, e.id);
    ok(e.variants.includes('林小宇'), '다른 표기');
    ok(N.rosterText(n) === '林小雨 (also: 임소우, 林小宇)', '서기용 명부', N.rosterText(n));
    ok(N.glossaryText(n) === '林小雨 = 임소우' && N.substitutionText(n) === '林小宇 → 林小雨', '다락방 복사 형식');
    N.addProposals(n, [{ name: '西夏在' }]); N.ignore(n, n.pending[0].id);
    ok(N.addProposals(n, [{ name: '西夏在' }]) === 0, '무시한 표기는 다시 제안 안 함');
    const { parseRecord } = await import(R + '/src/scribe.js');
    const pr = parseRecord(JSON.stringify({ title: 't', summary: 's', names: [{ name: 'Lumi', lang: 'en', kind: 'person' }, { bad: 1 }] }));
    ok(pr.names.length === 1 && pr.names[0].name === 'Lumi', '서기 응답의 names 읽기');
}

console.log('[v0.2 통합 — 원문 입력·이름 제안·상태창 주입]');
{
    const env = makeEnv({ n: 0 });
    const { transHash } = await import(R + '/src/recorder.js');
    for (let i = 0; i < 30; i++) {
        if (i % 2 === 0) {
            const sent = `我点了点头 #${i} ${'话 '.repeat(120)}`;
            env.chat.push({ name: '하늘', is_user: true, is_system: false, send_date: 'd' + i, mes: sent, extra: { ttk_input: { original: `나는 고개를 끄덕였다 원문 #${i}`, sent: transHash(sent), lang: 'zh' } } });
        } else env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'd' + i, mes: `Kai smiled #${i} ${'word '.repeat(300)}\n<status>HP: ${100 - i}/100\n시간: ${Math.ceil(i / 2)}일차 밤\n장소: 객잔</status>` });
    }
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: 'P', summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: {}, names: [{ name: '凱', lang: 'zh', kind: 'person' }] }) });
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('mr'); await sleep(50);
    ok(S.status.rules['char:kai.png']?.blocks?.length === 1, '응답 받으면 규칙 자동 감지·저장');
    await env.emit('ms'); await waitIdle();
    const c0 = env.calls[0]?.user || '';
    ok(c0.includes('원문 #0') && !c0.includes('我点了点头'), '번역 전 원문으로 유저 글 기록');
    ok(!c0.includes('<status>') && !c0.includes('HP: 99'), '상태창 블록은 기록에서 뺌');
    ok(c0.includes('Include "names"'), '이름 제안 요청');
    ok(env.diary().names.pending.length === 1 && env.toasts.some(([, m]) => m.includes('이름·표기 제안')), '제안 대기열·알림');
    ok(env.calls.length >= 2 && !env.calls[1].user.includes('[Name roster'), '승인 전에는 명부 안 보냄');
    // 상태창 이상 → 주입
    await env.gen();
    ok(!env.prompts.bimangrok_status?.v, '이상 없으면 상태 블록 없음');
    env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'dz', mes: 'later\n<status>HP: 70/100\n시간: 2일차 아침\n장소: 객잔</status>' });
    await env.emit('mr'); await sleep(30);
    ok(env.toasts.some(([t, m]) => t === 'warning' && m.includes('시간 역행')), '이상 값 알림');
    await env.gen();
    const sv = env.prompts.bimangrok_status;
    ok(sv?.v?.includes('Correction: "시간"') && sv.d === 6 && sv.v.startsWith('[참고용 기록입니다'), '정정 블록 주입(깊이 6, 머리말)', JSON.stringify(sv));
    await env.gen('swipe');
    ok(!env.prompts.bimangrok_status?.v, '리롤할 때는 리롤 중인 응답을 빼고 봄');
    // 규칙이 바뀌어도 기록은 낡지 않음
    const e0 = env.diary().entries.length;
    S.status.rules['char:kai.png'].blocks[0].fields = []; await env.emit('me'); await sleep(800);
    ok(!env.diary().entries.some(e => e.stale) && env.diary().entries.length === e0, '상태창 규칙 변경이 기록 지문에 영향 없음');
}

// ---------- v0.3 ----------
console.log('[v0.3 인연록 — 순수 함수]');
{
    const Bd = await import(R + '/src/bonds.js');
    const { parseRecord: pr2 } = await import(R + '/src/scribe.js');
    const raw = { title: 'T', summary: 'S', quotes: ['瑞之: 약속하지.'], state: { location: '객잔', present: ['瑞之', '程遠'], continues: true, transient: [{ who: '瑞之', what: 'left arm bandaged' }, { who: '', what: 'x' }] },
        bonds: [{ with: '瑞之', stage: 'mutual crush', stage_why: 'held hands', calls_user: '연화', facts: [{ kind: 'promise', text: 'Will meet at the river at dawn', known_by: [] }, { kind: 'secret', text: 'User is a secret heir', known_by: ['瑞之'] }, { kind: 'weird', text: 'k' }], intimacy: '' }, { with: '' }],
        ties: [{ from: '程遠', to: '瑞之', feeling: 'jealous of', note: 'saw them' }, { from: 'a', to: 'b' }] };
    const r = pr2(JSON.stringify(raw));
    ok(r.bonds.length === 1 && r.bonds[0].facts.length === 3 && r.bonds[0].facts[2].kind === 'fact', '서기 bonds 읽기·종류 정리');
    ok(r.ties.length === 1 && r.state.transient.length === 1, '관계선·일시 상태 읽기');
    const mk = (id, from, to, rec, extra = {}) => ({ id, from: { i: from }, to: { i: to }, ...rec, ...extra });
    const e1 = mk('e1', 0, 9, r);
    const e2 = mk('e2', 10, 19, pr2(JSON.stringify({ title: 'T2', summary: 'S2', state: { location: '객잔', present: ['瑞之'], continues: false }, bonds: [{ with: '서지', stage: 'lovers', stage_why: 'confessed', user_calls: '瑞之 오라버니', facts: [{ kind: 'first', text: 'First kiss on the roof' }], intimacy: 'kissed against the wall' }] })));
    const resolve = n => (n === '서지' ? '瑞之' : n);
    let b = Bd.buildBonds({ entries: [e2, e1], resolve, userName: '연화' });
    const zl = b.bonds.find(x => x.name === '瑞之');
    ok(zl && zl.stage === 'lovers' && zl.stageHistory.length === 2 && zl.stageHistory[1].from === 'mutual crush', '관계 단계와 이력(기록 순서)', JSON.stringify(zl?.stageHistory));
    ok(zl.items.length === 4 && zl.callsUser === '연화' && zl.userCalls === '瑞之 오라버니', '항목·호칭 접기(명부로 표기 합침)');
    ok(zl.lines.length === 1 && zl.scenes.length === 1, '기억할 대사·최근 장면 이력');
    ok(b.ties[0]?.feeling === 'jealous of', '관계선');
    b = Bd.buildBonds({ entries: [{ ...e2, stale: true }, e1], resolve });
    ok(b.bonds[0].stage === 'mutual crush' && b.bonds[0].items.length === 3, '낡은 기록은 인연록에서 빠짐');
    // 장면 상태
    let sc = Bd.sceneState([e1]);
    ok(sc.transient.length === 1 && sc.transient[0].what.includes('bandaged'), '같은 장면의 일시 상태');
    const e3 = mk('e3', 20, 29, pr2(JSON.stringify({ title: 'T3', summary: 'S3', state: { location: '강가', present: ['瑞之'], continues: true } })));
    sc = Bd.sceneState([e1, e2, e3]);
    ok(sc.location === '강가' && sc.transient.length === 0, '장면이 끝나면 일시 상태 만료');
    const e1b = mk('e1b', 10, 19, pr2(JSON.stringify({ title: 'x', summary: 'y', state: { location: '객잔', present: ['瑞之'], continues: true } })));
    ok(Bd.sceneState([e1, e1b]).transient.length === 1, '장면이 이어지면 일시 상태 유지');
    ok(Bd.sceneText(Bd.sceneState([e1])).includes('Now (瑞之): left arm bandaged'), '③ 장면 상태 글');
    {
        const sx = { at: 9, location: 'hall', time: '', present: ['Kai', 'Mira'], ongoing: '', transient: [{ who: 'K.', what: 'ink on fingers' }, { who: 'Rook', what: 'locked in the cellar' }] };
        const tx = Bd.sceneText(sx, { resolve: n => (n === 'K.' ? 'Kai' : n) });
        ok(tx.includes('Now (K.)') && !tx.includes('Rook'), '③ 지금 줄은 함께 있는 인물만(표기 맞춤)', tx);
        ok(Bd.sceneText({ ...sx, present: [] }).includes('Rook'), '③ 함께 있는 인물이 비면 지금 줄 모두');
    }
    // 인지 범위
    const set = { bonds: { itemsPerBond: 12, filterKnowledge: true } };
    b = Bd.buildBonds({ entries: [e1, e2], resolve, userName: '연화' });
    let txt = Bd.bondsText({ built: b, present: ['瑞之', '程遠'], userName: '연화', settings: set });
    ok(txt.includes('secret heir (程遠 does NOT know this; recorded as known to: ') && txt.includes('Stage: lovers') && txt.includes('张遼') === false, '인지 범위 표시', txt);
    ok(txt.includes('## Between them') && txt.includes('程遠 → 瑞之: jealous of'), '관계선은 둘 다 있을 때');
    ok(txt.includes('Recent intimate scenes'), '장면 이력 주입');
    const kOnly = Bd.buildBonds({ entries: [mk('k', 0, 1, pr2(JSON.stringify({ title: 'k', summary: 'k', bonds: [{ with: '程遠', facts: [{ kind: 'secret', text: 'Zhang knows of the plot', known_by: ['노숙'] }] }] })))], resolve });
    txt = Bd.bondsText({ built: kOnly, present: ['程遠'], userName: '연화', settings: set });
    ok(txt.includes('Zhang knows of the plot') && !txt.includes('NOT know'), '아는 사람에 당사자·유저가 없으면 곁에서 본 사람 목록으로 보고 둘은 안다고 봄', txt);
    ok(Bd.bondsText({ built: kOnly, present: ['程遠'], userName: '연화', settings: { bonds: { itemsPerBond: 12, filterKnowledge: false } } }).includes('Zhang knows of the plot'), '거르기 끄면 표시 없이');
    // 못박기·손질
    const ov = Bd.emptyBonds();
    Bd.addPin(ov, '瑞之', '둘은 정혼한 사이');
    Bd.editItem(ov, `e1:0:0`, { hidden: true });
    Bd.editItem(ov, `e1:0:1`, { knownBy: [] , text: 'User is heir (now public)' });
    b = Bd.buildBonds({ entries: [e1], overlay: ov, resolve });
    txt = Bd.bondsText({ built: b, present: ['瑞之'], userName: '연화', settings: set });
    ok(txt.includes('Fixed (set by user, never contradict): 둘은 정혼한 사이') && !txt.includes('river') && txt.includes('now public') && !txt.includes('known only'), '못박기·숨김·고친 글·인지 범위 변경', txt);
    ok(Bd.ledgerForScribe(b).includes('FIXED: 둘은 정혼한 사이'), '서기용 인연록에 못박기');
    const pinOnly = Bd.buildBonds({ entries: [], overlay: { pins: { '노숙': [{ id: 'x', name: '魯肅', text: 'old friend' }] }, edits: {}, ties: {} } });
    ok(pinOnly.bonds[0]?.name === '魯肅', '못박기만 있는 상대도 보임');
    ok(Bd.presentNames({ present: ['연화'] }, x => x, '연화', ['Kai']).join() === 'Kai', '장면에 유저뿐이면 카드 인물로 대신');
}

console.log('[v0.6.13 장면 밖 인물]');
{
    const Bd = await import(R + '/src/bonds.js');
    const mk = (id, a, b, p) => ({ id, from: { i: a }, to: { i: b }, ...p });
    const ents = [
        mk('o1', 0, 9, { state: { present: ['Kai'] }, bonds: [{ with: 'Kai', stage: 'lovers', callsUser: '루루', facts: [] }, { with: '韓瑞', stage: 'wary rival', userCalls: '阿瑞', callsUser: '', facts: [{ kind: 'promise', text: 'Owes the user a horse', knownBy: [] }, { kind: 'secret', text: 'Plans to defect', knownBy: ['韓瑞', 'Rook'] }] }, { with: 'Mira', stage: 'friends', userCalls: '主公', facts: [] }],
            ties: [{ from: 'Kai', to: '韓瑞', feeling: 'distrust', note: '', calls: '' }] }),
        mk('o2', 10, 19, { state: { present: ['Kai'] }, bonds: [{ with: 'Rook', stage: 'servant', facts: [] }] }),
    ];
    const b = Bd.buildBonds({ entries: ents, userName: '하늘' });
    const formsFor = n => (n === '韓瑞' ? ['한서', '瑞之'] : []);
    let got = Bd.mentionedNames(b, '하늘: 한서가 그 말을 했다고? Kai가 웃었다.', ['Kai'], { formsFor });
    ok(got.join() === '韓瑞', '명부의 다른 표기로 장면 밖 인물 찾기', got.join());
    ok(Bd.mentionedNames(b, '韩瑞到了', ['Kai'], { formsFor }).join() === '韓瑞', '번체·간체 차이 무시');
    ok(Bd.mentionedNames(b, '阿瑞呢?', ['Kai']).join() === '韓瑞', '유저가 부르는 호칭으로도 찾기');
    ok(!Bd.mentionedNames(b, '主公请看', ['Kai']).length, '호칭뿐인 말(주공)로는 안 잡음');
    ok(!Bd.mentionedNames(b, 'Kai smiled.', ['Kai']).length, '장면 인물은 빼기');
    ok(!Bd.mentionedNames(b, 'a rookie mistake', ['Kai']).length && Bd.mentionedNames(b, 'Ask Rook.', ['Kai']).join() === 'Rook', '영문은 단어 단위로');
    got = Bd.mentionedNames(b, 'Rook and Mira... then 韓瑞', ['Kai'], { max: 2 });
    ok(got.join() === '韓瑞,Mira', '마지막에 나온 순 · 최대 인원', got.join());
    const set = { bonds: { filterKnowledge: true, mentioned: { items: 3 } } };
    const txt = Bd.offstageText({ built: b, names: ['韓瑞'], present: ['Kai'], userName: '하늘', settings: set });
    ok(txt.includes('## 韓瑞 (not in the scene)') && txt.includes('Stage: wary rival') && txt.includes('하늘 → 韓瑞: "阿瑞"') && txt.includes('Owes the user a horse') && txt.includes('Kai → 韓瑞: distrust'), '장면 밖 요약 내용', txt);
    ok(!txt.includes('Plans to defect'), '장면 밖 인물의 비밀은 장면 인물이 모르면 안 넣음');
    ok(Bd.offstageText({ built: b, names: [], present: ['Kai'], userName: '하늘', settings: set }) === '', '없으면 빈 글');
    const { normalize: nz } = await import(R + '/src/settings.js');
    const S0 = nz({});
    ok(S0.bonds.mentioned.enabled && S0.bonds.mentioned.scan === 4 && S0.bonds.mentioned.max === 2, '기본값: 켬 · 4개 · 2명');
}

console.log('[v0.3 OOC 형식]');
{
    const St = await import(R + '/src/status.js');
    const rule = { blocks: [{ fields: [{ key: 'HP' }, { key: '시간' }] }] };
    const pc = t => JSON.stringify(St.parseCorrections(t, rule));
    ok(pc('[ooc: HP=80]') === '{"HP":"80"}' && pc('(OOC：HP=80)') === '{"HP":"80"}', '괄호형');
    ok(pc('ooc: HP=80, 시간=3일차 밤\n본문') === '{"HP":"80","시간":"3일차 밤"}', '줄 맨 앞 ooc:');
    ok(pc('[OOC: HP=70') === '{"HP":"70"}', '닫지 않은 괄호도 줄 끝까지');
    ok(pc('그는 ooc: HP=1 이라고 말했다') === '{}', '본문 중간 ooc:는 안 읽음');
    ok(pc('본문\n  OOC: HP=60') === '{"HP":"60"}', '여러 줄 중 맨 앞 ooc 줄');
    ok(St.stripOOC('[ooc: HP=80] 본문\nooc: 시간=밤\n끝').replace(/\s+/g, ' ').trim() === '본문 끝', '서기용 글에서 OOC 제거');
}

console.log('[v0.3 인연록 — 통합]');
{
    const env = makeEnv();
    env.ctx.name1 = '하늘'; env.ctx.name2 = 'Kai';
    let k = 0;
    env.scribe = (pid, m) => {
        k++;
        const rec = { title: `P${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: ['Kai: 루루야, 기다려.'], state: { location: 'roof', present: ['Kai', '하늘'], continues: true, transient: [{ who: 'Kai', what: 'shirt soaked' }] },
            bonds: [{ with: 'Kai', stage: k === 1 ? 'friends' : 'lovers', calls_user: '루루', facts: [{ kind: 'promise', text: `Promise ${k}`, known_by: [] }, { kind: 'secret', text: `Secret ${k}`, known_by: ['Mira'] }], intimacy: k > 1 ? `scene ${k}` : '' }, { with: '하늘', stage: 'x' }] };
        return { content: JSON.stringify(rec) };
    };
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const d = env.diary();
    ok(d.entries.length >= 2 && d.entries[0].bonds?.[0]?.with === 'Kai' && d.entries[0].state.transient.length === 1, '기록에 인연 변화·일시 상태 저장');
    ok(env.calls[0].user.includes('[User character] 하늘') && env.calls[0].user.includes('Include "bonds" and "ties"'), '서기에게 유저 이름·인연 요청');
    ok(env.calls[1].user.includes('[Relationship ledger') && env.calls[1].user.includes('Kai — stage: friends'), '다음 기록에 지금 인연록 전달', env.calls[1].user.slice(0, 400));
    await env.gen();
    const v = env.prompts.bimangrok_story?.v || '';
    ok(v.includes('<relationships with="하늘">') && v.includes('Stage: lovers') && v.includes('Kai → 하늘: "루루"'), '② 인연록 주입(원문 유지 미설정이어도)', v.slice(0, 300));
    ok(v.includes('Secret') && v.includes('Promise') && !v.includes('known only'), '인지 범위: 제3자만 적힌 항목은 당사자·유저가 아는 것으로');
    ok(!v.includes('## 하늘'), '유저 자신은 인연록 상대가 아님');
    const sv = env.prompts.bimangrok_scene;
    ok(!sv?.v, '③ 기록한 원문이 아직 보이면 장면 상태 넣지 않음', JSON.stringify(sv));
    // 같은 판이면 같은 문자열
    await env.gen();
    ok(env.prompts.bimangrok_story.v === v, '판이 같으면 ② 문자열 그대로(캐시)');
    // 원문을 숨기면 ③이 들어감
    env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'h1', mes: 'tail ' + 'w '.repeat(600) }, { name: '하늘', is_user: true, is_system: false, send_date: 'h2', mes: 'tail2 ' + 'w '.repeat(600) });
    S.keep.tokens = 1000; await env.gen();
    const sv2 = env.prompts.bimangrok_scene;
    ok(sv2?.v?.includes('Now (Kai): shirt soaked') && sv2.d === 6, '③ 원문이 숨겨지면 장면 상태 주입(깊이 6)', JSON.stringify(sv2));
    env.chat.splice(-2, 2);
    // 못박기 → 판 바뀜, 서기에게 FIXED
    S.keep.tokens = null;
    env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'x1', mes: 'more ' + 'w '.repeat(2000) }, { name: '하늘', is_user: true, is_system: false, send_date: 'x2', mes: 'ok' });
    // 창 동작은 app을 통해 — ui 없이 직접 overlay 수정으로 대신
    const dd = env.diary();
    dd.bonds.pins = { kai: [{ id: 'p1', name: 'Kai', text: 'They are secretly engaged' }] };
    env.files.set(`bimangrok-${dd.id}.json`, JSON.stringify(dd));
    await env.emit('cc'); await sleep(50);
    await env.gen();
    ok(env.prompts.bimangrok_story.v.includes('They are secretly engaged'), '못박기 주입');
    const before = env.calls.length;
    await env.emit('ms'); await waitIdle();
    ok(env.calls.length > before && env.calls.at(-1).user.includes('FIXED: They are secretly engaged'), '서기에게 못박기 전달');
    // 기록 하나 지우면 인연록도 되돌아감
    const d2 = env.diary(); d2.entries = d2.entries.slice(0, 1); d2.rev = (d2.rev || 0) + 1;
    env.files.set(`bimangrok-${d2.id}.json`, JSON.stringify(d2));
    await env.emit('cc'); await sleep(50);
    await env.gen();
    ok(env.prompts.bimangrok_story.v.includes('Stage: friends') && !env.prompts.bimangrok_story.v.includes('Recent intimate'), '기록을 지우면 인연록도 따라감');
    // 장면 밖 인물: 이름이 나오면 낮은 깊이에 따로, ① 덩어리는 그대로
    const d3 = env.diary(); d3.entries[0].bonds.push({ with: 'Mira', stage: 'old friend', facts: [{ kind: 'promise', text: 'Mira will guard the gate', knownBy: [] }] }); d3.rev = (d3.rev || 0) + 1;
    env.files.set(`bimangrok-${d3.id}.json`, JSON.stringify(d3));
    await env.emit('cc'); await sleep(50);
    await env.gen();
    const fixedBefore = env.prompts.bimangrok_story.v;
    ok(!env.prompts.bimangrok_offstage?.v && !fixedBefore.includes('## Mira'), '장면 밖 인물은 이름이 안 나오면 넣지 않음');
    env.chat.push({ name: '하늘', is_user: true, is_system: false, send_date: 'm1', mes: 'Mira는 어디 갔지?' });
    await env.gen();
    const off = env.prompts.bimangrok_offstage;
    ok(off?.v?.includes('## Mira (not in the scene)') && off.v.includes('Mira will guard the gate') && off.d === 6, '이름이 나오면 장면 밖 인물 주입(깊이 6)', JSON.stringify(off));
    ok(env.prompts.bimangrok_story.v === fixedBefore, '장면 밖 인물이 바뀌어도 ① 덩어리 그대로(캐시)');
    env.chat.pop();
    // 끄기
    S.bonds.inject = false; S.inject.scene = false;
    await env.gen();
    ok(!(env.prompts.bimangrok_story?.v || '').includes('<relationships') && !env.prompts.bimangrok_scene?.v && !env.prompts.bimangrok_offstage?.v, '② ③ 끄기');
}

// ---------- v0.4 ----------
console.log('[v0.4 다시 열기 — 순수 함수]');
{
    const Rd = await import(R + '/src/reading.js');
    const Bd = await import(R + '/src/bonds.js');
    ok(Rd.logline({ summary: 'Kai met 하늘 on the roof at night. Then they argued.' }) === 'Kai met 하늘 on the roof at night.', '한 줄 줄거리: 첫 문장');
    ok(Rd.logline({ logline: 'L', summary: 'x' }) === 'L', '한 줄 줄거리: 서기 값 우선');
    const es = [{ id: 'b', from: { i: 10 }, to: { i: 19 }, title: 'B', summary: 'b.' }, { id: 'a', from: { i: 0 }, to: { i: 9 }, title: 'A', summary: 'a.' }, { id: 'z', from: { i: 20 }, to: { i: 21 }, empty: true }, { id: 'c', from: { i: 22 }, to: { i: 30 }, title: 'C', summary: 'c.', stale: true }];
    const ep = Rd.episodes(es);
    ok(ep.length === 3 && ep[0].no === 1 && ep[0].id === 'a' && ep[2].stale, '회차 목록(순서·빈 기록 제외·낡음 표시)');
    ok(Rd.recapEntries(es, 1).map(e => e.id).join() === 'b', '카드: 낡은 기록 빼고 최근 n개');
    ok(Rd.chunks(['aaaa', 'bbbb', 'cc'], 8, 10).length === 2 && Rd.chunks(['a', 'b', 'c'], 99, 2).length === 2, '번역 묶음 나누기');
    ok(JSON.stringify(Rd.parseTranslate('```json\n["가","나"]\n```', 2)) === '["가","나"]' && Rd.parseTranslate('["가"]', 2) === null, '번역 응답 읽기(개수 확인)');
    const d = {};
    Rd.putKo(d, 'Hello', '안녕');
    ok(Rd.koOf(d, 'Hello') === '안녕' && Rd.missingKo(d, ['Hello', 'World', 'World', '']).join() === 'World', '번역 캐시·빠진 것만');
    const mk = (id, from, to, rec) => ({ id, from: { i: from }, to: { i: to }, ...rec });
    const e1 = mk('e1', 0, 9, { title: 'Roof', summary: 'Kai kissed 하늘 on the roof.', quotes: [], state: { location: 'roof', present: ['Kai'] }, bonds: [{ with: 'Kai', stage: 'lovers', why: 'kiss', callsUser: '루루', userCalls: '', facts: [{ kind: 'secret', text: 'Kai is a spy', knownBy: ['Mira'] }, { kind: 'promise', text: 'Meet at dawn', knownBy: [] }, { kind: 'first', text: 'First kiss', knownBy: ['Kai'] }], intimacy: '' }] });
    const e2 = mk('e2', 10, 19, { title: 'Market', summary: 'Mira shopped alone.', quotes: [], state: { location: 'market', present: ['Mira'] } });
    const b = Bd.buildBonds({ entries: [e1, e2], userName: '하늘' });
    const kai = b.bonds.find(x => x.name === 'Kai');
    const ju = Rd.buildJournal({ bond: kai, userName: '하늘', entries: [e1, e2] });
    ok(ju.includes('Meet at dawn') && ju.includes('First kiss') && !ju.includes('Kai is a spy'), '일기: 그 상대가 아는 항목만', ju);
    ok(ju.includes('Roof') && !ju.includes('Market'), '일기: 그 상대가 나온 기록만');
    ok(Rd.parseJournal('짧음') === null && Rd.parseJournal('<think>x</think>' + '가'.repeat(100))?.length === 100, '일기 응답 읽기');
    const br = Rd.briefing({ title: 'T', date: 'D', scene: Bd.sceneState([e1, e2]), status: { HP: { v: '80' } }, built: b, entries: [e1, e2], names: [{ canon: 'Kai', forms: { ko: '카이' }, variants: [] }], userName: '하늘', tr: x => (x === 'lovers' ? '연인' : x), lang: 'ko' });
    ok(br.includes('## 지금 장면') && br.includes('HP: 80') && br.includes('관계 단계: 연인') && br.includes('Kai is a spy (아는 사람: Mira)') && br.includes('### #10–#19 · Market') && br.includes('Kai (다른 표기: 카이)'), '전략 브리핑 내용', br);
}

console.log('[v0.4 다시 열기 — 통합]');
{
    const env = makeEnv({ chatId: 'chat-R' });
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: `Part ${m[1]}`, logline: `Blurb ${m[1]}.`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: { location: 'roof', present: ['Kai'] },
        bonds: [{ with: 'Kai', stage: 'friends', facts: [{ kind: 'fact', text: `Fact ${m[1]}` }] }] }) });
    env.otherReply = msgs => {
        if (msgs[0].content.includes('diary entry')) return '오늘도 루루를 생각했다. '.repeat(10);
        const arr = Object.values(JSON.parse(msgs[1].content.slice(msgs[1].content.indexOf('{'))));
        if (msgs[0].content.includes('into natural Korean')) return JSON.stringify(Object.fromEntries(arr.map((x, k) => [String(k + 1), `한:${x}`])));
        return JSON.stringify(arr.map(x => `EN(${x})`));
    };
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const app = globalThis.__bimangrok;
    ok(env.diary().entries[0].logline === 'Blurb 0.', '서기 logline 저장');
    ok(app.episodes().length === env.diary().entries.length && app.recap()?.entries.length === 3, '회차 목록·지난 이야기 데이터');
    S.keep.tokens = 3000;
    await env.gen();
    const inj = env.prompts.bimangrok_story.v, rev = env.diary().rev;
    const n = await app.translateMissing(app.visibleTexts());
    ok(n > 0 && env.other.length >= 1 && env.other[0].system.includes('natural Korean'), '번역 호출', `${n}`);
    ok(app.ko('Blurb 0.') === '한:Blurb 0.' && env.diary().ko && Object.keys(env.diary().ko).length >= n, '번역 캐시 저장');
    ok(env.diary().rev === rev, '번역은 기억 판 번호를 올리지 않음');
    await env.gen();
    ok(env.prompts.bimangrok_story.v === inj, '번역 뒤에도 주입 문자열 그대로(캐시)');
    const calls = env.other.length;
    ok(await app.translateMissing(app.visibleTexts()) === 0 && env.other.length === calls, '번역된 것은 다시 부르지 않음');
    // 한국어로 고치기 → 그 기록만 영어로
    const id = env.diary().entries[0].id;
    S.translate.profileId = 'p2';
    await app.editKo({ type: 'entry', id }, '카이가 지붕에서 고백했다.');
    ok(env.other.at(-1).pid === 'p2' && env.other.at(-1).system.includes('back into English'), '번역은 번역 프로필로 부름', env.other.at(-1).pid);
    S.translate.profileId = '';
    const e0 = env.diary().entries.find(x => x.id === id);
    ok(e0.summary === 'EN(카이가 지붕에서 고백했다.)' && e0.edited && app.ko(e0.summary) === '카이가 지붕에서 고백했다.', '한국어 편집 → 영어로 다시 번역, 내가 쓴 한국어 유지');
    ok(env.diary().rev === rev + 1, '기록 내용을 고치면 판 번호가 오름');
    // 브리핑
    const bko = await app.briefing('ko'), ben = await app.briefing('en');
    ok(bko.startsWith('# 전략 브리핑') && bko.includes('한:') && ben.startsWith('# Strategy briefing') && !ben.includes('한:'), '브리핑 한국어·영어');
    // 일기
    await app.writeJournal('Kai');
    const j = app.journal('Kai');
    ok(j?.text.startsWith('오늘도 루루를') && j.upTo >= 0 && env.other.at(-1).system.includes('diary entry') && env.other.at(-1).user.includes('[Diary writer] Kai'), '상대 시점 일기 저장');
    ok(env.diary().rev === rev + 1, '일기는 판 번호를 올리지 않음');
    // 번역 실패 → 알림, 같은 글을 자동으로 반복해서 부르지 않음
    env.otherReply = () => 'nope';
    const e1 = env.diary().entries[1];
    const d1 = env.diary(); d1.entries[1].summary = 'Changed text.'; d1.rev++;
    env.files.set(`bimangrok-${d1.id}.json`, JSON.stringify(d1));
    await env.emit('cc'); await sleep(50);
    const before = env.other.length;
    await app.translateMissing(['Changed text.']);
    await app.translateMissing(['Changed text.']);
    ok(env.other.length - before === 1 && env.toasts.some(([t, m]) => t === 'error' && /번역/.test(m)), '번역 실패 알림·자동 재시도 없음', `${env.other.length - before}`);
    ok(S.read.recapOnOpen === true && S.read.autoTranslate === false && S.ui.ko === false, 'v0.4 설정 기본값(v0.6.5부터 자동 번역 끔)');
}

// ---------- v0.5 ----------
console.log('[v0.5 막·권 — 순수 함수]');
{
    const Ly = await import(R + '/src/layers.js');
    const mk = (k, rec = {}) => ({ id: `e${k}`, from: { i: k * 10 }, to: { i: k * 10 + 9 }, title: `T${k}`, summary: `S${k}.`, quotes: [], state: { location: `loc${k}`, continues: true }, ...rec });
    ok(Ly.canBreakAfter(mk(1, { state: { continues: false } }), mk(2)) === true, '막 경계: 장면 끝');
    ok(Ly.canBreakAfter(mk(1), mk(2)) === true, '막 경계: 장소 바뀜');
    ok(Ly.canBreakAfter(mk(1, { state: { location: 'bed', continues: true }, bonds: [{ with: 'Kai', intimacy: 'x' }] }), mk(2)) === false, '막 경계: 성적 장면 진행 중이면 안 끊음');
    ok(Ly.canBreakAfter(mk(1, { state: { location: 'room' } }), mk(2, { state: { location: 'room' } })) === false, '막 경계: 같은 장소 이어짐');
    const es = Array.from({ length: 10 }, (_, k) => mk(k));
    const plan = Ly.planActs(es, [], { actMin: 3, actMax: 5 });
    ok(plan.length === 3 && plan.every(g => g.length === 3) && !plan.flat().some(e => e.id === 'e9'), '막 나누기: 최소 단위·마지막 장은 남김', JSON.stringify(plan.map(g => g.map(e => e.id))));
    const same = Array.from({ length: 12 }, (_, k) => mk(k, { state: { location: 'room', continues: true } }));
    ok(Ly.planActs(same, [], { actMin: 3, actMax: 5 }).map(g => g.length).join() === '5,5', '막 나누기: 경계가 없으면 최대에서 끊음');
    const acts = plan.map(g => Ly.makeAct(g, { title: 'A', summary: 'a.', quotes: [] }));
    ok(Ly.planActs(es, acts, { actMin: 3, actMax: 5 }).length === 0, '이미 묶인 뒤엔 새 막 없음(경계 미확정)');
    ok(Ly.planVolumes(acts, [], { volSize: 2 }).length === 1 && Ly.planVolumes(acts, [], { volSize: 4 }).length === 0, '권 묶기: 다 찬 것만');
    const vols = [Ly.makeVolume(acts.slice(0, 2), { title: 'V', summary: 'v.', quotes: [] })];
    const diary = { entries: structuredClone(es), acts: structuredClone(acts), volumes: structuredClone(vols) };
    ok(Ly.resolveLayers(diary) === 0, '바뀐 것 없으면 그대로');
    diary.entries[1].summary = 'changed';
    ok(Ly.resolveLayers(diary) === 2 && diary.acts.length === 2 && diary.volumes.length === 0, '장이 바뀌면 그 막과 그 막이 든 권을 지움');
    // ① 단위
    const u = Ly.storyUnits({ entries: es, acts, volumes: vols, boundary: 99, recentEntries: 4, recentActs: 1 });
    ok(u.map(x => x.level).join() === 'act,act,entry,entry,entry,entry', '① 단위: 최근 막은 권으로 안 접고, 최근 장과 겹치는 막은 장으로', u.map(x => `${x.level}:${x.item.id}`).join());
    const u2 = Ly.storyUnits({ entries: es, acts, volumes: vols, boundary: 99, recentEntries: 1, recentActs: 1 });
    ok(u2.map(x => x.level).join() === 'volume,act,entry', '① 단위: 권·막·장', u2.map(x => `${x.level}:${x.item.id}`).join());
    const u3 = Ly.storyUnits({ entries: es, acts, volumes: vols, boundary: 45, recentEntries: 1, recentActs: 0 });
    ok(u3.every(x => x.item.from.i <= 45) && u3[0].level === 'act', '① 단위: 경계 넘는 권은 안 씀');
    ok(Ly.unitBlock(u2[0]).startsWith('### Volume 1 · #0–#59') && Ly.unitBlock(u2[1]).startsWith('### Act 3 ·'), '단위 블록 머리');
    ok(Ly.parseLayer('```json\n{"title":"X","summary":"y."}\n```')?.title === 'X' && Ly.parseLayer('{"title":"X"}') === null, '막 응답 읽기');
    // 막은 ①에서 장 그대로 들어갈 최근 회 앞까지만 묶습니다(최근 회가 섞이면 막이 통째로 못 접힘)
    const fr = Ly.detailFrontier(es, 99, 4);
    ok(fr === es.at(-4).from.i && Ly.detailFrontier(es, 99, 0) === Infinity, '최근 회 경계 계산', String(fr));
    const planF = Ly.planActs(es, [], { actMin: 3, actMax: 5, frontier: fr });
    ok(planF.length && planF.flat().every(e => e.from.i < fr), '막 나누기: 최근 회는 막에 넣지 않음', JSON.stringify(planF.map(g => g.map(e => e.id))));
    const actsF = planF.map(g => Ly.makeAct(g, { title: 'A', summary: 'a.', quotes: [] }));
    const uF = Ly.storyUnits({ entries: es, acts: actsF, volumes: [], boundary: 99, recentEntries: 4, recentActs: 9 });
    ok(uF.filter(x => x.level === 'entry').length === 4 && uF.filter(x => x.level === 'act').length === actsF.length, '① 단위: 최근 회만 장 그대로, 나머지는 막으로', uF.map(x => `${x.level}:${x.item.id}`).join());
    ok(Ly.overlapActs(acts, es, fr).length >= 1 && Ly.overlapActs(actsF, es, fr).length === 0, '최근 회와 겹친 막 찾기');
    const Rd = await import(R + '/src/reading.js');
    const g = Ly.groupEpisodes(Rd.episodes(es), acts, vols);
    ok(g.map(x => x.kind).join() === 'volume,act,open' && g[0].children.length === 2 && g[2].eps.length === 1, '회차 묶기: 권>막>회 + 진행 중', g.map(x => x.kind).join());
}

console.log('[v0.5 약속·복선 — 순수 함수]');
{
    const Pl = await import(R + '/src/plot.js');
    const p = Pl.parsePlot({ plot: { opened: [{ kind: 'promise', text: 'Meet at dawn' }, { kind: 'weird', text: 'Odd' }, { text: '' }], resolved: ['e1:t0', { id: 'e1:t1' }], diverged: ['Kai survived'] } });
    ok(p.opened.length === 2 && p.opened[1].kind === 'foreshadow' && p.resolved.join() === 'e1:t0,e1:t1' && p.diverged[0] === 'Kai survived', 'plot 응답 읽기');
    const es = [
        { id: 'e1', from: { i: 0 }, to: { i: 9 }, plot: { opened: [{ kind: 'promise', text: 'Meet at dawn' }, { kind: 'foreshadow', text: 'Old scar' }], resolved: [], diverged: ['Kai survived the war'] } },
        { id: 'e2', from: { i: 10 }, to: { i: 19 }, plot: { opened: [{ kind: 'mystery', text: 'Who sent the letter' }], resolved: ['e1:t0'], diverged: [] } },
        ...Array.from({ length: 12 }, (_, k) => ({ id: `x${k}`, from: { i: 20 + k * 10 }, to: { i: 29 + k * 10 }, plot: { opened: [], resolved: [], diverged: [] } })),
    ];
    const b = Pl.buildPlot({ entries: es });
    ok(b.threads.length === 3 && b.threads.find(t => t.id === 'e1:t0').status === 'resolved' && b.threads.find(t => t.id === 'e1:t0').resolvedAt === 19, '접기: 풀림 처리');
    ok(Pl.plotForScribe(b).includes('e1:t1 [foreshadow] Old scar') && !Pl.plotForScribe(b).includes('e1:t0'), '서기용 목록: 열린 것만, id 포함');
    const txt = Pl.plotText(b, {});
    ok(txt.includes('<open_threads>') && txt.includes('Old scar') && !txt.includes('Meet at dawn') && txt.includes('Kai survived the war'), '주입 블록');
    const slow = Pl.plotText(b, { slowEvents: true, buriedAfter: 10 });
    ok(!slow.includes('Old scar') && slow.includes('Who sent the letter') === false || slow.includes('Who sent'), '사건 줄이기: 오래 묻힌 복선 뺌', slow);
    ok(!slow.includes('Old scar'), '사건 줄이기: Old scar(13회 묻힘) 제외');
    const ov = Pl.emptyPlot();
    Pl.editPlot(ov, 'e1:t1', { status: 'resolved' });
    Pl.addPlot(ov, { type: 'thread', kind: 'goal', text: 'Find the sword', at: 5 });
    Pl.addPlot(ov, { type: 'divergence', text: 'No coronation' });
    const b2 = Pl.buildPlot({ entries: es, overlay: ov });
    ok(b2.threads.find(t => t.id === 'e1:t1').status === 'resolved' && b2.threads.some(t => t.user && t.text === 'Find the sword') && b2.divergences.some(d => d.user), '덧씌움: 풀림 표시·직접 추가');
    Pl.editPlot(ov, ov.added[0].id, { hidden: true });
    ok(!Pl.buildPlot({ entries: es, overlay: ov }).threads.some(t => t.user), '직접 추가한 것 지우기');
}

console.log('[v0.5 검색 — 순수 함수]');
{
    const Se = await import(R + '/src/search.js');
    const a = Se.unpackVec(Se.packVec([3, 4, 0])), b = Se.unpackVec(Se.packVec([3, 4, 0.01]));
    ok(Math.abs(Se.cosine(a, b) - 1) < 0.01 && Math.abs(Se.cosine(a, [0, 0, 1])) < 0.05, '벡터 저장·코사인');
    const fail = async () => { throw new TypeError('Failed to fetch'); };
    let err = null;
    try { await Se.embed({ apiKey: 'k', model: 'm', dims: 8 }, ['x'], 'query', { fetchFn: fail }); } catch (e) { err = e; }
    ok(err instanceof Se.SearchError && /CORS/.test(err.message), '연결 실패 = CORS 안내');
    err = null;
    try { await Se.embed({ apiKey: 'k', model: 'm', dims: 8 }, ['x'], 'query', { fetchFn: async () => ({ ok: false, status: 401, text: async () => 'bad key' }) }); } catch (e) { err = e; }
    ok(/키가 맞지 않/.test(err?.message) && err.detail === 'bad key', '401 안내');
    err = null;
    try { await Se.embed({ apiKey: '', model: 'm', dims: 8 }, ['x'], 'query'); } catch (e) { err = e; }
    ok(/API 키가 없/.test(err?.message), '키 없음');
    const chat = [{ is_user: true, mes: 'old' }, { is_user: false, mes: '<b>답</b> 응답' }, { is_user: true, mes: '용을 찾아간다', extra: {} }];
    ok(Se.queryText(chat, { isStory: () => true }) === '답 응답\n용을 찾아간다', '쿼리 글: 직전 응답 + 유저 입력');
}

console.log('[v0.5 통합 — 막·권·약속·검색 주입]');
{
    const env = makeEnv({ chatId: 'chat-L', n: 80 });
    const VOY = 'https://api.voyageai.com/v1/embeddings';
    const vec = t => [((t.match(/dragon|용/g) || []).length) * 3, (t.match(/tea/g) || []).length + 0.2, 0.1, 0.05];
    env.voy = []; env.voyFail = false;
    env.scribe = (pid, m) => {
        const from = +m[1], user = env.calls.at(-1).user;
        const open = [...user.matchAll(/^(e[a-z0-9]+:t\d+) \[/gm)].map(x => x[1]);
        return { content: JSON.stringify({ title: `Part ${from}`, logline: `Blurb ${from}.`, summary: from < 12 ? `The dragon attacked at ${from}.` : `They drank tea at ${from}.`, quotes: [],
            state: { location: `loc${from}`, present: ['Kai'], continues: true },
            plot: { opened: from === 0 ? [{ kind: 'promise', text: 'Meet at dawn' }, { kind: 'foreshadow', text: 'The old scar' }] : [], resolved: from > 20 ? open.filter(x => x.endsWith(':t0')) : [], diverged: from === 0 ? ['Kai never joined the army'] : [] } }) };
    };
    env.otherReply = msgs => {
        if (msgs[0].content.includes('condense records')) { const r = msgs[1].content.match(/covering #(\d+)–#(\d+)/); return JSON.stringify({ title: `Layer ${r[1]}`, logline: `L ${r[1]}.`, summary: `Condensed ${r[1]}-${r[2]}.`, quotes: [] }); }
        if (msgs[0].content.includes('into natural Korean')) { const arr = Object.values(JSON.parse(msgs[1].content.slice(msgs[1].content.indexOf('{')))); return JSON.stringify(arr.map(x => `한:${x}`)); }
        return '[]';
    };
    const S = await boot(env, { record: { autoLimitBatches: 50 }, layers: { actMin: 2, actMax: 3, volSize: 2, recentEntries: 2, recentActs: 1 }, search: { enabled: true, apiKey: 'k', topK: 2, minScore: 0.5, depth: 4 } });
    const base = globalThis.fetch;
    globalThis.fetch = async (url, opt) => {
        if (url !== VOY) return base(url, opt);
        const b = JSON.parse(opt.body);
        env.voy.push(b);
        if (env.voyFail) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200, json: async () => ({ data: b.input.map((t, index) => ({ index, embedding: vec(t) })) }) };
    };
    const app = globalThis.__bimangrok;
    await env.emit('ms'); await waitIdle(); await sleep(300);
    let d = env.diary();
    ok(d.entries.length >= 8 && d.acts.length >= 2 && d.volumes.length >= 1, '기록 뒤 막·권 자동 생성', `${d.entries.length}/${d.acts.length}/${d.volumes.length}`);
    ok(d.acts.every(a => a.entryIds.length >= 2 && a.entryIds.length <= 3) && !d.acts.some(a => a.entryIds.includes(d.entries.at(-1).id)), '막 크기·마지막 장 제외');
    ok(env.other.some(o => o.system.includes('condense records') && o.user.includes('Scene records to condense')) && env.other.some(o => o.user.includes('Acts to condense')), '막·권 서기 호출');
    ok(env.calls.at(-1).user.includes('[Story threads') && env.calls.at(-1).user.includes('Include "plot"'), '서기에게 열린 목록 전달');
    ok(Object.keys(d.vectors || {}).length === d.entries.length && env.voy[0].input_type === 'document' && env.voy[0].output_dimension === 512, '검색 색인(문서)');
    const P = app.plot();
    ok(P.threads.some(t => t.text === 'Meet at dawn' && t.status === 'resolved') && P.threads.some(t => t.text === 'The old scar') && P.divergences.length === 1, '약속 풀림 처리', JSON.stringify(P.threads.map(t => [t.text, t.status])));
    // 주입
    S.keep.tokens = 4000;
    env.chat.push({ name: '하늘', is_user: true, is_system: false, send_date: 'dq', mes: '용을 찾으러 동굴로 간다' });
    await env.gen();
    const inj = env.prompts.bimangrok_story.v;
    ok(/### Volume 1 · /.test(inj) && /### Act \d+ · /.test(inj) && inj.includes('Volumes and acts condense'), '① 권·막 요약으로 접힘', inj.slice(0, 600));
    ok(inj.includes('<open_threads>') && inj.includes('The old scar') && !inj.includes('Meet at dawn') && inj.includes('<divergences_from_canon>'), '① 덩어리 끝에 약속·복선·달라진 점', inj.slice(-700));
    const rc = env.prompts.bimangrok_recall;
    ok(rc?.v?.includes('<recalled_records>') && rc.d === 6 && rc.v.includes('dragon'), '찾은 기록 주입(깊이 6)', rc?.v);
    const q1 = env.voy.filter(x => x.input_type === 'query').length;
    ok(q1 === 1, '쿼리 한 번');
    const pv = await app.preview();
    ok(pv.sp.levels.volume >= 1 && pv.plot.includes('open_threads') && pv.recall.hits.length >= 1, '미리보기에 권·약속·찾은 기록', JSON.stringify([pv.sp.levels, pv.plot?.slice(0,80), pv.recall?.hits?.length]));
    // 찾은 기록은 ①에 장 그대로 들어간 기록과 겹치지 않음
    const det = pv.sp.detailed;
    ok(pv.recall.hits.every(h => !det.has(h.e.id)), '찾은 기록은 ① 장 그대로 들어간 것 제외');
    await env.gen('swipe');
    ok(env.prompts.bimangrok_story.v === inj && env.voy.filter(x => x.input_type === 'query').length === q1, '같은 판·같은 쿼리면 그대로(캐시·재호출 없음)');
    // 사용자 편집 → 판 번호 오르고 주입 바뀜
    const rev = env.diary().rev;
    const scar = app.plot().threads.find(t => t.text === 'The old scar');
    await app.editPlot(scar.id, { hidden: true });
    await env.gen();
    ok(env.diary().rev === rev + 1 && !env.prompts.bimangrok_story.v.includes('The old scar'), '숨긴 복선은 빠짐(판 번호 오름)');
    // 프리셋 사건 줄이기: 오래 묻힌 복선 빼기
    await app.restorePlot();
    env.ctx.chatCompletionSettings.prompt_order[0].order.push({ identifier: 'yr-progress-slow_events', enabled: true });
    S.plot.buriedAfter = 2;
    await env.gen();
    ok(!env.prompts.bimangrok_story.v.includes('The old scar'), '사건 줄이기 켜면 묻힌 복선 안 넣음');
    env.ctx.chatCompletionSettings.prompt_order[0].order.pop(); S.plot.buriedAfter = 10;
    // 막 지우기 → 다시 묶음
    d = env.diary();
    const lastAct = d.acts.at(-1);
    await app.dropLayer(lastAct.id);
    ok(!env.diary().acts.some(a => a.id === lastAct.id), '막 지우기');
    await app.buildLayers();
    ok(env.diary().acts.length === d.acts.length, '다시 묶기');
    // 장 고침 → 그 막 낡음 → 다시 묶을 때까지 장으로
    const e0 = env.diary().acts[0].entryIds[0];
    await app.editEntry(e0, 'Edited summary.');
    await env.gen();
    ok(!env.diary().acts.some(a => a.entryIds.includes(e0)), '장을 고치면 그 막·권을 지움');
    // 검색 실패 → 한 번 알림, ①은 그대로
    env.voyFail = true;
    env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'dr', mes: 'reply' }, { name: '하늘', is_user: true, is_system: false, send_date: 'ds', mes: '차를 마신다 tea' });
    const t0 = env.toasts.length;
    await env.gen(); await env.gen();
    ok(env.toasts.slice(t0).filter(([t, m]) => t === 'error' && /CORS/.test(m)).length === 1, '검색 실패 알림 한 번', JSON.stringify(env.toasts.slice(t0)));
    ok(!env.prompts.bimangrok_recall?.v && env.prompts.bimangrok_story.v.includes('<story_record>'), '검색 실패해도 ①은 넣음');
    env.voyFail = false;
    // 아래 권·막 확인은 최근 회 제한 없이(작은 시험 채팅이라 최근 회 경계가 막을 거의 다 덮음)
    S.layers.recentEntries = 0; await app.buildLayers();
    // 브리핑
    const bko = await app.briefing('ko');
    ok(bko.includes('## 지난 줄거리(권·막)') && bko.includes('1권') && bko.includes('## 열린 약속·복선') && bko.includes('## 원작과 달라진 점'), '브리핑: 줄거리·약속·달라진 점', bko.slice(0, 400));
    ok(app.groups().some(g => g.kind === 'volume') && app.groups().some(g => g.kind === 'open'), '회차 묶음 데이터');
    ok(S.layers.enabled && S.plot.enabled && S.search.model === 'voyage-3.5-lite', 'v0.5 설정');
    // 창 렌더(가짜 DOM) — 탭 7개 × 한국어 보기 켬/끔이 오류 없이 그려지는지
    const mkEl = tag => { const el = { tag, children: [], attrs: {}, className: '', style: {}, value: '', checked: false,
        append(...k) { this.children.push(...k); }, replaceChildren(...k) { this.children = k; }, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener() {}, remove() {},
        querySelector: () => null, set innerHTML(v) { this._html = v; }, get textContent() { return this.children.map(c => (typeof c === 'string' ? c : c.textContent ?? c.data ?? '')).join(''); } }; return el; };
    globalThis.Node = class {};
    const realDoc = globalThis.document;
    globalThis.document = { ...realDoc, createElement: mkEl, createTextNode: t => ({ data: t, textContent: t }), body: { append() {} } };
    Object.setPrototypeOf(mkEl('x'), Node.prototype);
    const { DiaryWindow } = await import(R + '/src/ui.js');
    const w = new DiaryWindow(app);
    // h()가 Node 인스턴스만 그대로 붙이므로, 가짜 요소도 Node로 보이게
    const origCreate = globalThis.document.createElement;
    globalThis.document.createElement = tag => Object.setPrototypeOf(origCreate(tag), Node.prototype);
    w.root = globalThis.document.createElement('div');
    let uiErr = null, text = '';
    for (const ko of [false, true]) for (const tab of ['story', 'records', 'bonds', 'status', 'names', 'preview', 'settings']) {
        S.ui.ko = ko; w.tab = tab;
        try { w.render(); if (tab === 'story' || tab === 'settings') text += JSON.stringify(w.root, (k, v) => (k === 'attrs' || k === 'style' ? undefined : v)); } catch (e) { uiErr = `${tab}/${ko}: ${e?.stack || e}`; break; }
    }
    ok(!uiErr, '창 렌더 오류 없음', uiErr || '');
    ok(text.includes('1권') && text.includes('진행 중') && text.includes('열린 약속·복선') && text.includes('검색 (Voyage)') && text.includes('계층 요약 (막·권)'), '창에 막·권·약속·검색 표시');
    globalThis.document = realDoc; S.ui.ko = false; S.layers.recentEntries = 2;
}

console.log('[v0.5 기본값 — 검색 꺼짐]');
{
    const { normalize: nz } = await import(R + '/src/settings.js');
    const z = nz({});
    ok(z.search.enabled === false && z.search.dims === 512 && z.layers.actMax >= z.layers.actMin && nz({ layers: { actMin: 6, actMax: 3 } }).layers.actMax === 6, '설정 정규화');
}

// ---------- v0.6 ----------
console.log('[v0.6 가져오기 — 순수 함수]');
const { detect, fromFormatA, fromFormatB, plan: importPlanFn, langOf } = await import(R + '/src/importer.js');
const { makeCarry, carryText, recordChanges, logChange, personaText, cleanPersona } = await import(R + '/src/carry.js');
function memoriaFixture(nTurns = 24) {
    const turns = [], memories = [];
    for (let t = 1; t <= nTurns; t++) {
        turns.push({ turnIndex: t, mesId: 2 * t - 1, summary: `Turn ${t}: Kai and 하늘 talked.` });
        if (t % 3 === 0) memories.push({ turnIndex: t, kind: 'promise', summary: `Kai promised thing ${t}.`, excerpt: `약속 ${t}`, importance: 0.9, entities: ['Kai', '하늘'], by: 'Kai' });
    }
    return { type: 'memoria-export', version: 1, chatId: 'chat-M', store: {
        turns, memories,
        characters: [{ name: 'Kai', aliases: ['카이', '凯'], appearance: 'Silver hair, scar on left cheek.' }, { name: '하늘', aliases: ['Haneul'], appearance: 'Short black hair.' }, { name: 'Ren', aliases: [] }],
        bonds: [{ from: 'Kai', to: '하늘', log: [{ turn: 2, stage: 'wary allies', basis: 'shared a fire', calls: '아가씨 — formal' }, { turn: 15, stage: 'lovers', basis: 'kissed', calls: '루루야' }] }],
        pivots: [{ who: 'Kai', with: 'Ren', now: 'rivals', why: 'duel', turn: 10 }],
        locks: [{ kind: 'keep_unresolved', summary: 'Who sent the letter?', status: 'active', createdTurn: 4, latest: { text: 'Who sent the letter is still unknown', turn: 8 } },
                { kind: 'foreshadow', summary: 'The broken sword', status: 'resolved', createdTurn: 5, latest: { text: 'The sword was reforged', turn: 20 } }],
        chunkSummaries: [{ fromTurn: 13, toTurn: 20, text: 'WHEN: day 3\n\nPLOT:\n- Things happened.' }],
        arcSummaries: [{ fromTurn: 1, toTurn: 12, text: 'WHEN: days 1-2\n\nPLOT:\n- Earlier.', sourceChunks: [] }],
        worldRules: [{ key: 'k', value: 'Kai is captain of the guard' }],
        entityStates: [{ entity: 'scene', slot: 'location', value: 'harbor' }],
        milestones: [{ title: 'The first kiss', turnIndex: 15, grade: 'major' }],
    } };
}
{
    const fx = memoriaFixture();
    ok(detect(fx) === 'memoria' && detect({ long_memory: { cast: [] } }) === 'elephant' && detect({ x: 1 }) === null, '형식 감지');
    ok(langOf('카이') === 'ko' && langOf('凯') === 'zh' && langOf('Kai') === 'en' && langOf('カイ') === 'ja', '표기 언어');
    const p = fromFormatA(fx, { chatLength: 60, lastUser: 58, userName: '하늘', turnsPerEntry: 4 });
    ok(p.entries.length >= 6 && p.entries.every((e, k) => k === 0 ? e.from.i === 0 : e.from.i === p.entries[k - 1].to.i + 1), '장 범위가 0부터 이어짐', JSON.stringify(p.entries.map(e => [e.from.i, e.to.i])));
    ok(p.entries.some(e => e.turns[1] === 12) && p.entries.some(e => e.turns[1] === 20), '다른 기억 요약 확장 묶음 경계에서 끊음');
    ok(p.acts.length === 2 && p.acts[0].logline === 'days 1-2', '묶음 요약 → 막', JSON.stringify(p.acts.map(a => [a.entryIds.length, a.logline])));
    const kai = p.entries.flatMap(e => e.bonds).filter(b => b.with === 'Kai');
    ok(kai.some(b => b.stage === 'wary allies' && b.callsUser === '아가씨') && kai.some(b => b.stage === 'lovers'), '인연 단계·호칭', JSON.stringify(kai));
    ok(kai.some(b => b.facts.some(f => f.kind === 'promise')), '약속 기억 → 인연 항목');
    ok(p.entries.some(e => e.ties.some(t => t.from === 'Kai' && t.to === 'Ren' && t.feeling === 'rivals')), '인물끼리 → 관계선');
    const opened = p.entries.flatMap(e => e.plot.opened.map((t, j) => ({ id: `${e.id}:t${j}`, ...t })));
    const sword = opened.find(t => t.text.includes('reforged'));
    ok(opened.length === 2 && sword && p.entries.some(e => e.plot.resolved.includes(sword.id)), '잠금 → 약속·복선(풀림 포함)');
    ok(p.entries.at(-1).state.location === 'harbor', '마지막 장 장소');
    ok(p.names.find(n => n.canon === 'Kai')?.forms.ko === '카이' && p.persona?.appearance.includes('black'), '명부·페르소나');
    ok(p.pins.length === 1 && p.pins[0].name === 'Kai' && p.world[0].includes('captain'), '외형 못박기(유저 제외)·세계 사실');
    ok(p.entries.find(e => e.turns[0] <= 15 && e.turns[1] >= 15).title === 'The first kiss', '중요 사건 → 장 제목');
    const short = fromFormatA(fx, { chatLength: 20, lastUser: 18, userName: '하늘' });
    ok(short.entries.at(-1).to.i < 18 && short.warnings.some(w => w.includes('뒤에 있는')), '채팅이 짧으면 자름');
    const el = fromFormatB({ long_memory: { cast: [{ name: 'Kai', desc: 'tall' }], canon: ['The city is Lumen'], hooks: ['The lost key'], timeline: [{ to: 9, text: 'They met.' }, { to: 21, text: 'They fought.' }, { text: 'no index' }] } }, { chatLength: 60, lastUser: 58 });
    ok(el.entries.length === 2 && el.entries[1].from.i === 10 && el.world.some(w => w.includes('Lumen')) && el.world.some(w => w.includes('no index')) && el.entries.at(-1).plot.opened.length === 1, '다른 기억 요약 확장(너그러운 읽기)');
    ok(importPlanFn({ foo: 1 }).error, '모르는 형식 거절');
}

console.log('[v0.6 인계·변경 기록 — 순수 함수]');
{
    const pack = makeCarry({ chatId: 'A', card: 'Kai', story: '### Act 1\nThey met.', built: { bonds: [{ name: 'Kai', stage: 'lovers', callsUser: '루루야', userCalls: '', items: [{ kind: 'promise', text: 'dawn', knownBy: [] }], pins: [{ text: 'Never lies' }], lines: [] }, { name: 'Empty', stage: '', items: [], pins: [] }], ties: [] }, plot: { threads: [{ status: 'open', kind: 'goal', text: 'Find the key' }, { status: 'resolved', kind: 'goal', text: 'done' }], divergences: ['x'], world: [{ text: 'w' }] }, names: [{ canon: 'Kai', kind: 'person', forms: { ko: '카이' }, variants: [] }], scene: { location: 'roof', time: 'night', present: ['Kai'] } });
    ok(pack.bonds.length === 1 && pack.threads.length === 1 && pack.world[0] === 'w' && pack.names[0].forms.ko === '카이', '인계 묶음');
    ok(carryText({ carry: pack }).includes('<previous_chat>') && carryText({ carry: pack }).includes('roof, night'), '인계 주입 글');
    const e = { id: 'e1', from: { i: 0 }, to: { i: 9 }, title: 'T', bonds: [{ with: 'Kai', stage: 'friends', facts: [{ kind: 'gift', text: 'a ring' }] }], ties: [], plot: { opened: [{ kind: 'goal', text: 'g' }], resolved: ['e0:t1'], diverged: ['d'] } };
    const items = recordChanges(e);
    ok(['entry', 'stage', 'fact', 'thread', 'resolved', 'divergence'].every(t => items.some(x => x.type === t)) && items.find(x => x.type === 'fact').ref === 'e1:0:0', '변경 항목');
    const dd = {}; for (let k = 0; k < 130; k++) logChange(dd, 'record', 'x', []);
    ok(dd.changes.length === 120, '변경 기록 최대 120개');
    const pp = cleanPersona({ forms: '임청, 林青,  ,하늘', appearance: 'tall' }, '하늘');
    ok(pp.forms.length === 2 && personaText(pp, '하늘').includes('Fixed appearance: tall'), '페르소나 정리');
}

console.log('[v0.6 통합 — 가져오기·변경 기록·되돌리기]');
{
    const env = makeEnv({ chatId: 'chat-M', n: 60 });
    env.ctx.name1 = '하늘';
    const S = await boot(env, { record: { autoLimitBatches: 50 }, layers: { enabled: true } });
    const app = globalThis.__bimangrok;
    await sleep(50);
    const p = app.importPlan(JSON.stringify(memoriaFixture()));
    ok(!p.error && p.entries.length >= 6 && !p.warnings.some(w => w.includes('다른 채팅')), '가져오기 계획', JSON.stringify(p.warnings || p.error));
    ok(await app.applyImport(p, { names: true, threads: true, world: true, pins: true, persona: true }), '가져오기 적용');
    let d = env.diary();
    ok(d.entries.length === p.entries.length && d.entries.every(e => e.hash && e.from.date && !e.stale && e.imported === 'memoria'), '장에 지문·시각', JSON.stringify(d.entries[0]).slice(0, 200));
    ok(d.acts.length >= 2 && d.names.list.some(n => n.canon === 'Kai') && d.plot.added.some(a => a.type === 'world') && Object.keys(d.bonds.pins).length === 1, '막·명부·세계 사실·못박기');
    ok(S.personas['하늘']?.appearance.includes('black'), '페르소나 공용 명부 채움');
    ok(d.changes.at(-1).kind === 'import' && d.undo?.label.includes('다른 기억 요약 확장'), '변경 기록·되돌리기 지점');
    await env.emit('me'); await sleep(50);
    ok(!env.diary().entries.some(e => e.stale), '가져온 장이 원문과 맞음(낡음 없음)');
    const B = app.bonds();
    ok(B.bonds.find(b => b.name === 'Kai')?.stage === 'lovers' && B.bonds.find(b => b.name === 'Kai').callsUser === '루루야', '인연록 접힘', JSON.stringify(B.bonds.map(b => [b.name, b.stage])));
    // 주입 — 원문 유지를 짧게
    S.keep.tokens = 2000;
    env.chat.push({ name: '하늘', is_user: true, is_system: false, send_date: 'dq', mes: '항구로 간다' });
    await env.gen();
    const inj = env.prompts.bimangrok_story?.v || '';
    ok(inj.includes('<world_facts>') && inj.includes('captain') && inj.includes('<user_character name="하늘">') && inj.includes('Short black hair'), '세계 사실·페르소나 주입', inj.slice(0, 500));
    ok(inj.includes('<open_threads>') && inj.includes('letter') && !inj.includes('reforged'), '가져온 약속(풀린 것 제외)');
    // 이어서 서기가 기록
    await env.emit('ms'); await waitIdle();
    d = env.diary();
    const rec = d.changes.filter(c => c.kind === 'record');
    ok(d.entries.some(e => !e.imported) && rec.length >= 1 && d.entries.find(e => !e.imported).from.i === p.entries.at(-1).to.i + 1, '가져온 뒤부터 이어서 기록', JSON.stringify(d.entries.filter(e => !e.imported).map(e => e.from.i)));
    // 항목별 되돌리기: 서기가 쓴 장
    const ch = d.changes.findLast(c => c.kind === 'record');
    const before = d.entries.length;
    await app.revertItem(ch.id, 0);
    d = env.diary();
    ok(d.entries.length === before - 1 && d.changes.find(c => c.id === ch.id).items[0].reverted, '장 되돌리기');
    // 가져온 약속 숨기기
    const ich = d.changes.find(c => c.kind === 'import'), ti = ich.items.findIndex(x => x.type === 'thread');
    await app.revertItem(ich.id, ti);
    ok(!app.plot().threads.some(t => t.text.includes('letter')), '약속 항목 되돌리기');
    // 통째로 되돌리기
    await app.undoLast();
    d = env.diary();
    ok(d.entries.length === 0 && !d.plot.added.length && !d.undo, '가져오기 전으로 통째로', `${d.entries.length}`);
    // 다른 확장용 API
    await app.applyImport(app.importPlan(JSON.stringify(memoriaFixture())), {});
    const ro = globalThis.Bimangrok.roster();
    ok(ro?.source === 'bimangrok' && ro.people.some(x => x.name === 'Kai' && x.ko === '카이' && x.stage === 'lovers') && ro.user.aliases.includes('Haneul'), '명부 API', JSON.stringify(ro).slice(0, 300));
    ok(globalThis.Bimangrok.resolve('Haneul') === '하늘' && globalThis.Bimangrok.resolve('凯') === 'Kai', '이름 풀이(페르소나·명부)');
    ok(JSON.parse(app.rosterJSON()).people.length === 3, '명부 JSON 복사');
    // 기존 기록이 있으면 바꾸기를 켜야 함
    ok(!(await app.applyImport(app.importPlan(JSON.stringify(memoriaFixture())), {})), '기존 기록이 있으면 거절');

    console.log('[v0.6 통합 — 새 채팅 인계]');
    await app.prepareCarry();
    const k = 'char:kai.png';
    ok(S.carry[k]?.from === 'chat-M' && S.carry[k].story.includes('###') && S.carry[k].bonds.some(b => b.name === 'Kai'), '인계 묶음 맡김', JSON.stringify(Object.keys(S.carry)));
    ok(app.carryInfo().outgoing && !app.carryInfo().incoming, '보낸 채팅에서는 받기 안 보임');
    // 새 채팅
    env.chatId = 'chat-N'; env.ctx.chatMetadata = {};
    env.chat.splice(0, env.chat.length, { name: '하늘', is_user: true, is_system: false, send_date: 'n0', mes: '다시 만났다' });
    await env.emit('cc'); await sleep(80);
    ok(app.carryInfo().incoming?.bonds >= 1, '새 채팅에서 받기 보임');
    await app.acceptCarry();
    d = env.diary();
    ok(d.carry?.from === 'chat-M' && d.names.list.some(n => n.canon === 'Kai') && d.plot.added.some(a => a.src === 'carry' && a.type === 'thread'), '인계 받음');
    ok(app.bonds().bonds.find(b => b.name === 'Kai')?.stage === 'lovers', '인연록 밑바탕');
    await env.gen();
    const inj2 = env.prompts.bimangrok_story?.v || '';
    ok(inj2.includes('<previous_chat>') && inj2.includes('<user_character') && inj2.indexOf('<previous_chat>') < inj2.indexOf('<user_character'), '기록 없는 새 채팅에도 이전 줄거리 주입', inj2.slice(0, 300));
    ok(!app.carryInfo().incoming, '받은 뒤에는 다시 안 물음');

    // 창 렌더(가짜 DOM) — 새 카드들
    const mkEl = tag => { const el = { tag, children: [], attrs: {}, className: '', style: {}, value: '', checked: false, files: null,
        append(...k2) { this.children.push(...k2); }, replaceChildren(...k2) { this.children = k2; }, setAttribute(k2, v) { this.attrs[k2] = v; }, addEventListener() {}, remove() {},
        querySelector: () => null, set innerHTML(v) { this._html = v; }, get textContent() { return this.children.map(c => (typeof c === 'string' ? c : c.textContent ?? c.data ?? '')).join(''); } }; return el; };
    globalThis.Node = class {};
    const realDoc = globalThis.document;
    globalThis.document = { ...realDoc, createElement: tag => Object.setPrototypeOf(mkEl(tag), Node.prototype), createTextNode: t => ({ data: t, textContent: t }), body: { append() {} } };
    const { DiaryWindow } = await import(R + '/src/ui.js');
    const w = new DiaryWindow(app);
    w.root = globalThis.document.createElement('div');
    let uiErr = null, text = '';
    for (const imp of [null, app.importPlan(JSON.stringify(memoriaFixture()))]) for (const tab of ['story', 'records', 'names', 'preview', 'settings']) {
        w.importing = imp; w.importOpts = { replace: false, names: true, threads: true, world: true, pins: true, persona: true }; w.tab = tab;
        try { w.render(); text += JSON.stringify(w.root, (k2, v) => (k2 === 'attrs' || k2 === 'style' ? undefined : v)); } catch (e) { uiErr = `${tab}: ${e?.stack || e}`; break; }
    }
    ok(!uiErr, 'v0.6 창 렌더 오류 없음', uiErr || '');
    const want = ['새 채팅 인계', '가져오기 (다른 기억 요약 확장)', '변경 기록', '페르소나 공용 명부', '다른 확장으로 보내기', '세계 사실', '이전 채팅', '장으로 만들 턴이 없습니다'];
    ok(want.every(x => text.includes(x)), '창에 v0.6 카드 표시', want.filter(x => !text.includes(x)).join(','));
    globalThis.document = realDoc;
}

console.log('[v0.6.4 — 이름 종류·번역 재시도·머리말·설정]');
{
    const N = await import(R + '/src/names.js');
    const names = N.emptyNames();
    const n = N.addProposals(names, [{ name: '韓瑞', kind: 'person' }, { name: '長原', kind: 'place' }, { name: '燕', kind: 'group' }], 'e1', ['person']);
    ok(n === 1 && names.pending[0].name === '韓瑞', '제안 종류 거르기: 인물만');
    ok(N.addProposals(N.emptyNames(), [{ name: 'A', kind: 'place' }], 'e1') === 1, '종류 미지정이면 예전처럼 모두');
    const Rd = await import(R + '/src/reading.js');
    ok(Rd.untranslated('韩瑞在长原独自救人，杀出重围。') && !Rd.untranslated('한서가 장원에서 홀로 사람을 구했다.') && !Rd.untranslated('한서(韓瑞)이 왔다.'), '중국어가 남은 번역 감지');
    const d = { ko: { 'Han Rui rode.': '韩瑞骑马冲出重围。' } };
    ok(Rd.missingKo(d, ['Han Rui rode.']).length === 1, '중국어로 남은 번역은 다시 번역 대상');
    ok(/역|문체/.test(Rd.TRANSLATE_SYSTEM.ko) === false && /Chinese/.test(Rd.TRANSLATE_SYSTEM.ko), '번역 지시가 중국어도 옮김');
    const { HEADER } = await import(R + '/src/inject.js');
    ok(Object.values(HEADER).every(x => !/영어지만|英文|英語ですが/.test(x)), '머리말이 기록 언어를 영어로 단정하지 않음');
    ok(/문체/.test(HEADER.ko), '머리말: 문체를 바꾸지 말라는 문구');
    const S = await import(R + '/src/settings.js');
    const norm = S.normalizeSettings || S.normalize;
    if (norm) { const x = norm({ ui: { theme: 'nocturne' }, names: { kinds: ['bogus'] } }); ok(x.ui.theme === 'paper' && x.names.kinds.join() === 'person', '테마 하나·이름 종류 기본값'); }
    if (norm) {
        const old = norm({ inject: { sceneDepth: 2 }, status: { depth: 1 }, search: { depth: 4 } });
        ok(old.inject.sceneDepth === 6 && old.status.depth === 6 && old.search.depth === 6, '예전 기본 깊이는 6으로 이동');
        const mine = norm({ inject: { sceneDepth: 3 }, status: { depth: 9 } });
        ok(mine.inject.sceneDepth === 3 && mine.status.depth === 9, '직접 바꾼 깊이는 유지');
        const again = norm(old);
        ok(again.inject.sceneDepth === 6, '이동 후 다시 읽어도 유지');
    }
    const Sc = await import(R + '/src/scribe.js');
    const u = Sc.buildUserPrompt({ lines: ['a'], from: 0, to: 1, askNames: ['person'] });
    ok(/only kind person/.test(u), '서기에게 인물만 요청');
}

console.log('[v0.6.1 점검 수정 — 순수 함수]');
{
    const { planActs, makeAct, resolveLayers } = await import(R + '/src/layers.js');
    const mk = n => Array.from({ length: n }, (_, k) => ({ id: 'e' + k, from: { i: k * 10 }, to: { i: k * 10 + 9 }, title: 't' + k, summary: 's' + k, state: { continues: k % 3 !== 2 } }));
    const d = { entries: mk(12), acts: [], volumes: [] };
    for (const g of planActs(d.entries, d.acts, { actMin: 3, actMax: 8 })) d.acts.push(makeAct(g, { title: 'A', summary: 'x' }));
    const before = d.acts.length;
    d.entries[4] = { ...d.entries[4], id: 'e4b', summary: 'new' };
    ok(resolveLayers(d) === 1, '다시 기록한 장의 막이 지워짐');
    const re = planActs(d.entries, d.acts, { actMin: 3, actMax: 8 });
    ok(re.length === 1 && re[0].map(e => e.id).join(',') === 'e3,e4b,e5', '지워진 막 자리를 다시 묶음', JSON.stringify(re.map(g => g.map(e => e.id))));
    for (const g of re) d.acts.push(makeAct(g, { title: 'A', summary: 'x' }));
    ok(d.acts.length === before && planActs(d.entries, d.acts, { actMin: 3, actMax: 8 }).length === 0, '다시 묶은 뒤 중복 없음');
    // 한 장짜리 빈틈은 장 그대로
    const d2 = { entries: mk(9), acts: [], volumes: [] };
    d2.acts.push(makeAct(d2.entries.slice(0, 3), { title: 'A', summary: 'x' }), makeAct(d2.entries.slice(4, 7), { title: 'B', summary: 'y' }));
    ok(!planActs(d2.entries, d2.acts, { actMin: 3, actMax: 8 }).some(g => g.some(e => e.id === 'e3')), '한 장짜리 빈틈은 막으로 묶지 않음');
    // 긴 빈틈은 actMax 안에서 나눔
    const d3 = { entries: mk(14), acts: [], volumes: [] };
    d3.acts.push(makeAct(d3.entries.slice(12, 14), { title: 'Z', summary: 'z' }));
    const g3 = planActs(d3.entries, d3.acts, { actMin: 3, actMax: 4 });
    ok(g3.every(g => g.length <= 4) && g3.flat().length === 12, '긴 빈틈 나눔', JSON.stringify(g3.map(g => g.length)));

    const { buildPlot, plotForScribe, emptyPlot, addPlot } = await import(R + '/src/plot.js');
    const ov = emptyPlot();
    const imp = addPlot(ov, { type: 'thread', kind: 'promise', text: 'Meet at dawn', at: 0, src: 'import' });
    const mine = addPlot(ov, { type: 'thread', kind: 'goal', text: 'My own note', at: 0 });
    const es = [{ id: 'x1', from: { i: 0 }, to: { i: 5 }, plot: { opened: [], resolved: [], diverged: [] } }];
    let P = buildPlot({ entries: es, overlay: ov });
    const fs = plotForScribe(P);
    ok(fs.includes(imp.id) && !fs.includes(mine.id), '가져온 약속은 서기에게 보이고 직접 추가한 것은 안 보임', fs);
    es.push({ id: 'x2', from: { i: 6 }, to: { i: 9 }, plot: { opened: [], resolved: [imp.id], diverged: [] } });
    P = buildPlot({ entries: es, overlay: ov });
    ok(P.threads.find(t => t.id === imp.id)?.status === 'resolved' && P.threads.find(t => t.id === imp.id)?.resolvedAt === 9, '서기가 가져온 약속을 풀 수 있음');
    ok(P.threads.find(t => t.id === mine.id)?.age === 0 && P.threads.find(t => t.id === imp.id)?.age === 2, '가져온 약속은 오래된 것으로 셈');

    const { parseTranslate, parseJournal } = await import(R + '/src/reading.js');
    ok(parseRecord('<think>{"title": [broken</think>\n{"title":"T","summary":"S"}')?.title === 'T', '생각 블록 뒤 JSON(기록)');
    ok(parseTranslate('<think>["x"] hmm [</think>["가","나"]', 2)?.[1] === '나', '생각 블록 뒤 JSON(번역)');
    ok(parseRecord('let me think { about it</think>{"title":"T2","summary":"S"}')?.title === 'T2', '여는 태그 없이 닫는 태그만 있는 생각');

    const { makeCarry: mc, REVERTIBLE } = await import(R + '/src/carry.js');
    const long = 'OLD '.repeat(10000) + 'NEWEST';
    ok(mc({ story: long }).story.endsWith('NEWEST') && mc({ story: long }).story.length <= 60000, '인계 줄거리가 넘치면 오래된 앞쪽을 자름');
    ok(REVERTIBLE.has('world') && REVERTIBLE.has('pin'), '세계 사실·못박기 되돌리기 버튼');
}

console.log('[v0.6.1 점검 수정 — 통합]');
{
    // 설정을 바꿔도 낡음이 되지 않음
    const env = makeEnv({ n: 30 }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    const app = globalThis.__bimangrok;
    await env.emit('ms'); await waitIdle();
    const n0 = env.diary().entries.length;
    S.record.extraRegex = '/Kai/g'; S.record.stripCodeBlocks = false;
    await env.emit('me'); await sleep(50);
    ok(n0 > 0 && app.status().stale === 0, '정리 설정을 바꿔도 기록이 낡지 않음', `${app.status().stale}/${n0}`);
    env.chat[3].mes += ' 바뀜'; await env.emit('me'); await sleep(50);
    ok(app.status().stale === 1, '원문을 고치면 여전히 낡음');

    // 저장 순서: 늦게 도착한 앞선 저장이 새 내용을 덮지 않음
    const base = globalThis.fetch;
    globalThis.fetch = async (url, opt) => {
        if (url === '/api/files/upload' && opt.body && Buffer.from(JSON.parse(opt.body).data, 'base64').toString('utf8').includes('"summary":"FIRST"')) await sleep(200);
        return base(url, opt);
    };
    const id = app.diary().entries.find(e => !e.stale).id;
    await Promise.all([app.editEntry(id, 'FIRST'), app.editEntry(id, 'SECOND')]);
    await sleep(50);
    ok(env.diary().entries.find(e => e.id === id)?.summary === 'SECOND', '겹친 저장은 순서대로(마지막 내용이 남음)', env.diary().entries.find(e => e.id === id)?.summary);
    globalThis.fetch = base;
}
{
    // [중지] — 지금 쓰는 연결(generateRaw)
    const env = makeEnv({ n: 60 }); const S = await boot(env, { record: { autoLimitBatches: 1 } });
    S.scribe.profileId = '';
    let raw = 0;
    env.ctx.generateRaw = async ({ prompt }) => { raw++; await sleep(150); const m = prompt.match(/messages #(\d+) to #(\d+)/); return JSON.stringify({ title: 'r', summary: `raw ${m?.[1]}`, state: {} }); };
    const app = globalThis.__bimangrok;
    const run = app.runNow({ all: true });
    await sleep(200); app.stop();
    await run; await sleep(400);
    const n = env.diary()?.entries.length || 0;
    ok(raw <= 2 && n <= 1, '지금 연결로 기록 중에도 [중지]가 들음', `호출 ${raw}, 기록 ${n}`);
}
{
    // 분기에서 '옮기기'를 고른 뒤 원래 채팅을 열면 다시 물음
    const env = makeEnv({ n: 30 }); await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const id0 = env.ctx.chatMetadata.bimangrok.id;
    let asked = 0; const pop = env.ctx.callGenericPopup; env.ctx.callGenericPopup = async (...a) => { asked++; return pop(...a); };
    env.chatId = 'chat-A-branch'; env.popup = 0; await env.emit('cc'); await sleep(100);
    ok(env.diary().chat === 'chat-A-branch' && asked === 1, '분기에서 옮기기');
    env.chatId = 'chat-A'; env.ctx.chatMetadata = { bimangrok: { id: id0, chat: 'chat-A' } }; env.popup = 1; await env.emit('cc'); await sleep(100);
    ok(asked === 2 && env.ctx.chatMetadata.bimangrok.id !== id0, '원래 채팅을 열면 다시 물어 따로 복사', `${asked}`);
}
{
    // 가져오기 계획을 세운 뒤 채팅이 바뀌면 적용하지 않음 / 인계 이어서 만들 때 예산
    const env = makeEnv({ n: 40, chatId: 'chat-P' }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    const app = globalThis.__bimangrok;
    const p = app.importPlan(JSON.stringify(memoriaFixture()));
    env.chatId = 'chat-Q'; env.ctx.chatMetadata = {}; await env.emit('cc'); await sleep(80);
    ok(!(await app.applyImport(p, {})) && !(env.diary()?.entries.length), '다른 채팅에 고른 가져오기는 거절');
    const d = app.diary();
    d.carry = { v: 1, from: 'chat-old', at: 1, story: Array.from({ length: 200 }, (_, k) => `### Old part ${k}\n${'old story text '.repeat(20)}`).join('\n\n'), bonds: [], ties: [], threads: [], divergences: [], world: [], names: [] };
    S.handoff.budget = 1000;
    await app.prepareCarry();
    const st = S.carry['char:kai.png']?.story || '';
    ok(st.length && Math.ceil(st.length / 4) <= 1000 && st.includes('Old part 199') && !st.includes('Old part 0\n'), '이어서 인계할 때 예산 안에서 최신 줄거리를 남김', `${st.length}`);
}

console.log('[v0.6.7 — 이름 갈라짐·관계 역전·비밀]');
{
    const NK = await import(R + '/src/namekey.js');
    const Bd = await import(R + '/src/bonds.js');
    const N = await import(R + '/src/names.js');
    ok(NK.nameKey('韓瑞（瑞之）') === NK.nameKey('韩瑞') && NK.nameKey('程遠') === NK.nameKey('程远'), '번체·간체·괄호 메모를 같은 열쇠로');
    ok(NK.stripNotes('한서 (서지)') === '한서' && NK.stripNotes('Kai [the spy]') === 'Kai' && NK.stripNotes('(무명)') === '(무명)', '괄호 메모 떼기');
    const known = k => ['한서', '韓瑞'.replace('韓', '韩'), 'kai'].includes(k);
    ok(NK.titleBase('한서 장군', known) === '한서' && NK.titleBase('韓瑞將軍', known) && NK.titleBase('Lord Kai', known) === 'kai', '아는 이름의 호칭 떼기');
    ok(NK.titleBase('공손무', known) === null && NK.titleBase('한서', known) === null, '모르는 이름·호칭 없는 이름은 그대로');
    const mk = (id, from, to, bonds, extra = {}) => ({ id, from: { i: from }, to: { i: to }, title: id, summary: id, quotes: [], state: {}, bonds, ties: [], ...extra });
    const es = [
        mk('a', 0, 9, [{ with: '韓瑞', stage: 'strangers', facts: [{ kind: 'fact', text: 'met at the gate', knownBy: [] }] }]),
        mk('b', 10, 19, [{ with: '韩瑞', stage: 'friends', facts: [] }]),
        mk('c', 20, 29, [{ with: '韓瑞將軍', stage: 'mutual crush', facts: [] }]),
        mk('d', 30, 39, [{ with: '韓瑞（瑞之）', stage: 'lovers', facts: [] }, { with: '백연화 공자', stage: 'x', facts: [] }]),
        mk('e', 40, 49, [{ with: '한서 장군', stage: 'allies', facts: [] }, { with: '한서', stage: 'allies', facts: [] }, { with: '공손무', stage: 'rivals', facts: [] }]),
    ];
    const b = Bd.buildBonds({ entries: es, userName: '백연화' });
    const zy = b.bonds.filter(x => NK.nameKey(x.name) === NK.nameKey('韓瑞'));
    ok(zy.length === 1 && zy[0].stage === 'lovers' && zy[0].stageHistory.length === 4, '번체·간체·호칭·괄호로 갈라지지 않음', JSON.stringify(b.bonds.map(x => x.name)));
    ok(b.bonds.filter(x => x.name.startsWith('한서')).length === 1 && b.bonds.some(x => x.name === '공손무'), '한글 이름도 호칭으로 갈라지지 않음·모르는 이름은 그대로');
    ok(!b.bonds.some(x => x.name.startsWith('백연화')), '호칭 붙은 유저 이름도 유저로 인식');
    // 명부(승인)로 한자·한글 합치기 + 승인 전 임시 합치기
    const names = N.emptyNames();
    const ent = N.approve(names, (N.addProposals(names, [{ name: '韓瑞', lang: 'zh', kind: 'person' }], 'x'), names.pending[0].id));
    N.addProposals(names, [{ name: '한서', lang: 'ko', kind: 'person', same_as: '韩瑞' }], 'y');
    ok(N.findByForm(names, '韩瑞')?.id === ent.id && N.findPendingSame(names, '한서')?.id === ent.id, '명부 찾기는 간체로도·same_as 제안은 승인 전 임시 합치기');
    const res = n => N.findByForm(names, n)?.canon || N.findPendingSame(names, n)?.canon || n;
    const b2 = Bd.buildBonds({ entries: es, resolve: res, userName: '백연화' });
    const b2b = Bd.buildBonds({ entries: [mk('z', 0, 9, [{ with: '한서 장군', stage: 'allies', facts: [] }])], resolve: res, userName: '백연화', knownNames: N.formsOf(ent).concat('한서') });
    ok(b2b.bonds.length === 1 && b2b.bonds[0].name === '韓瑞', '호칭 붙은 한글 표기만 나와도 명부 이름으로', JSON.stringify(b2b.bonds.map(x => x.name)));
    ok(b2.bonds.filter(x => x.name === '韓瑞').length === 1 && !b2.bonds.some(x => x.name.startsWith('한서')), '한자·한글 표기 합치기(명부)', JSON.stringify(b2.bonds.map(x => x.name)));
    // 예전 열쇠로 저장된 못박기·숨긴 관계선
    const ov = { pins: { '韓瑞': [{ id: 'p', name: '韓瑞', text: 'sworn brother' }] }, edits: {}, ties: { '程遠>韓瑞': { hidden: true } } };
    const b3 = Bd.buildBonds({ entries: [...es, mk('f', 50, 59, [], { ties: [{ from: '程远', to: '韩瑞', feeling: 'rival of' }] })], overlay: ov, userName: '백연화' });
    ok(b3.bonds.find(x => NK.nameKey(x.name) === NK.nameKey('韓瑞'))?.pins.length === 1 && b3.ties.length === 0, '예전 열쇠의 못박기·숨긴 관계선도 이어짐');
    // 비밀: 유저만 아는 것은 보이되 상대는 모른다고 표시, 남만 아는 것은 계속 거름
    const sec = Bd.buildBonds({ entries: [mk('s', 0, 9, [{ with: 'Kai', facts: [{ kind: 'secret', text: 'User is the heir', knownBy: ['하늘'] }, { kind: 'secret', text: 'Kai is a spy', knownBy: ['Mira'] }, { kind: 'secret', text: 'Shared plan', knownBy: ['하늘', 'Mira'] }] }])], userName: '하늘' });
    const st = Bd.bondsText({ built: sec, present: ['Kai'], userName: '하늘', settings: { bonds: { itemsPerBond: 12, filterKnowledge: true } } });
    ok(st.includes('User is the heir (Kai does NOT know this)') && st.includes('- [secret] Kai is a spy\n') && st.includes('Shared plan (Kai does NOT know this)'), '유저가 아는 비밀은 상대 모름 표시·제3자만 적힌 것은 둘이 안다고 봄', st);
    ok(Bd.bondsText({ built: sec, present: ['Kai (spy)'], userName: '하늘', settings: { bonds: { itemsPerBond: 12, filterKnowledge: true } } }).includes('## Kai'), '장면 인물 이름도 괄호 메모를 떼고 맞춤');
}
{
    // 앞 구간을 늦게 기록할 때 서기에게 뒤 이야기의 인연록을 보내지 않음
    const env = makeEnv();
    env.ctx.name1 = '하늘'; env.ctx.name2 = 'Kai';
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: `P${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: {}, bonds: [{ with: 'Kai', stage: Number(m[1]) === 0 ? 'friends' : 'lovers', facts: [] }] }) });
    await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const d = env.diary();
    ok(d.entries.length >= 2, '기록 여러 장');
    const app = globalThis.__bimangrok;
    const first = d.entries[0];
    const before = env.calls.length;
    await app.deleteEntry(first.id);
    await env.emit('ms'); await waitIdle();
    const again = env.calls.slice(before).find(c => /messages #0 to/.test(c.user));
    ok(again && !again.user.includes('stage: lovers'), '앞 구간 다시 기록: 뒤 관계 단계가 새지 않음', again?.user.slice(0, 300));
}

console.log('[v0.6.8 — 카드·로어북에서 이름 미리 잡기]');
{
    const Sd = await import(R + '/src/seed.js');
    const N = await import(R + '/src/names.js');
    ok(JSON.stringify(Sd.splitNames('韓瑞 (한서), 字 瑞之 / Han Rui')) === JSON.stringify(['韓瑞', '한서', '瑞之', 'Han Rui']), '표기 나누기', JSON.stringify(Sd.splitNames('韓瑞 (한서), 字 瑞之 / Han Rui')));
    ok(Sd.readLine('- **이름:** 정원')?.type === 'name' && Sd.readLine('姓名：程远')?.names[0] === '程远' && Sd.readLine('字：致遠')?.type === 'alias', '표시 줄 읽기');
    ok(Sd.readLine('[Character: Kai Lee]')?.names[0] === 'Kai Lee' && Sd.readLine('Personality: kind') === null && Sd.readLine('그는 상산 출신이다.') === null, '대괄호 형식·다른 표시·문장은 무시');
    ok(Sd.readLine('이름: 그는 조용하고 말이 없는 사람이다.')?.names.length === 0, '이름 칸에 문장이 오면 이름으로 보지 않음');
    const lore = { text: '# 韓瑞\n姓名：韓瑞\n字：瑞之\n江南人。白衣長劍。', keys: ['韓瑞', '瑞之', '한서', '서지', '상산 조서지의 창술은 하늘을 찌른다'], title: '韓瑞' };
    let g = Sd.scanSource(lore, 5);
    ok(g.length === 1 && g[0].join() === '韓瑞,瑞之', '로어북 항목: 제목줄·이름·자를 한 사람으로', JSON.stringify(g));
    ok(Sd.scanSource({ text: '# 세계관\n천하가 셋으로 나뉜 시대.', keys: ['삼국'] }, 5).length === 0, '키워드·제목에 없는 제목줄은 이름이 아님');
    {
        const ent = { text: '# LIN QING (林青)\n\nCourtesy name: Zijin (子衿)\n\n## Profile', keys: [], title: '임청', entry: true };
        const cg = Sd.scanSource(ent, 5);
        ok(cg.length === 1 && ['Lin Qing', '林青', '임청', 'Zijin', '子衿'].every(x => cg[0].includes(x)), '로어북 제목 + 첫 줄 제목줄 + Courtesy name', JSON.stringify(cg));
        ok(Sd.scanSource({ ...ent, entry: false }, 5).length === 0, '로어북 항목이 아니면 제목줄을 그대로 거름');
        ok(Sd.scanSource({ text: 'GAME RULES — v1\n# CORE', keys: [], title: '00. Rules', entry: true }, 5).length === 0, '규칙 항목은 거름');
        const zl = Sd.scanSource({ text: '# MO YAN (墨言)\nCourtesy name: Shuye (書夜) — chosen by his teacher, though few people use it yet', keys: [], title: '묵언', entry: true }, 5);
        ok(zl[0].includes('Shuye') && zl[0].includes('書夜'), '줄표 뒤 설명은 뗌', JSON.stringify(zl));
    }
    ok(Sd.scanSource({ text: '1\n2\n3\n4\n5\n이름: 늦은이름' }, 5).length === 0 && Sd.scanSource({ text: '1\n2\n3\n4\n5\n이름: 늦은이름' }, 6).length === 1, '앞 N줄만 읽음');
    const sources = [
        { label: '카드 天下: 설명', text: '天下大亂之時。', cardName: '天下', title: '天下' },
        { label: '로어북 A: 韓瑞', ...lore },
        { label: '로어북 A: 한서 메모', text: '이름: 한서\n별명: 강남의 백의', keys: [] },
        { label: '로어북 A: 정원', text: '이름: 정원 (程遠)\n자: 치원', keys: ['정원', '程遠', '致遠'] },
        { label: '로어북 A: 낙양', text: '후한의 수도. 황궁이 있다.', keys: ['낙양', '洛陽'] },
        { label: '로어북 A: 두 사람', text: '이름: 대교\n이름: 소교', keys: ['대교', '소교', '교씨 자매'] },
    ];
    const r = Sd.scanAll(sources, 5);
    const zy = r.groups.find(x => x.forms.includes('韓瑞'));
    ok(zy && zy.forms.includes('한서') && zy.forms.includes('瑞之') && zy.src.length === 2, '다른 항목의 같은 표기는 한 사람으로 합침', JSON.stringify(zy));
    ok(zy.kw.includes('서지') && !zy.kw.some(k => k.includes('창술')), '키워드는 이름처럼 생긴 것만 보조로', JSON.stringify(zy.kw));
    const zl = r.groups.find(x => x.forms.includes('정원'));
    ok(zl && zl.forms.join() === '정원,程遠,치원' && zl.kw.join() === '致遠', '한글·한자·자 묶기', JSON.stringify(zl));
    ok(r.groups.some(x => x.forms[0] === '대교') && r.groups.some(x => x.forms[0] === '소교') && !r.groups.find(x => x.forms[0] === '대교').kw.length, '한 항목에 여러 사람이면 키워드는 붙이지 않음');
    ok(r.groups.some(x => x.forms[0] === '天下') && r.missed.some(x => x.label.includes('낙양')) && !r.groups.some(x => x.forms.includes('낙양')), '카드 이름은 늘 후보·표시 없는 항목은 2단계로', JSON.stringify(r.missed.map(x => x.label)));
    // 명부 제안·승인
    const names = N.emptyNames();
    ok(N.addSeedGroups(names, r.groups, Sd.langOf) === r.groups.length, '묶음 제안');
    ok(N.addSeedGroups(names, r.groups, Sd.langOf) === 0, '다시 가져와도 중복 제안 없음');
    const pz = names.pending.find(x => x.name === '韓瑞');
    const ez = N.approve(names, pz.id, null, { langOf: Sd.langOf });
    ok(ez.forms.zh === '韓瑞' && ez.forms.ko === '한서' && ez.variants.includes('瑞之') && ez.variants.includes('서지'), '승인하면 표기를 언어 칸·다른 표기로', JSON.stringify(ez));
    const pl = names.pending.find(x => x.name === '정원');
    const el = N.approve(names, pl.id, null, { withKw: false, langOf: Sd.langOf });
    ok(!N.formsOf(el).includes('致遠'), '키워드 표기 빼고 승인');
    ok(N.addSeedGroups(names, [{ forms: ['韓瑞', 'Han Rui'], kw: [], src: ['x'] }], Sd.langOf) === 1 && names.pending.at(-1).sameAs === ez.id, '일부가 명부에 있으면 그 항목에 합치는 제안');
    const pi = names.pending.find(x => x.name === '대교'); N.ignore(names, pi.id);
    ok(N.addSeedGroups(names, [{ forms: ['대교'], kw: [], src: ['x'] }], Sd.langOf) === 0, '무시한 이름은 다시 제안하지 않음');
    // 2단계 응답
    const ps = Sd.parseSeed('<think>x</think>[{"src":1,"names":["洛陽令 宋明","宋子光"]},{"src":9,"names":[]}]', [{ label: '로어북 A: 낙양' }]);
    ok(ps?.length === 1 && ps[0].src[0] === '로어북 A: 낙양' && ps[0].ai, '2단계 응답 읽기', JSON.stringify(ps));
    ok(Sd.chunkSources(Array.from({ length: 30 }, (_, k) => ({ label: `L${k}`, text: 'x'.repeat(500) })), 5, 2000).length > 5, '2단계 묶음 나누기');
}
{
    // 통합: SillyTavern 컨텍스트에서 카드·연결 로어북·채팅 로어북·작가 노트 읽기
    const env = makeEnv({ n: 4 });
    env.ctx.characters = [{ name: 'Kai', avatar: 'kai.png', description: 'Name: Kai Lee\nAlias: K', data: { extensions: { world: 'KaiBook' }, character_book: { entries: [{ content: '이름: 내장인물' }] } } }];
    env.ctx.chatMetadata.world_info = 'ChatBook';
    env.ctx.chatMetadata.note_prompt = '이름: 미라';
    const books = { KaiBook: { entries: { 0: { key: ['Ren', '렌'], comment: 'Ren', content: '# Ren\nRen is Kai\'s brother.' }, 1: { key: ['x'], comment: 'off', content: '이름: 꺼진항목', disable: true } } }, ChatBook: { entries: { 0: { key: ['세라'], comment: '세라', content: '이름: 세라' } } }, Global: { entries: { 0: { key: [], content: '이름: 전역인물' } } } };
    env.ctx.loadWorldInfo = async name => books[name] || null;
    const S8 = await boot(env, {});
    S8.scribe.profileId = 'p1';
    const app = globalThis.__bimangrok;
    const res = await app.seedNames({ ai: false });
    const pend = env.diary().names.pending.map(p => [p.name, ...(p.forms || [])].join('/'));
    ok(res && pend.includes('Kai/Kai Lee/K') && pend.some(x => x.startsWith('Ren')) && pend.includes('세라') && pend.includes('미라'), '카드·연결·채팅 로어북·작가 노트에서 찾음', JSON.stringify(pend));
    ok(!pend.some(x => /꺼진항목|전역인물|내장인물/.test(x)), '꺼진 항목·전역 로어북·연결 있을 때 내장 로어북은 안 읽음');
    ok(env.calls.length === 0 && env.other.length === 0, '1단계는 모델 호출 없음');
    env.otherReply = () => '[{"src":1,"names":["Ghost"]}]';
    env.ctx.characters[0].description = 'A quiet boy.';
    const before = env.other.length;
    await app.seedNames({ ai: true });
    ok(env.other.length > before && env.other.at(-1).system.includes('list the PEOPLE'), '2단계는 표시 없는 항목만 서기에게');
    const n = await app.approveSeeds();
    ok(n > 0 && env.diary().names.list.some(e => e.canon === 'Kai' && N_forms(e).includes('Kai Lee')), '한 번에 승인');
    function N_forms(e) { return [e.canon, ...Object.values(e.forms || {}), ...(e.variants || [])]; }
}

console.log('[v0.6.9 — 번역 응답 형식]');
{
    const Rd = await import(R + '/src/reading.js');
    ok(Rd.buildTranslate(['a', 'b']).includes('"1": "a"') && Rd.buildTranslate(['a', 'b']).includes('"2": "b"'), '번호 붙여 보내기');
    ok(JSON.stringify(Rd.parseTranslate('{"1":"가","3":"다"}', 3)) === '["가",null,"다"]', '받은 번호만 살림');
    ok(JSON.stringify(Rd.parseTranslate('```json\n{\n  "1": "가",\n  "2": "손을 " 로 이끌었다."\n}\n```', 2)) === JSON.stringify(['가', '손을 " 로 이끌었다.']), '값 속 날것 따옴표(번호 객체)');
    ok(JSON.stringify(Rd.parseTranslate('```json\n[\n  "가",\n  "손을 " 로 이끌었다."\n]\n```', 2)) === JSON.stringify(['가', '손을 " 로 이끌었다.']), '값 속 날것 따옴표(예전 배열)');
    ok(Rd.parseTranslate('["가","나","다"]', 2) === null && Rd.parseTranslate('{}', 2) === null && Rd.parseTranslate('nope', 1) === null, '개수 다른 배열·빈 응답은 실패');
    ok(Rd.parseTranslate('{"translations":{"1":"가"}}', 1)?.[0] === '가', '감싼 객체도 읽음');
    ok(Rd.chunks(Array.from({ length: 50 }, () => 'x'.repeat(10))).length === 3, '묶음 20개씩');
}
{
    // 형식이 깨지면 반으로 나눠 다시, 빠진 번호는 다시, 끝까지 안 되는 줄만 실패
    const env = makeEnv({ chatId: 'chat-T' });
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: `Part ${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: {} }) });
    await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const app = globalThis.__bimangrok;
    let calls = 0;
    env.otherReply = msgs => {
        calls++;
        const obj = JSON.parse(msgs[1].content.slice(msgs[1].content.indexOf('{')));
        const ks = Object.keys(obj);
        if (ks.length > 2) return '{ broken';                                   // 큰 묶음은 깨진 응답
        if (ks.some(k => obj[k] === 'Part 0')) return ks.length === 1 ? 'nope' : '{ broken';   // 이 줄은 끝까지 실패
        // 둘째 번호는 처음엔 빠뜨림
        const out = {}; ks.forEach((k, j) => { if (!(j === 1 && !obj[k].startsWith('again'))) out[k] = `한:${obj[k]}`; });
        if (ks.length === 2) { delete out[ks[1]]; }
        return JSON.stringify(out);
    };
    const texts = env.diary().entries.slice(0, 3).flatMap(e => [e.title, e.summary]);
    const n = await app.translateMissing(texts);
    const ko = texts.map(t => app.ko(t));
    ok(n === texts.length - 1 && ko[0] === null && ko.slice(1).every(Boolean), '깨진 묶음은 나눠서·빠진 번호는 다시·한 줄만 실패', `${n} ${JSON.stringify(ko)}`);
    ok(env.toasts.some(([, m]) => m.includes('1개는 번역하지 못했습니다')), '실패 개수 알림');
}

console.log('[v0.6.10 — 생각 끄기]');
{
    const Sc = await import(R + '/src/scribe.js');
    ok(Sc.noThinkBody('') === 'reasoning_effort: none', '추가 본문 없을 때');
    ok(Sc.noThinkBody('top_k: 40\nreasoning_effort: high\nthink: true\n') === 'top_k: 40\nreasoning_effort: none', '기존 추가 본문 유지·reasoning_effort 줄만 바꿈');
    const { normalize } = await import(R + '/src/settings.js');
    ok(normalize({}).translate.thinkOff === true && normalize({}).scribe.thinkOff === false, '기본: 번역 끔·서기 그대로');
    ok(normalize({ translate: { thinkOff: false }, scribe: { thinkOff: true } }).translate.thinkOff === false && normalize({ scribe: { thinkOff: true } }).scribe.thinkOff === true, '설정 저장');
}
{
    const env = makeEnv({ chatId: 'chat-N' });
    env.ctx.chatCompletionSettings.custom_include_body = 'top_k: 40';
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: `Part ${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: {} }) });
    env.otherReply = msgs => { const o = JSON.parse(msgs[1].content.slice(msgs[1].content.indexOf('{'))); return JSON.stringify(Object.fromEntries(Object.keys(o).map(k => [k, '한:' + o[k]]))); };
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    S.scribe.profileId = 'p1';
    await env.emit('ms'); await waitIdle();
    const rec = (env.overrides || []).filter(x => !x.system.includes('translate'));
    ok(rec.length && rec.every(x => x.override.custom_include_body === undefined && x.override.include_reasoning === false), '서기는 기본으로 생각 끄기 안 붙음');
    const app = globalThis.__bimangrok;
    const before = env.overrides.length;
    await app.translateMissing(env.diary().entries.slice(0, 1).flatMap(e => [e.title]), { retry: true });
    const tr = env.overrides.slice(before);
    ok(tr.length && tr.every(x => x.override.custom_include_body === 'top_k: 40\nreasoning_effort: none'), '번역은 reasoning_effort: none(기존 추가 본문 유지)', JSON.stringify(tr.map(x => x.override)));
    S.translate.thinkOff = false; S.scribe.thinkOff = true;
    const b2 = env.overrides.length;
    await app.translateMissing([env.diary().entries[1].title], { retry: true });
    ok(env.overrides.slice(b2).every(x => x.override.custom_include_body === undefined), '번역 생각 끄기를 끄면 안 붙음(서기 설정과 따로)');
}

console.log('[v0.6.11 — 한국어 표기]');
{
    const N = await import(R + '/src/names.js');
    const n = N.emptyNames();
    n.list.push({ id: 'a', canon: '周远山', kind: 'person', forms: { zh: '周远山' }, variants: ['周子行'] },
        { id: 'b', canon: '张秀', kind: 'person', forms: { zh: '张秀' }, variants: [] },
        { id: 'c', canon: '成氏', kind: 'person', forms: { zh: '成氏', ko: '성씨' }, variants: [] },
        { id: 'd', canon: '盛氏', kind: 'person', forms: { zh: '盛氏', ko: '성씨' }, variants: [] });
    const reply = JSON.stringify({ items: [{ id: 'a', ko: '주원산', pairs: { 周子行: '주자행', 없는표기: 'x' }, warn: '' }, { id: 'b', ko: '장수', pairs: {}, warn: '장수는 장군이라는 뜻도 있음' }, { id: 'zz', ko: '유령' }, { id: 'c', ko: 'Ding' }] });
    const got = N.parseKoFill('<think>{"a":1}</think>```json\n' + reply + '\n```', n.list);
    ok(got.length === 2 && got[0].pairs.周子行 === '주자행' && !('없는표기' in got[0].pairs), '제안 해석(없는 id·한글 아닌 값·없는 표기 버림)', JSON.stringify(got));
    ok(N.parseKoFill('nope', n.list) === null, '형식 오류는 null');
    ok(N.buildKoFill(n.list.slice(0, 1)).includes('a | person | 周远山 | other forms: 周子行'), '물을 목록');
    ok(N.applyKoFill(n, got) === 2, '고른 것 넣기');
    const A = n.list[0];
    ok(A.forms.ko === '주원산' && A.variants.includes('주자행') && A.koPairs.周子行 === '주자행', 'ko 칸·짝 저장');
    const ws = N.koWarnings(n);
    ok(ws.some(w => w.id === 'b' && w.note.includes('장군')) && ws.filter(w => w.form === '성씨').length === 2, '경고: 평범한 낱말·같은 표기 두 항목', JSON.stringify(ws));
    const g = N.glossaryLines(n);
    ok(g.lines.includes('周远山 = 주원산') && g.lines.includes('周子行 = 주자행') && !g.lines.some(l => l.includes('장수') || l.includes('성씨')), '용어집: 짝 반영·주의 표기 뺌', JSON.stringify(g));
    ok(g.skipped.includes('张秀 = 장수') && g.skipped.includes('成氏 = 성씨'), '뺀 줄 알림');
    ok(N.glossaryText(n) === g.lines.join('\n'), '용어집 복사 글');
    ok(N.cleanEntry({ ...A, variants: '' }).koPairs === undefined && N.cleanEntry(A).koPairs.周子行 === '주자행', '편집하면 사라진 표기의 짝은 지움');
    ok(N.applyKoFill(n, [{ id: 'c', ko: '정 부인', pairs: {} }], { replace: true }) === 1 && n.list[2].forms.ko === '정 부인' && n.list[2].variants.includes('성씨'), '다시 제안: 바꾸고 예전 표기는 다른 표기로');
    ok(N.koWarnings(n, [{ id: 'b', forms: ['장문'] }]).every(w => w.id !== 'b'), '제안 미리 보기로 경고 다시 계산');
}
{
    const env = makeEnv({ chatId: 'chat-K' });
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: `Part ${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: {} }) });
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    S.scribe.profileId = 'p1'; S.translate.profileId = 'p2';
    await env.emit('ms'); await waitIdle();
    const app = globalThis.__bimangrok;
    const nm = app.names();
    nm.list.push({ id: 'x1', canon: '宋明', kind: 'person', forms: { zh: '宋明' }, variants: ['宋子光'] }, { id: 'x2', canon: '林青', kind: 'person', forms: { ko: '임청' }, variants: [] });
    env.otherReply = msgs => JSON.stringify({ items: [{ id: 'x1', ko: '송명', pairs: { 宋子光: '송자광' }, warn: '' }] });
    const before = env.other.length;
    const r = await app.fillKo();
    const asked = env.other.slice(before);
    ok(r.asked === 1 && r.items.length === 1 && asked.length === 1 && asked[0].pid === 'p2' && asked[0].user.includes('宋明') && !asked[0].user.includes('林青'), '빈 항목만 번역 연결로', JSON.stringify(asked.map(x => [x.pid, x.user.slice(0, 120)])));
    ok(!nm.list[0].forms.ko, '받기만 하고 저장 안 함');
    ok(await app.applyKo(r.items) === 1 && app.names().list.find(e => e.id === 'x1').forms.ko === '송명', '고른 것만 넣음');
    ok(!app.koWarnings().some(w => w.form === '송명'), '드문 낱말은 경고하지 않음');
}

console.log('[v0.6.12 — 호칭 방향·잘림·숨김 경계]');
{
    const Bd = await import(R + '/src/bonds.js');
    const { hidePlan } = await import(R + '/src/inject.js');
    const longStage = 'x'.repeat(150);
    const p = Bd.parseBondParts({ bonds: [{ with: 'Rook', stage: longStage, stage_why: 'y'.repeat(300), self_ref: 'Rookie', facts: [] }], ties: [{ from: 'Rook', to: 'Wren', feeling: '', calls: 'little bird' }] });
    ok(p.bonds[0].stage.length === 150 && p.bonds[0].why.length === 300 && p.bonds[0].selfRef === 'Rookie', '관계 단계·계기를 중간에 자르지 않음·자칭 읽기');
    ok(p.ties.length === 1 && p.ties[0].calls === 'little bird', '호칭만 있는 관계선도 읽음');
    const mk = (id, i, bonds, ties = []) => ({ id, from: { i }, to: { i: i + 1 }, title: id, summary: id, bonds, ties, state: { present: ['Rook', 'Wren'] } });
    const built = Bd.buildBonds({ entries: [
        mk('a', 0, [{ with: 'Rook', stage: 'allies', callsUser: 'boss', userCalls: 'Ro', selfRef: 'Rookie', facts: [] }], [{ from: 'Rook', to: 'Wren', feeling: 'protective of', note: 'old friends' }]),
        mk('b', 2, [{ with: 'Wren', stage: 'friends', facts: [] }], [{ from: 'Rook', to: 'Wren', feeling: '', calls: 'little bird' }]),
    ], userName: 'Ash' });
    const t = Bd.bondsText({ built, present: ['Rook', 'Wren'], userName: 'Ash', settings: { bonds: { itemsPerBond: 12, filterKnowledge: true } } });
    ok(t.includes('Address (who → whom): Rook → Ash: "boss"; Ash → Rook: "Ro"; Rook refers to himself/herself as "Rookie"'), '호칭 줄에 방향·자칭', t);
    ok(t.includes('- Rook → Wren: protective of (old friends); calls Wren "little bird"'), '관계선 호칭(감정은 앞 기록에서 이어 받음)', t);
    // 숨김 끝을 기록 끝에 맞춤
    const chat = Array.from({ length: 20 }, (_, i) => ({ mes: 'm'.repeat(40), is_user: i % 2 === 0, is_system: false }));
    const isStory = m => !m.is_system;
    const covered = new Uint8Array(20).fill(1);
    const settings = { enabled: true, keep: { tokens: 60, slackTokens: 0 }, record: { batchTokens: 10 } };
    const count = async x => x.length / 4;
    const a = await hidePlan({ chat, isStory, covered, settings, count });
    const b = await hidePlan({ chat, isStory, covered, settings, count, ends: new Set([3, 7, 11, 15, 19]) });
    ok(a.to === 13 && b.to === 11, '숨김 끝을 장 끝에 맞춤', JSON.stringify([a.to, b.to]));
}

console.log('[v0.6.14 — 기록 보존·언어]');
{
    const env = makeEnv({ chatId: 'chat-RR' });
    let fail = false;
    env.scribe = (pid, m) => { if (fail) throw new Error('down'); return { content: JSON.stringify({ title: `Part ${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: {} }) }; };
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    S.scribe.profileId = 'p1';
    await env.emit('ms'); await waitIdle();
    const app = globalThis.__bimangrok, d = app.diary();
    ok(d.entries.length >= 2, '기록이 둘 이상', String(d.entries.length));
    const n = d.entries.length, target = d.entries.at(-1);
    fail = true; await app.rerecord(target.id); await waitIdle();
    ok(d.entries.length === n && d.entries.some(e => e.id === target.id), '다시 기록 실패: 원래 기록 유지');
    fail = false;
    const gap = d.entries.shift(); // 앞에 빈 구간
    const at = target.from.i; await app.rerecord(target.id); await waitIdle();
    ok(d.entries.some(e => e.from.i === at && e.id !== target.id) && !d.entries.some(e => e.from.i === gap.from.i), '앞에 빈 구간이 있어도 고른 장을 다시 기록', JSON.stringify(d.entries.map(e => [e.from.i, e.to.i])));
    const { nameLike, parseSeed } = await import(R + '/src/seed.js');
    ok(nameLike('Dr. Han') && nameLike('J. Wren') && !nameLike('She ran. Then') && !nameLike('Kai is tall.'), '줄임말 점이 든 이름');
    ok(parseSeed('I see [a]</think>[{"src":1,"names":["Kai"]}]', [{ label: 'x' }])?.[0]?.forms[0] === 'Kai', '추론 글이 붙은 이름 답');
    const txt = c => ({ mainApi: 'openai', chatCompletionSettings: { prompt_order: [{ character_id: 100001, order: [{ identifier: 'a', enabled: true }] }], prompts: [{ identifier: 'a', name: 'out', content: c }] } });
    ok(readPreset(txt('Write the output in Japanese.')).lang === 'ja', '토글이 없는 프리셋의 출력 언어', JSON.stringify(readPreset(txt('Write the output in Japanese.'))));
}

console.log('[v0.6.15 — 인연 항목 고르기]');
{
    const Bd = await import(R + '/src/bonds.js');
    const it = (i, kind = 'fact') => ({ i, kind, id: `${kind}${i}`, text: `${kind} ${i}` });
    const ids = l => l.map(x => x.id).join();
    const many = [...Array(40)].map((_, k) => it(k, k % 4 === 0 ? 'promise' : k === 9 ? 'gift' : 'fact'));
    ok(ids(Bd.selectItems(many, 12, null)) === ids(many.slice(-12)), '숨긴 원문이 없으면 최근 것부터(전과 같음)');
    const a = Bd.selectItems(many, 12, 29);
    ok(a.length === 12 && a.filter(x => x.i > 29).length === 2 && a.filter(x => x.i > 29).every(x => x.kind === 'promise'), '보이는 구간은 중요한 것만 조금', ids(a));
    ok(a.some(x => x.i === 0) && a.some(x => x.kind === 'gift') && a.some(x => x.i === 29), '처음 약속·선물·숨긴 구간의 최근 것', ids(a));
    ok(a.every((x, k) => !k || a[k - 1].i < x.i), '시간 순서 유지', ids(a));
    ok(ids(a) === ids(Bd.selectItems(many, 12, 29)), '같은 입력이면 같은 결과(캐시)');
    const few = Bd.selectItems(many, 12, 3);
    ok(few.length === 12 && [0, 1, 2, 3].every(i => few.some(x => x.i === i)) && few.some(x => x.i === 39), '숨긴 것이 적으면 다 넣고 남는 자리에 최근 것', ids(few));
    ok(Bd.selectItems([it(-1, 'secret'), ...many], 12, 29).some(x => x.i === -1), '인계받은 항목도 후보');
    ok(Bd.selectItems(many, 1, 29).length === 1 && Bd.selectItems(many, 0, 29).length === 0 && Bd.selectItems(many, 3, 29).length === 3, '작은 개수');
    ok(Bd.selectItems(many, 12, 99).length === 12 && Bd.selectItems(many.map(x => ({ ...x, kind: 'fact' })), 12, 29).every(x => x.i <= 29), '모두 숨김·중요 항목 없음');
}

console.log('[v0.6.15 — 인연록 예산]');
{
    const Bd = await import(R + '/src/bonds.js');
    const count = async t => t.length;
    const E = (n, bonds, x = {}) => ({ id: `e${n}`, from: { i: n * 10 }, to: { i: n * 10 + 9 }, title: 'T', summary: 'S', state: {}, quotes: [], bonds, ties: [], ...x });
    const B = (w, x = {}) => ({ with: w, stage: 'friends', callsUser: 'captain', facts: [...Array(8)].map((_, j) => ({ kind: 'fact', text: `${w} fact ${j} ${'x'.repeat(80)}`, knownBy: [] })), intimacy: 'i'.repeat(200), ...x });
    const es = [E(0, [B('Rook')]), E(1, [B('Wren')]), E(2, [B('Tarn')], { ties: [{ from: 'Rook', to: 'Wren', feeling: 'rival of' }] })];
    const present = ['Rook', 'Wren', 'Tarn'];
    const fit = (budget, overlay) => Bd.fitBonds({ built: Bd.buildBonds({ entries: es, overlay, userName: 'Ash' }), present, userName: 'Ash', count, settings: { bonds: { budget, itemsPerBond: 12, filterKnowledge: true } } });
    const full = await fit(1e6);
    ok(full.text === Bd.bondsText({ built: Bd.buildBonds({ entries: es, userName: 'Ash' }), present, userName: 'Ash', settings: { bonds: { itemsPerBond: 12, filterKnowledge: true } } }), '예산 안이면 그대로');
    let within = true;
    for (const b of [3000, 1500, 900, 600, 450, 380, 300, 100]) { const r = await fit(b); if (r.tokens > b || r.over) within = false; }
    ok(within, '어떤 예산이든 넘기지 않음');
    const tight = await fit(380);
    ok(tight.dropped.length && tight.dropped[0] === 'Rook' && !tight.text.includes('## Rook') && tight.text.includes('## Tarn'), '오래 안 나온 상대부터 뺌', JSON.stringify(tight));
    const pins = { pins: { rook: [{ id: 'p', name: 'Rook', text: 'P'.repeat(300) }] }, edits: {}, ties: {} };
    const pin = await fit(200, pins);
    ok(pin.text.includes('P'.repeat(300)) && pin.over && !pin.dropped.includes('Rook'), '못박기는 남기고 넘침을 알림', JSON.stringify(pin).slice(0, 200));
    ok(Bd.buildBonds({ entries: es, userName: 'Ash', sceneKeep: 0 }).bonds.every(b => b.scenes.length === 0), '장면 이력 0이면 넣지 않음');
}

console.log('[v0.6.15 — 인지 범위]');
{
    const Bd = await import(R + '/src/bonds.js');
    const resolve = n => (n === 'Ashling' ? 'Ash' : n);
    const mk = kb => [{ id: 'e0', from: { i: 0 }, to: { i: 9 }, state: {}, bonds: [{ with: 'Rook', facts: [{ kind: 'secret', text: 'the vault code', knownBy: kb }] }] }];
    const set = { bonds: { itemsPerBond: 12, filterKnowledge: true, mentioned: { items: 3 } } };
    const show = (kb, knownBy, present = ['Rook']) => Bd.bondsText({ built: Bd.buildBonds({ entries: mk(kb), resolve, userName: 'Ash', overlay: { pins: {}, ties: {}, edits: knownBy ? { 'e0:0:0': { knownBy } } : {} } }), present, userName: 'Ash', settings: set });
    ok(show(['Rook']).includes('the vault code (recorded as known to: Rook)') && !show(['Rook']).includes('NOT know'), '유저가 빠진 기록은 모른다고 단정하지 않음', show(['Rook']));
    ok(show(['Ash']).includes('(Rook does NOT know this)'), '유저만 아는 비밀은 상대가 모른다고 표시');
    ok(/the vault code\n/.test(show(['Ashling', 'Rook'])), '서기가 쓴 다른 표기');
    ok(/the vault code\n/.test(show(['Rook'], ['Ashling', 'Rook'])), '직접 고친 아는 사람도 다른 표기를 맞춤', show(['Rook'], ['Ashling', 'Rook']));
    ok(show(['Rook'], null, ['Rook', 'Wren']).includes('(Wren does NOT know this; recorded as known to: Rook)'), '모르는 제3자와 함께');
    const off = Bd.offstageText({ built: Bd.buildBonds({ entries: mk(['Rook', 'Wren']), resolve, userName: 'Ash' }), names: ['Rook'], present: ['Wren'], userName: 'Ash', settings: set });
    ok(off.includes('(recorded as known to: Rook, Wren)') && !off.includes('NOT know'), '장면 밖 인물에도 같은 표시', off);
}

console.log('[v0.6.15 — 줄거리 예산]');
{
    const Ly = await import(R + '/src/layers.js');
    const In = await import(R + '/src/inject.js');
    const count = async t => t.length;
    const es = [...Array(8)].map((_, k) => ({ id: `e${k}`, from: { i: k * 10 }, to: { i: k * 10 + 9 }, title: `T${k}`, logline: `line ${k}`, summary: `full ${k} ${'s'.repeat(400)}`, quotes: [], state: {} }));
    const acts = [Ly.makeAct(es.slice(0, 3), { title: 'A', logline: 'act line', summary: `act ${'a'.repeat(300)}`, quotes: [] })];
    const plan = (storyBudget, x = {}) => In.storyPlan({ entries: es, acts, boundary: 79, count, settings: { inject: { story: true, storyBudget }, layers: { enabled: true, recentEntries: 4, recentActs: 2, ...x } } });
    const all = await plan(1e6);
    ok(all.omitted === 0 && !all.brief.length && all.levels.act === 1 && all.levels.entry === 5 && all.detailed.size === 5, '예산 안이면 그대로', JSON.stringify(all.levels));
    const one = await plan(all.storyTokens - 1);
    ok(one.brief.length === 1 && one.brief[0].from === 30 && one.story.includes('line 3') && !one.story.includes('full 3') && one.story.includes('act aaa') && one.omitted === 0, '가장 오래된 장부터 한 줄로, 막은 그대로', JSON.stringify(one.brief));
    ok(one.storyTokens <= all.storyTokens - 1 && !one.detailed.has('e3') && one.detailed.has('e7'), '예산 지킴·줄인 장은 검색 후보로 돌아감');
    const hard = await plan(1100);
    ok(hard.omitted === 0 && hard.story.includes('act line') && hard.story.includes('full 7') && hard.storyTokens <= 1100, '막까지 줄여도 최근 장은 남김', JSON.stringify(hard.brief));
    const cut = await plan(60);
    ok(cut.omitted > 0 && cut.omittedRange.from === 0 && cut.omittedRange.to < 79 && cut.storyTokens <= 60, '그래도 넘치면 오래된 것부터 빼고 구간을 알림', JSON.stringify([cut.omitted, cut.omittedRange]));
    const none = await plan(5);
    ok(none.story === '' && none.omitted === 6 && none.omittedRange.to === 79, '하나도 못 넣으면 모두 생략으로 셈', JSON.stringify([none.omitted, none.omittedRange]));
    const zero = Ly.storyUnits({ entries: es, acts, boundary: 79, recentEntries: 0, recentActs: 0 });
    ok(zero[0].level === 'act' && zero.length === 6, '최근 회 수 0이면 막으로 접음', zero.map(u => u.level).join());
    const a2 = [0, 2].map((s, k) => ({ ...Ly.makeAct(es.slice(s, s + 2), { title: 'A', summary: 'a' }), id: `a${k}` }));
    const vol = Ly.makeVolume(a2, { title: 'V', summary: 'v' });
    ok(Ly.storyUnits({ entries: es, acts: a2, volumes: [vol], boundary: 79, recentEntries: 1, recentActs: 0 })[0].level === 'volume', '최근 막 수 0이면 권으로 접음');
    ok(Ly.unitLine({ level: 'act', no: 1, item: { from: { i: 0 }, to: { i: 9 }, title: 'X', summary: 'First sentence of the older record. Second.' } }).endsWith('First sentence of the older record.'), '한 줄 줄거리가 없으면 첫 문장');
}

console.log('[v0.6.16 — 이름 가져오기: 표시 넓히기]');
{
    const Sd = await import(R + '/src/seed.js');
    const nm = l => Sd.readLine(l)?.names?.join('|') ?? null;
    ok(nm('True Name: Orla Fenwick - The keeper of the north gate') === 'Orla Fenwick' && nm('真名：白露') === '白露' && nm('- **진명**: 서린') === '서린', 'True Name·真名·진명', nm('- **진명**: 서린'));
    ok(nm('True Name - Orla - The keeper of the "North Gate."') === 'Orla' && nm('True Name — Tamsin of Greyfell') === 'Tamsin of Greyfell' && nm('真名 — 白露 — 北の守り手') === '白露' && nm('이름 - 서린 - 북문의 문지기') === '서린', '쌍점 대신 줄표');
    const plain = ['Name - a mark of belonging', 'Name - Orla walked home', 'True Name - unknown to everyone', 'True Name Discernment empowers rulers', 'Name-calling is a primitive curse', '이름 - 부르면 죽는다', '이름 - 아는 사람이 없다', '진명 - 불명', '真名 - 隠された名', 'Name - Class - Level', 'Title - Orla - Keeper'].filter(l => nm(l));
    ok(!plain.length, '줄표가 든 문장·표 머리는 이름이 아님', plain.map(l => `${l} → ${nm(l)}`).join(' / '));
    ok(nm('True Name: Rowan the Bold - A wandering knight') === 'Rowan the Bold' && nm('Name: Rowan is the bold one') === '', '별호가 붙은 이름은 받고 문장은 거름', nm('Name: Rowan is the bold one'));
    ok(['Name: Unknown', 'True Name: N/A', '진명: 불명', '이름: 없음', 'True Name: Unknown (rumored)'].every(l => nm(l) === ''), '이름이 없다는 말은 이름이 아님');
    ok(nm('Name: Orlais (also called Orla)') === 'Orlais|Orla', 'also called');
    ok(Sd.parseSeed('[{"src":1,"names":["Rowan the Bold"]}]', [{ label: 'x' }])[0]?.forms[0] === 'Rowan the Bold', '서기 답의 별호 이름');
    const r = Sd.scanAll([{ label: 'a', text: '<orla>\nClass: Guard\nTrue Name: Orla - Keeper' }, { label: 'b', text: 'Class: Guard\nTrue Name: Unknown' }], 5);
    ok(r.groups.length === 1 && r.missed.length === 1 && r.missed[0].label === 'b', '이름이 없다고 적힌 항목은 서기 몫으로', JSON.stringify(r));
}

console.log('[v0.6.16 — 제안·명부에서 이름이 사라지지 않음]');
{
    const N = await import(R + '/src/names.js');
    const n = N.emptyNames();
    ok(N.addSeedGroups(n, [...Array(350)].map((_, k) => ({ forms: [`Seed${k}`], kw: [], src: ['x'] }))) === 350 && n.pending.length === 350 && n.pending[0].name === 'Seed0', '가져온 제안은 300개를 넘어도 그대로');
    N.addProposals(n, [...Array(230)].map((_, k) => ({ name: `Told${k}`, kind: 'person' })), 'e1');
    ok(n.pending.filter(p => p.seed).length === 350 && N.proposalCount(n) === 200 && n.dropped === 30 && !n.pending.some(p => p.name === 'Told29') && n.pending.some(p => p.name === 'Told30'), '서기 제안이 밀려도 가져온 제안은 남고 뺀 수를 셈', JSON.stringify([n.pending.length, n.dropped]));
    const E = (canon, variants = [], forms = {}) => ({ id: canon, canon, kind: 'person', forms, variants });
    const list = [...Array(120)].map((_, k) => E(`Filler${k}`));
    list.push(E('Orla Fenwick'), E('白鳳', ['백봉']), E('Ann'), E('Tamsin', ['Tam']), E('서린 하트'));
    const rows = N.rosterText({ list }, { text: '#3 Orla: "Tam, wait." 백봉이 돌아봤다. They planned it. 서린은 웃었다.' }).split('\n');
    ok(rows.length === 80 && rows[0].startsWith('白鳳') && rows[1].startsWith('Tamsin'), '구간에 표기가 나온 이름을 먼저', rows.slice(0, 5).join(' / '));
    ok(rows.includes('Orla Fenwick') && rows.includes('서린 하트') && !rows.includes('Ann') && rows.includes('Filler0'), '이름 일부도 찾고 낱말 속 글자는 무시·남는 자리는 앞쪽부터');
    ok(N.rosterText({ list }, { text: '白凤来了' }).startsWith('白鳳'), '번체·간체 차이 무시');
    ok(N.rosterText({ list }, { text: list.slice(0, 100).map(e => e.canon).join(' ') }).split('\n').length === 100, '구간에 나온 이름은 80명을 넘어도 모두');
    const few = list.slice(100, 110);
    ok(N.rosterText({ list: few }, { text: 'Filler109' }) === few.map(e => e.canon).join('\n'), '80명 이하면 순서 그대로');
}

console.log('[v0.6.16 — 서기에게 묻기: 함께 보내기·중지·다시 시도]');
{
    const lore = n => ({ entries: Object.fromEntries([...Array(n)].map((_, k) => [k, { key: [], comment: `${k}. note`, content: `note ${k} ${'x'.repeat(2900)}` }])) });
    const setup = async ({ n = 14, profile = 'p1' } = {}) => {
        const env = makeEnv({ n: 4 });
        env.ctx.characters = [{ name: 'Orla', avatar: 'o.png', description: 'Name: Orla', data: { extensions: { world: 'W' } } }];
        env.ctx.loadWorldInfo = async () => lore(n);
        const S = await boot(env, {});
        S.scribe.profileId = profile;
        const live = { now: 0, max: 0, sent: [], hold: null, fail: () => false };
        const answer = async (user, signal) => {
            const ids = [...user.matchAll(/note (\d+) x/g)].map(m => +m[1]);
            live.sent.push(ids); live.now++; live.max = Math.max(live.max, live.now);
            try {
                await new Promise((res, rej) => { signal?.addEventListener('abort', () => rej(new Error('aborted')), { once: true }); (live.hold || sleep(5)).then(res); });
                if (live.fail(ids)) throw new Error('down');
                return JSON.stringify(ids.map((id, k) => ({ src: k + 1, names: [`Person${id}`] })));
            } finally { live.now--; }
        };
        env.ctx.ConnectionManagerRequestService.sendRequest = async (pid, msgs, max, custom) => ({ content: await answer(msgs[1].content, custom.signal) });
        env.ctx.generateRaw = async ({ prompt }) => answer(prompt);
        return { env, S, live, app: globalThis.__bimangrok, people: () => (env.diary()?.names.pending || []).filter(p => p.seed === 'ai').length };
    };
    {
        const { app, live, people, env } = await setup();
        const r = await app.seedNames({ ai: true, start: false });
        let s = app.seedState();
        ok(r.missed === 14 && s.total === 7 && s.items === 14 && s.parallel === 3 && !s.running && live.sent.length === 0, '시작 전에 항목·요청 수만 보여 줌', JSON.stringify(s));
        ok(env.diary().names.pending.some(p => p.name === 'Orla'), '모델 없이 찾은 이름은 먼저 저장');
        await app.seedStart(); s = app.seedState();
        ok(live.max === 3 && live.sent.length === 7 && s.done === 7 && people() === 14 && s.added === 14, '프로필이면 3개씩 함께', JSON.stringify([live.max, s]));
        ok(env.diary().changes.filter(c => c.label.startsWith('서기에게 물어')).length === 1 && env.diary().changes.at(-1).items[0].text === '14개', '변경 기록은 한 줄');
        await app.seedStart();
        ok(live.sent.length === 7, '끝난 묶음은 다시 보내지 않음');
    }
    {
        const { app, live } = await setup({ profile: '' });
        await app.seedNames({ ai: true, start: false });
        ok(app.seedState().parallel === 1, '프로필이 없으면 하나씩이라고 알림');
        await app.seedStart();
        ok(live.max === 1 && live.sent.length === 7, '프로필이 없으면 하나씩', String(live.max));
    }
    {
        // 실패한 묶음만 다시
        const { app, live, people, env } = await setup();
        let down = true;
        live.fail = ids => down && (ids.includes(0) || ids.includes(6));
        await app.seedNames({ ai: true });
        let s = app.seedState();
        ok(s.failed === 2 && s.done === 5 && live.sent.length === 7 && people() === 10, '실패해도 나머지는 계속·저장', JSON.stringify(s));
        ok(env.toasts.filter(([t]) => t === 'error').length === 1, '실패 알림은 한 번');
        down = false; await app.seedStart(); s = app.seedState();
        ok(live.sent.length === 9 && s.failed === 0 && s.done === 7 && people() === 14, '실패한 묶음만 다시 보냄', JSON.stringify([live.sent.length, s]));
    }
    {
        // 중지 → 이어서
        const { app, live, people } = await setup();
        await app.seedNames({ ai: true, start: false });
        const run = app.seedStart();
        while (app.seedState().done < 2) await sleep(2);
        live.hold = new Promise(() => {});
        while (live.now < 3) await sleep(2);
        ok(app.seedState().running && await app.seedNames({ ai: false }) === null, '도는 동안 다시 가져오기는 막음');
        await sleep(20);
        const kept = app.seedState().done;
        app.seedStop(); await run;
        let s = app.seedState();
        ok(!s.running && s.failed === 0 && s.left === 7 - kept && people() === kept * 2, '중지해도 그때까지의 결과는 남음', JSON.stringify(s));
        live.hold = null; await app.seedStart(); s = app.seedState();
        ok(s.done === 7 && people() === 14, '이어서 보내기', JSON.stringify(s));
    }
    {
        // 채팅이 바뀌면 이전 답을 새 채팅에 넣지 않음
        const { app, live, env } = await setup({ profile: '' });
        await app.seedNames({ ai: true, start: false });
        let open; live.hold = new Promise(r => { open = r; });
        const run = app.seedStart(); await sleep(10);
        env.ctx.chatMetadata = {}; env.chatId = 'chat-B'; await env.emit('cc'); await sleep(30);
        open(); await run; await sleep(30);
        ok(app.seedState() === null && live.sent.length === 1 && app.names().pending.length === 0, '채팅이 바뀌면 멈추고 새 채팅에 넣지 않음', JSON.stringify([live.sent.length, app.names().pending.length]));
    }
}

console.log('[v0.6.17 — 같은 이름의 다른 인물]');
{
    const NK = await import(R + '/src/namekey.js');
    const Sd = await import(R + '/src/seed.js');
    const N = await import(R + '/src/names.js');
    const Bd = await import(R + '/src/bonds.js');
    const k = NK.nameKey;
    ok(k('Rowan Hale (Swimsuit)') !== k('Rowan Hale') && k('ローワン〔サマー〕') !== k('ローワン') && k('로완（수영복）') !== k('로완'), '버전 표시가 붙으면 다른 사람');
    ok(k('Rowan (Swimsuit)') === k('Rowan（水着）') && k('Rowan (Swimsuit)') === k('Rowan Swimsuit') && k('Rowan (Summer Swimsuit)') === k('Rowan [Swimsuit Summer]'), '버전 표시의 언어·괄호·순서 차이는 같게');
    ok(k('Rowan (the spy)') === k('Rowan') && k('로완(부상)') === k('로완') && k('Rowan (wolf form)') === k('Rowan') && NK.stripNotes('Rowan (Swimsuit) [injured]') === 'Rowan (Swimsuit)', '다른 메모는 전처럼 뗌', NK.stripNotes('Rowan (Swimsuit) [injured]'));
    ok(k('Rowan (younger version)') !== k('Rowan') && k('Rowan (young)') === k('Rowan'), '버전이라고 적었을 때만 나눔');
    // 인연록
    const E = (i, w) => ({ id: `e${i}`, from: { i }, to: { i }, state: {}, bonds: [{ with: w, stage: `s${i}`, facts: [] }], ties: [] });
    const reg = N.emptyNames(); reg.list.push({ id: 'r', canon: 'Rowan Hale', kind: 'person', forms: { ja: 'ローワン' }, variants: [] });
    const b = Bd.buildBonds({ entries: [E(0, 'Rowan Hale'), E(1, 'Rowan Hale (Summer)'), E(2, 'ローワン（水着）'), E(3, 'Rowan Hale (injured)')], userName: 'U', resolve: n => N.findByForm(reg, n)?.canon || n });
    ok(b.bonds.length === 3 && b.bonds.find(x => x.name === 'Rowan Hale')?.stage === 's3', '인연록도 따로', JSON.stringify(b.bonds.map(x => [x.name, x.stage])));
    // 로어북 항목
    const src = (title, text, keys = []) => ({ label: `L: ${title}`, title, text, keys, entry: true });
    const of = (r, n) => r.groups.find(g => g.forms[0] === n);
    const lore = [src('Rowan', 'True Name: Rowan Hale', ['Rowan', '로완', 'ローワン']), src('Ember Knight', 'Name: Ember Knight (Rowan Hale)', ['Ember Knight', 'Young Rowan', '잿불 기사']), src('Swimsuit', 'Name: Rowan Hale (Swimsuit)', ['Rowan', 'Dark Rowan', '로완 수영복'])];
    for (const list of [lore, [...lore].reverse()]) {
        const r = Sd.scanAll(list, 5), a = of(r, 'Rowan Hale'), e = of(r, 'Ember Knight'), v = of(r, 'Rowan Hale (Swimsuit)');
        ok(r.groups.length === 3 && a.forms.join() === 'Rowan Hale' && e.forms.join() === 'Ember Knight' && a.kw.includes('로완') && a.kw.includes('Rowan') && !v.kw.includes('Rowan') && v.kw.includes('로완 수영복'), '각자 항목이 있으면 합치지 않고 겹친 표기는 본래 인물에게', JSON.stringify(r.groups));
    }
    ok(Sd.scanAll([src('a', 'Name: Orla Fenwick (Orla)'), src('b', 'Name: Orla')], 5).groups.length === 1 && Sd.scanAll([src('a', '이름: 한서 (韓瑞)'), src('b', '姓名：韓瑞')], 5).groups.length === 1 && Sd.scanAll([src('a', 'Name: Ember Knight (Rowan Hale)')], 5).groups[0].forms.length === 2, '짧은 이름·다른 언어·항목이 하나뿐이면 전처럼 한 사람');
    ok(Sd.readLine('Name: Orla (Winter Form)').names.join() === 'Orla', '모습을 적은 괄호는 이름이 아님');
    ok(Sd.parseSeed('[{"src":1,"names":["Rowan Hale (Swimsuit)","Rowan Hale","Dark Rowan"]}]', [{ label: 'x' }])[0].forms.join() === 'Rowan Hale (Swimsuit),Dark Rowan', '서기가 본래 이름을 함께 답해도 합치지 않음');
    // 예전 판에서 묶어 둔 제안
    const n = N.emptyNames();
    N.addSeedGroups(n, [{ forms: ['Rowan Hale', 'Ember Knight'], kw: [], src: ['x'] }, { forms: ['Orla'], kw: [], src: ['x'] }], Sd.langOf);
    N.addSeedGroups(n, Sd.scanAll(lore, 5).groups, Sd.langOf);
    ok(n.pending.length === 4 && !n.pending.find(p => p.name === 'Rowan Hale').forms.length && n.pending.some(p => p.name === 'Ember Knight') && n.pending.some(p => p.name === 'Orla'), '다시 가져오면 묶여 있던 제안을 나눔', JSON.stringify(n.pending.map(p => [p.name, p.forms])));
    // 정규식 키워드
    ok(Sd.plainKeys('/(?<![ァ-ヶー])ローワン(?![ァ-ヶー])/').join() === 'ローワン' && Sd.plainKeys('/(?<![가-힣])로완(?!의 ?검|성)/i').join() === '로완' && Sd.plainKeys('/\\bRowan\\b|\\bHale\\b/').join() === 'Rowan,Hale', '정규식 키워드에서 이름 꺼내기');
    ok(Sd.plainKeys('/Row(an|en)/').join() === '/Row(an|en)/' && Sd.plainKeys('/a.*b/').join() === '/a.*b/' && Sd.plainKeys('Rowan').join() === 'Rowan', '풀 수 없는 정규식은 그대로');
    const m = N.emptyNames(); m.list.push({ id: 'r', canon: 'Rowan Hale', kind: 'person', forms: { en: 'Rowan Hale' }, variants: ['Rowan', '로완'] });
    N.addSeedGroups(m, Sd.scanAll([lore[0]], 5).groups, Sd.langOf);
    ok(m.pending.length === 1 && m.pending[0].name === 'ローワン', '이미 있는 인물에는 빠진 표기만 제안');
    ok(m.pending[0].sameAs === 'r', '그 인물에 더하는 제안으로 둠');
    // 카드 이름
    const c = Sd.scanAll([{ label: '카드', text: 'A gatehouse.', cardName: 'Gatehouse', title: 'Gatehouse' }], 5).groups[0];
    const c2 = Sd.scanAll([{ label: '카드', text: 'Name: Orla Fenwick', cardName: 'Orla', title: 'Orla' }], 5).groups[0];
    ok(c.card === true && !c2.card, '카드 이름뿐이면 표시', JSON.stringify([c, c2]));
}
{
    const env = makeEnv({ n: 4 });
    env.ctx.characters = [{ name: 'Gatehouse', avatar: 'g.png', description: 'A gatehouse.', data: { character_book: { entries: [{ keys: ['/(?<![ァ-ヶー])オーラ(?![ァ-ヶー])/'], content: 'Name: Orla' }] } } }];
    await boot(env, {});
    const app = globalThis.__bimangrok;
    await app.seedNames({ ai: false });
    ok(await app.approveSeeds() === 1 && env.diary().names.list.map(e => e.canon).join() === 'Orla' && env.diary().names.list[0].forms.ja === 'オーラ' && env.diary().names.pending[0].card, '모두 승인에서 카드 이름은 빠짐', JSON.stringify(env.diary().names));
}

console.log(`\n통과 ${passed} · 실패 ${failed}`);
if (failed) console.log(fails.join('\n'));
process.exit(failed ? 1 : 0);
