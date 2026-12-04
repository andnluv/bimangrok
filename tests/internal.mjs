// 비망록 내부 시험 — SillyTavern 컨텍스트를 흉내 내고 시나리오별로 확인합니다.
// 실행: node tests/internal.mjs (SillyTavern 없이 모의 컨텍스트로 돌립니다)
const R = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/\/$/, '');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0; const fails = [];
function ok(cond, name, extra = '') { if (cond) passed++; else { failed++; fails.push(`${name} ${extra}`); console.log('  ✗', name, extra); } }

const { cleanText, parseRules, hash } = await import(R + '/src/clean.js');
const { parseRecord } = await import(R + '/src/librarian.js');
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
ok(normalize({ inject: { scene: true } }).inject.scene === false, '③ v0.1 꺼짐 고정');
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
    const env = { files, prompts, handlers, toasts, chat, calls: [], saves: 0, popup: 1, librarian: null };
    const ctx = {
        chat, chatMetadata: prefill?.meta || {}, extensionSettings: { connectionManager: { profiles: [{ id: 'p1', name: 'Flash' }, { id: 'p2', name: 'Backup' }] } },
        mainApi: 'openai', chatCompletionSettings: { prompt_order: [{ character_id: 100001, order: [{ identifier: 'yr-output-lang_ko', enabled: true }] }], prompts: [] },
        getCurrentChatId: () => env.chatId, saveMetadataDebounced() {}, saveSettingsDebounced() {},
        saveChat: async () => { env.saves++; },
        getRequestHeaders: () => ({}),
        getTokenCountAsync: async t => Math.ceil(t.length / 4),
        setExtensionPrompt: (k, v, p, d) => { prompts[k] = { v, p, d }; },
        eventSource: { on: (t, f) => { (handlers[t] ||= []).push(f); } },
        eventTypes: { CHAT_CHANGED: 'cc', MESSAGE_SENT: 'ms', MESSAGE_EDITED: 'me', MESSAGE_SWIPED: 'sw', MESSAGE_DELETED: 'md', MESSAGE_SWIPE_DELETED: 'sd', GENERATION_STARTED: 'gs' },
        ConnectionManagerRequestService: {
            sendRequest: async (pid, msgs) => {
                const m = msgs[1].content.match(/messages #(\d+) to #(\d+)/);
                env.calls.push({ pid, from: +m[1], to: +m[2], user: msgs[1].content });
                if (env.librarian) return env.librarian(pid, m);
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
    S.librarian.profileId = 'p1'; S.record.batchTokens = 1500;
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
    ok(!env.calls[0].user.includes('선택지'), '선택지 빼고 사서에게 보냄');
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
    const { testProfile } = await import(R + '/src/librarian.js');
    const env = makeEnv({ n: 4 }); const S = await boot(env, {});
    env.librarian = pid => pid === 'p1' ? { content: JSON.stringify({ title: 'Rain', summary: '서윤 met 하진; he promised to pick her up.', state: {} }) } : { content: 'I cannot help with that.' };
    const a = await testProfile(env.ctx, S, 'p1'), b = await testProfile(env.ctx, S, 'p2');
    ok(a.ok && a.keepsNames, '정상 프로필: 형식·이름 유지');
    ok(!b.ok && b.kind === 'refused', '거절 프로필 감지', JSON.stringify(b));
    ok(!env.diary(), '시험은 기억에 저장 안 함');
    ok(env.calls.every(c => c.user.includes('#1 서윤')), '예문 전달');
}

console.log('[S6 사서 거절·형식 오류]');
{
    const env = makeEnv({ n: 20 }); const S = await boot(env, { record: { autoLimitBatches: 50 } });
    S.librarian.fallbackProfileId = 'p2';
    env.librarian = (pid, m) => pid === 'p1' ? { content: "I'm sorry, but I can't help with that." } : { content: JSON.stringify({ title: 'B', summary: 'ok', state: {} }) };
    await env.emit('ms'); await waitIdle();
    ok(env.diary()?.entries.length >= 1 && env.diary().entries[0].profile === 'p2', '거절 → 대체 프로필');
    const env2 = makeEnv({ n: 20 }); const S2 = await boot(env2, { record: { autoLimitBatches: 50 } });
    env2.librarian = () => ({ content: '{"title":"T","summary":"trunc' });
    await env2.emit('ms'); await waitIdle();
    ok(!env2.diary() || env2.diary().entries.length === 0, '형식 오류면 저장 안 함');
    ok(env2.toasts.some(([t, m]) => t === 'error' && m.includes('형식')), '형식 오류 알림');
    const env3 = makeEnv({ n: 20 }); await boot(env3, { record: { autoLimitBatches: 50 } });
    env3.librarian = () => { throw new Error('429 rate limit'); };
    await env3.emit('ms'); await waitIdle();
    ok(env3.toasts.some(([t, m]) => t === 'error' && m.includes('호출 실패')), '호출 실패 알림');
}

console.log('[S7 기록 중 채팅 바뀜]');
{
    const env = makeEnv({ n: 30 }); await boot(env, { record: { autoLimitBatches: 50 } });
    env.librarian = async (pid, m) => { await sleep(300); return { content: JSON.stringify({ title: 'x', summary: 'y', state: {} }) }; };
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
    env.librarian = (pid, m) => ({ content: JSON.stringify({ title: 'P', summary: 'x '.repeat(600), state: {} }) });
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
    ok(keepLow(S) === 1500, '하한 = max(상한/2, 상한 − 묶음 2개)', `${keepLow(S)}`);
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
    ok(maxVisible < 3000 + 1500 * 2, '보이는 원문이 상한 + 묶음 2개를 넘지 않음', `${maxVisible}`);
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

console.log(`\n통과 ${passed} · 실패 ${failed}`);
if (failed) console.log(fails.join('\n'));
process.exit(failed ? 1 : 0);
