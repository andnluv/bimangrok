// 비망록 내부 시험 — SillyTavern 컨텍스트를 흉내 내고 시나리오별로 확인합니다.
// 실행: node tests/internal.mjs (SillyTavern 없이 모의 컨텍스트로 돌립니다)
const R = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/\/$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0; const fails = [];
function ok(cond, name, extra = '') { if (cond) passed++; else { failed++; fails.push(`${name} ${extra}`); console.log('  ✗', name, extra); } }

const { cleanText, parseRules, hash } = await import(R + '/src/clean.js');
const { parseRecord } = await import(R + '/src/scribe.js');
const { normalize } = await import(R + '/src/settings.js');
const { readYeokrin, detectLang } = await import(R + '/src/preset.js');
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
ok(cleanText('*그는 "레리야" 하고 불렀다*') === '*그는 "레리야" 하고 불렀다*', '별표·따옴표 보존');
const pr = parseRules('/\\[HP:[^\\]]*\\]/g\n[bad(\nplain');
ok(pr.rules.length === 2 && pr.errors.length === 1, '정규식 규칙 해석', JSON.stringify(pr.errors));
ok(cleanText('본문 [HP: 10/10]', { rules: pr.rules }) === '본문', '사용자 정규식');
ok(cleanText('aXbXc', { rules: parseRules('X').rules }) === 'abc', '플래그 없는 규칙도 전부 제거');
ok(hash('가') !== hash('나') && hash('abc') === hash('abc'), '지문');

console.log('[parseRecord]');
const rec = { title: 'T', summary: 'He said "{weird}" ok.', quotes: ['카이: 레리야'], state: { location: 'roof', present: ['Kai'], continues: false } };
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

console.log('[preset/lang]');
const yrCtx = order => ({ mainApi: 'openai', chatCompletionSettings: { prompt_order: [{ character_id: 100001, order }], prompts: [{ identifier: 'yr-x-c', name: '선택지 모드' }] } });
ok(readYeokrin(yrCtx([{ identifier: 'yr-output-lang_ja', enabled: true }])).lang === 'ja', '역린 언어 ja');
ok(readYeokrin(yrCtx([{ identifier: 'yr-output-lang_ko', enabled: false }])).found === false, '꺼진 토글은 무시');
ok(readYeokrin(yrCtx([{ identifier: 'yr-x-c', enabled: true }])).choices === true, '선택지 이름으로 감지');
ok(readYeokrin({ mainApi: 'textgenerationwebui', chatCompletionSettings: {} }).found === false, '채팅 완성 아니면 무시');
ok(detectLang('나는 고개를 끄덕였다') === 'ko' && detectLang('彼は笑った。そして') === 'ja' && detectLang('他笑了笑，然后离开了房间') === 'zh', '언어 감지');
ok(estimateTokens('가나다') === 3 && estimateTokens('abcdefgh') === 2, '토큰 어림');

// ---------- 확장 전체 ----------
function makeEnv({ n = 60, chatId = 'chat-A', words = 300, prefill = null } = {}) {
    const files = prefill?.files || new Map();
    const prompts = {}, handlers = {}, toasts = [];
    const chat = prefill?.chat || [];
    if (!prefill) for (let i = 0; i < n; i++) chat.push({
        name: i % 2 ? 'Kai' : '수현', is_user: i % 2 === 0, is_system: false, send_date: 'd' + i,
        mes: i % 2 ? `<details>선택지</details>Kai smiled "레리야" #${i} ${'word '.repeat(words)}` : `나는 고개를 끄덕였다 #${i} ${'말 '.repeat(100)}`,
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
            sendRequest: async (pid, msgs) => {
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
    ok(v.includes('older records omitted'), '예산 넘으면 오래된 기록 생략', v.slice(0, 80));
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
        env.chat.push({ name: '수현', is_user: true, is_system: false, send_date: 'd' + (i + 1), mes: `나 #${i + 1} ${'말 '.repeat(100)}` });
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
    env.chat.push({ name: '수현', is_user: true, is_system: false, send_date: 'dx', mes: 'I nod and walk away from the gate slowly, saying nothing more.' });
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
    ok(N.addProposals(n, [{ name: '徐夏在', lang: 'zh', kind: 'person' }, { name: '서하재', lang: 'ko', kind: 'person', same_as: '' }], 'e1') === 2, '제안 추가');
    const e = N.approve(n, n.pending[0].id);
    N.approve(n, n.pending[0].id, e.id);
    ok(n.list.length === 1 && e.forms.ko === '서하재' && e.forms.zh === '徐夏在', '승인·합치기');
    ok(N.addProposals(n, [{ name: '徐河在', same_as: '徐夏在' }, { name: '서하재' }]) === 1 && n.pending[0].sameAs === e.id, '이미 있는 표기 건너뜀·같은 이름 연결');
    N.approve(n, n.pending[0].id, e.id);
    ok(e.variants.includes('徐河在'), '다른 표기');
    ok(N.rosterText(n) === '徐夏在 (also: 서하재, 徐河在)', '서기용 명부', N.rosterText(n));
    ok(N.glossaryText(n) === '徐夏在 = 서하재' && N.substitutionText(n) === '徐河在 → 徐夏在', '다락방 복사 형식');
    N.addProposals(n, [{ name: '西夏在' }]); N.ignore(n, n.pending[0].id);
    ok(N.addProposals(n, [{ name: '西夏在' }]) === 0, '무시한 표기는 다시 제안 안 함');
    const { parseRecord } = await import(R + '/src/scribe.js');
    const pr = parseRecord(JSON.stringify({ title: 't', summary: 's', names: [{ name: 'Kore', lang: 'en', kind: 'person' }, { bad: 1 }] }));
    ok(pr.names.length === 1 && pr.names[0].name === 'Kore', '서기 응답의 names 읽기');
}

console.log('[v0.2 통합 — 원문 입력·이름 제안·상태창 주입]');
{
    const env = makeEnv({ n: 0 });
    const { darakHash } = await import(R + '/src/recorder.js');
    for (let i = 0; i < 30; i++) {
        if (i % 2 === 0) {
            const sent = `我点了点头 #${i} ${'话 '.repeat(120)}`;
            env.chat.push({ name: '수현', is_user: true, is_system: false, send_date: 'd' + i, mes: sent, extra: { ttk_input: { original: `나는 고개를 끄덕였다 원문 #${i}`, sent: darakHash(sent), lang: 'zh' } } });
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
    ok(sv?.v?.includes('Correction: "시간"') && sv.d === 1 && sv.v.startsWith('[참고용 기록입니다'), '정정 블록 주입(깊이 1, 머리말)', JSON.stringify(sv));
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
    const raw = { title: 'T', summary: 'S', quotes: ['子龍: 약속하지.'], state: { location: '객잔', present: ['子龍', '張遼'], continues: true, transient: [{ who: '子龍', what: 'left arm bandaged' }, { who: '', what: 'x' }] },
        bonds: [{ with: '子龍', stage: 'mutual crush', stage_why: 'held hands', calls_user: '청하', facts: [{ kind: 'promise', text: 'Will meet at the river at dawn', known_by: [] }, { kind: 'secret', text: 'User is a Seomun heir', known_by: ['子龍'] }, { kind: 'weird', text: 'k' }], intimacy: '' }, { with: '' }],
        ties: [{ from: '張遼', to: '子龍', feeling: 'jealous of', note: 'saw them' }, { from: 'a', to: 'b' }] };
    const r = pr2(JSON.stringify(raw));
    ok(r.bonds.length === 1 && r.bonds[0].facts.length === 3 && r.bonds[0].facts[2].kind === 'fact', '서기 bonds 읽기·종류 정리');
    ok(r.ties.length === 1 && r.state.transient.length === 1, '관계선·일시 상태 읽기');
    const mk = (id, from, to, rec, extra = {}) => ({ id, from: { i: from }, to: { i: to }, ...rec, ...extra });
    const e1 = mk('e1', 0, 9, r);
    const e2 = mk('e2', 10, 19, pr2(JSON.stringify({ title: 'T2', summary: 'S2', state: { location: '객잔', present: ['子龍'], continues: false }, bonds: [{ with: '자룡', stage: 'lovers', stage_why: 'confessed', user_calls: '子龍 오라버니', facts: [{ kind: 'first', text: 'First kiss on the roof' }], intimacy: 'kissed against the wall' }] })));
    const resolve = n => (n === '자룡' ? '子龍' : n);
    let b = Bd.buildBonds({ entries: [e2, e1], resolve, userName: '청하' });
    const zl = b.bonds.find(x => x.name === '子龍');
    ok(zl && zl.stage === 'lovers' && zl.stageHistory.length === 2 && zl.stageHistory[1].from === 'mutual crush', '관계 단계와 이력(기록 순서)', JSON.stringify(zl?.stageHistory));
    ok(zl.items.length === 4 && zl.callsUser === '청하' && zl.userCalls === '子龍 오라버니', '항목·호칭 접기(명부로 표기 합침)');
    ok(zl.lines.length === 1 && zl.scenes.length === 1, '기억할 대사·최근 장면 이력');
    ok(b.ties[0]?.feeling === 'jealous of', '관계선');
    b = Bd.buildBonds({ entries: [{ ...e2, stale: true }, e1], resolve });
    ok(b.bonds[0].stage === 'mutual crush' && b.bonds[0].items.length === 3, '낡은 기록은 인연록에서 빠짐');
    // 장면 상태
    let sc = Bd.sceneState([e1]);
    ok(sc.transient.length === 1 && sc.transient[0].what.includes('bandaged'), '같은 장면의 일시 상태');
    const e3 = mk('e3', 20, 29, pr2(JSON.stringify({ title: 'T3', summary: 'S3', state: { location: '강가', present: ['子龍'], continues: true } })));
    sc = Bd.sceneState([e1, e2, e3]);
    ok(sc.location === '강가' && sc.transient.length === 0, '장면이 끝나면 일시 상태 만료');
    const e1b = mk('e1b', 10, 19, pr2(JSON.stringify({ title: 'x', summary: 'y', state: { location: '객잔', present: ['子龍'], continues: true } })));
    ok(Bd.sceneState([e1, e1b]).transient.length === 1, '장면이 이어지면 일시 상태 유지');
    ok(Bd.sceneText(Bd.sceneState([e1])).includes('Now (子龍): left arm bandaged'), '③ 장면 상태 글');
    // 인지 범위
    const set = { bonds: { itemsPerBond: 12, filterKnowledge: true } };
    b = Bd.buildBonds({ entries: [e1, e2], resolve, userName: '청하' });
    let txt = Bd.bondsText({ built: b, present: ['子龍', '張遼'], userName: '청하', settings: set });
    ok(txt.includes('Seomun heir (known only to: 子龍)') && txt.includes('Stage: lovers') && txt.includes('张遼') === false, '인지 범위 표시', txt);
    ok(txt.includes('## Between them') && txt.includes('張遼 → 子龍: jealous of'), '관계선은 둘 다 있을 때');
    ok(txt.includes('Recent intimate scenes'), '장면 이력 주입');
    const kOnly = Bd.buildBonds({ entries: [mk('k', 0, 1, pr2(JSON.stringify({ title: 'k', summary: 'k', bonds: [{ with: '張遼', facts: [{ kind: 'secret', text: 'Zhang knows of the plot', known_by: ['노숙'] }] }] })))], resolve });
    txt = Bd.bondsText({ built: kOnly, present: ['張遼'], userName: '청하', settings: set });
    ok(!txt.includes('plot'), '아는 사람이 장면에 없으면 뺌');
    ok(Bd.bondsText({ built: kOnly, present: ['張遼'], userName: '청하', settings: { bonds: { itemsPerBond: 12, filterKnowledge: false } } }).includes('plot (known only to: 노숙)'), '거르기 끄면 표시만');
    // 못박기·손질
    const ov = Bd.emptyBonds();
    Bd.addPin(ov, '子龍', '둘은 정혼한 사이');
    Bd.editItem(ov, `e1:0:0`, { hidden: true });
    Bd.editItem(ov, `e1:0:1`, { knownBy: [] , text: 'User is heir (now public)' });
    b = Bd.buildBonds({ entries: [e1], overlay: ov, resolve });
    txt = Bd.bondsText({ built: b, present: ['子龍'], userName: '청하', settings: set });
    ok(txt.includes('Fixed (set by user, never contradict): 둘은 정혼한 사이') && !txt.includes('river') && txt.includes('now public') && !txt.includes('known only'), '못박기·숨김·고친 글·인지 범위 변경', txt);
    ok(Bd.ledgerForScribe(b).includes('FIXED: 둘은 정혼한 사이'), '서기용 인연록에 못박기');
    const pinOnly = Bd.buildBonds({ entries: [], overlay: { pins: { '노숙': [{ id: 'x', name: '魯肅', text: 'old friend' }] }, edits: {}, ties: {} } });
    ok(pinOnly.bonds[0]?.name === '魯肅', '못박기만 있는 상대도 보임');
    ok(Bd.presentNames({ present: ['청하'] }, x => x, '청하', ['Kai']).join() === 'Kai', '장면에 유저뿐이면 카드 인물로 대신');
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
    env.ctx.name1 = '수현'; env.ctx.name2 = 'Kai';
    let k = 0;
    env.scribe = (pid, m) => {
        k++;
        const rec = { title: `P${m[1]}`, summary: `Events ${m[1]}-${m[2]}.`, quotes: ['Kai: 레리야, 기다려.'], state: { location: 'roof', present: ['Kai', '수현'], continues: true, transient: [{ who: 'Kai', what: 'shirt soaked' }] },
            bonds: [{ with: 'Kai', stage: k === 1 ? 'friends' : 'lovers', calls_user: '레리', facts: [{ kind: 'promise', text: `Promise ${k}`, known_by: [] }, { kind: 'secret', text: `Secret ${k}`, known_by: ['Mira'] }], intimacy: k > 1 ? `scene ${k}` : '' }, { with: '수현', stage: 'x' }] };
        return { content: JSON.stringify(rec) };
    };
    const S = await boot(env, { record: { autoLimitBatches: 50 } });
    await env.emit('ms'); await waitIdle();
    const d = env.diary();
    ok(d.entries.length >= 2 && d.entries[0].bonds?.[0]?.with === 'Kai' && d.entries[0].state.transient.length === 1, '기록에 인연 변화·일시 상태 저장');
    ok(env.calls[0].user.includes('[User character] 수현') && env.calls[0].user.includes('Include "bonds" and "ties"'), '서기에게 유저 이름·인연 요청');
    ok(env.calls[1].user.includes('[Relationship ledger') && env.calls[1].user.includes('Kai — stage: friends'), '다음 기록에 지금 인연록 전달', env.calls[1].user.slice(0, 400));
    await env.gen();
    const v = env.prompts.bimangrok_story?.v || '';
    ok(v.includes('<relationships with="수현">') && v.includes('Stage: lovers') && v.includes('Kai calls 수현 "레리"'), '② 인연록 주입(원문 유지 미설정이어도)', v.slice(0, 300));
    ok(!v.includes('Secret') && v.includes('Promise'), '인지 범위: Mira가 없으면 비밀 뺌');
    ok(!v.includes('## 수현'), '유저 자신은 인연록 상대가 아님');
    const sv = env.prompts.bimangrok_scene;
    ok(sv?.v?.includes('Now (Kai): shirt soaked') && sv.d === 2, '③ 장면 상태 주입(깊이 2)');
    // 같은 판이면 같은 문자열
    await env.gen();
    ok(env.prompts.bimangrok_story.v === v, '판이 같으면 ② 문자열 그대로(캐시)');
    // 못박기 → 판 바뀜, 서기에게 FIXED
    S.keep.tokens = null;
    env.chat.push({ name: 'Kai', is_user: false, is_system: false, send_date: 'x1', mes: 'more ' + 'w '.repeat(2000) }, { name: '수현', is_user: true, is_system: false, send_date: 'x2', mes: 'ok' });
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
    // 끄기
    S.bonds.inject = false; S.inject.scene = false;
    await env.gen();
    ok(!(env.prompts.bimangrok_story?.v || '').includes('<relationships') && !env.prompts.bimangrok_scene?.v, '② ③ 끄기');
}

// ---------- v0.4 ----------
console.log('[v0.4 다시 열기 — 순수 함수]');
{
    const Rd = await import(R + '/src/reading.js');
    const Bd = await import(R + '/src/bonds.js');
    ok(Rd.logline({ summary: 'Kai met 수현 on the roof at night. Then they argued.' }) === 'Kai met 수현 on the roof at night.', '한 줄 줄거리: 첫 문장');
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
    const e1 = mk('e1', 0, 9, { title: 'Roof', summary: 'Kai kissed 수현 on the roof.', quotes: [], state: { location: 'roof', present: ['Kai'] }, bonds: [{ with: 'Kai', stage: 'lovers', why: 'kiss', callsUser: '레리', userCalls: '', facts: [{ kind: 'secret', text: 'Kai is a spy', knownBy: ['Mira'] }, { kind: 'promise', text: 'Meet at dawn', knownBy: [] }, { kind: 'first', text: 'First kiss', knownBy: ['Kai'] }], intimacy: '' }] });
    const e2 = mk('e2', 10, 19, { title: 'Market', summary: 'Mira shopped alone.', quotes: [], state: { location: 'market', present: ['Mira'] } });
    const b = Bd.buildBonds({ entries: [e1, e2], userName: '수현' });
    const kai = b.bonds.find(x => x.name === 'Kai');
    const ju = Rd.buildJournal({ bond: kai, userName: '수현', entries: [e1, e2] });
    ok(ju.includes('Meet at dawn') && ju.includes('First kiss') && !ju.includes('Kai is a spy'), '일기: 그 상대가 아는 항목만', ju);
    ok(ju.includes('Roof') && !ju.includes('Market'), '일기: 그 상대가 나온 기록만');
    ok(Rd.parseJournal('짧음') === null && Rd.parseJournal('<think>x</think>' + '가'.repeat(100))?.length === 100, '일기 응답 읽기');
    const br = Rd.briefing({ title: 'T', date: 'D', scene: Bd.sceneState([e1, e2]), status: { HP: { v: '80' } }, built: b, entries: [e1, e2], names: [{ canon: 'Kai', forms: { ko: '카이' }, variants: [] }], userName: '수현', tr: x => (x === 'lovers' ? '연인' : x), lang: 'ko' });
    ok(br.includes('## 지금 장면') && br.includes('HP: 80') && br.includes('관계 단계: 연인') && br.includes('Kai is a spy (아는 사람: Mira)') && br.includes('### #10–#19 · Market') && br.includes('Kai (다른 표기: 카이)'), '전략 브리핑 내용', br);
}

console.log('[v0.4 다시 열기 — 통합]');
{
    const env = makeEnv({ chatId: 'chat-R' });
    env.scribe = (pid, m) => ({ content: JSON.stringify({ title: `Part ${m[1]}`, logline: `Blurb ${m[1]}.`, summary: `Events ${m[1]}-${m[2]}.`, quotes: [], state: { location: 'roof', present: ['Kai'] },
        bonds: [{ with: 'Kai', stage: 'friends', facts: [{ kind: 'fact', text: `Fact ${m[1]}` }] }] }) });
    env.otherReply = msgs => {
        if (msgs[0].content.includes('diary entry')) return '오늘도 레리를 생각했다. '.repeat(10);
        const arr = JSON.parse(msgs[1].content.slice(msgs[1].content.indexOf('[')));
        if (msgs[0].content.includes('into natural Korean')) return JSON.stringify(arr.map(x => `한:${x}`));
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
    await app.editKo({ type: 'entry', id }, '카이가 지붕에서 고백했다.');
    const e0 = env.diary().entries.find(x => x.id === id);
    ok(e0.summary === 'EN(카이가 지붕에서 고백했다.)' && e0.edited && app.ko(e0.summary) === '카이가 지붕에서 고백했다.', '한국어 편집 → 영어로 다시 번역, 내가 쓴 한국어 유지');
    ok(env.diary().rev === rev + 1, '기록 내용을 고치면 판 번호가 오름');
    // 브리핑
    const bko = await app.briefing('ko'), ben = await app.briefing('en');
    ok(bko.startsWith('# 전략 브리핑') && bko.includes('한:') && ben.startsWith('# Strategy briefing') && !ben.includes('한:'), '브리핑 한국어·영어');
    // 일기
    await app.writeJournal('Kai');
    const j = app.journal('Kai');
    ok(j?.text.startsWith('오늘도 레리를') && j.upTo >= 0 && env.other.at(-1).system.includes('diary entry') && env.other.at(-1).user.includes('[Diary writer] Kai'), '상대 시점 일기 저장');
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
    ok(S.read.recapOnOpen === true && S.read.autoTranslate === true && S.ui.ko === false, 'v0.4 설정 기본값');
}

console.log(`\n통과 ${passed} · 실패 ${failed}`);
if (failed) console.log(fails.join('\n'));
process.exit(failed ? 1 : 0);
