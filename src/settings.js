// 비망록 설정 — extension_settings.bimangrok에 저장합니다.
export const KEY = 'bimangrok';
export const VERSION = '0.6.15';

export const DEFAULTS = Object.freeze({
    enabled: true,
    scribe: {
        profileId: '',          // '' = 지금 쓰는 연결(generateRaw)
        fallbackProfileId: '',  // 거절·형식 오류 때 다시 요청할 프로필
        maxTokens: 8000,        // 추론 모델은 생각에도 응답 토큰을 써서, 작으면 기록이 잘려 형식 오류가 남
        tokLayout: 2,
        temperature: 0.3,
        reasoningOff: true,     // 추론 내용을 응답에 넣지 말라고 요청(include_reasoning) — 생각 자체는 막지 못함
        thinkOff: false,        // 생각 자체를 끔: Custom(OpenAI 호환) 연결에 reasoning_effort: none을 붙임(Ollama 등)
    },
    record: {
        batchTokens: 6000,      // 이만큼 쌓이면 장면 기록 하나
        autoLimitBatches: 3,    // 밀린 양이 N장 분량을 넘으면 자동 기록을 멈추고 창에서 시작하게 함
        stripCodeBlocks: true,  // ``` 코드 블록(상태창으로 많이 씀) 제거
        extraRegex: '',         // 한 줄에 하나, /패턴/플래그 또는 그냥 패턴
        useOriginalInput: true, // 다락방 입력 번역을 썼으면 번역 전 원문(ttk_input)으로 유저 글을 기록
    },
    status: {
        enabled: true,          // C. 상태창 연속성
        inject: 'anomaly',      // anomaly: 이상 값이 있을 때만 | always: 항상 확정값 | off
        depth: 6,
        policy: { time: 'correct', missing: 'correct', jump: 'note' }, // correct: 정정 지시 | note: 직전값 참고 | off
        jumpRatio: 0.5,         // 직전값(또는 최대치) 대비 이 비율보다 크게 바뀌면 급변
        rules: {},              // { 카드키: 규칙 }
    },
    names: { propose: true, kinds: ['person'], provisional: true, seedLines: 5, seedAI: false },   // D. 서기가 새 이름·표기를 제안 (kinds: 제안받을 종류, provisional: 명부의 누구와 같다는 제안은 승인 전에도 인연록에서 합침)
    bonds: {
        enabled: true,          // B. 인연록 — 서기에게 관계 변화를 함께 받음
        inject: true,           // ② 장면에 있는 상대의 인연록을 ① 아래에 붙여 넣음
        filterKnowledge: true,  // 인지 범위: 아는 사람이 정해진 항목은 장면에 그 사람이 있을 때만
        itemsPerBond: 12,       // 상대마다 넣을 항목 수(숨긴 구간의 항목 먼저)
        sceneHistory: 3,        // 관계별 최근 장면 이력 개수(0이면 넣지 않음)
        budget: 3000,           // ② 최대 토큰(넘으면 최근에 나온 상대부터 남김. 못박기는 빼지 않음)
        mentioned: { enabled: true, scan: 4, max: 2, items: 3 }, // 장면 밖이라도 최근 메시지 scan개에 이름이 나온 상대 max명을 요약으로(장면 상태와 같은 깊이)
    },
    keep: {
        tokens: null,           // 원문 유지 범위(토큰). 비어 있으면 원문을 빼지 않음
        paused: false,          // 숨김 멈춤(숨김 모두 풀기). 다시 켜기 전까지 숨기지 않음
        slackTokens: null,      // 숨김 여유폭. 남은 원문이 상한을 넘으면 (상한 − 여유폭)까지 한 번에 숨김. 비우면 두 장 분량
    },
    inject: {
        story: true,            // ① 장면 요약 — 원문 유지 범위 바로 위
        storyBudget: 6000,      // ① 최대 토큰(넘으면 오래된 장부터 한 줄로 줄임)
        scene: true,            // ③ 마지막 장면 상태 + 이 장면 동안의 일시 상태(장면이 바뀌면 만료)
        sceneDepth: 6,           // 매 턴 바뀌는 블록(상태·장면·찾은 기록)은 마지막 몇 턴 위에 모아 둠. 원문 몇 턴이 블록과 프리셋 출력 지침 사이에 남아 문체를 잡게 함
        depthLayout: 2,
        headerLang: 'auto',     // auto | ko | ja | zh | en
    },
    translate: {
        profileId: '',          // '' = 서기 연결과 같음. 번역(한국어 보기·브리핑 한국어판·한국어로 고친 기록의 영어 재번역)만 이 프로필로
        thinkOff: true,         // 번역 때 생각 끄기(reasoning_effort: none). 서기 설정과 따로
    },
    read: {
        recapOnOpen: true,      // A. 채팅을 열면 지난 이야기 카드
        recapEntries: 3,        // 카드에 넣을 최근 기록 수
        autoTranslate: false,   // 한국어 보기·카드에서 번역 안 된 글을 번역 연결로 바로 번역(끄면 [번역하기]를 누를 때만)
        briefRecent: 8,         // 전략 브리핑에 넣을 최근 기록 수
        journalEntries: 12,     // 상대 시점 일기에 넘길 최근 기록 수
    },
    layers: {
        enabled: true,          // 막·권 계층 요약
        actMin: 3, actMax: 8,   // 막 하나에 장 수(장소·시간 전환에서 끊되 이 범위 안에서)
        volSize: 5,             // 권 하나에 막 수
        recentEntries: 4,       // ① 장면 요약에서 경계 가까운 장은 장 그대로
        recentActs: 2,          // 그 앞 막 몇 개는 권으로 접지 않고 막 그대로
    },
    plot: {
        enabled: true,          // 서기가 약속·복선·원작과 달라진 점을 함께 기록
        inject: true,           // ① 덩어리 끝에 열린 약속·복선과 달라진 점을 붙임
        divergences: true,      // 원작과 달라진 점도 넣기
        buriedAfter: 10,        // 프리셋 '사건 줄이기'가 켜져 있으면 이만큼(장 수) 묻힌 복선·수수께끼는 넣지 않음
        maxThreads: 20,
    },
    search: {
        enabled: false,         // Voyage 검색
        apiKey: '',
        model: 'voyage-3.5-lite',
        dims: 512,
        topK: 3,
        minScore: 0.35,
        depth: 6,               // 찾은 기록을 넣는 깊이(매 턴 바뀌는 블록이라 ① 덩어리와 따로, 낮은 깊이). 숨긴 구간 중 ①에 장 그대로 들어가지 않은 기록에서만 찾음
    },
    handoff: { budget: 8000 },  // 새 채팅 인계 — 지난 줄거리 최대 토큰
    carry: {},                  // { 카드키: 인계 묶음 } — 보내는 채팅에서 만들고 같은 카드의 새 채팅에서 받음
    personas: {},               // { 페르소나 이름(정규화): { name, forms[], appearance } } — 채팅 간 공용
    ui: { theme: 'paper', ko: false },
});

const clone = o => JSON.parse(JSON.stringify(o));
const num = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d; };

export function normalize(raw) {
    const d = clone(DEFAULTS), r = raw && typeof raw === 'object' ? raw : {};
    const L = { ...d.scribe, ...(r.scribe || r.librarian || {}) }, R = { ...d.record, ...(r.record || {}) }, I = { ...d.inject, ...(r.inject || {}) };
    const keepRaw = r.keep?.tokens;
    // v0.6.4: 예전 기본 깊이(상태 1 · 장면 2 · 찾은 기록 4)를 그대로 쓰던 설정은 새 기본(6)으로 옮깁니다. 직접 바꾼 값은 둡니다.
    if (r.inject?.depthLayout !== 2) {
        const mv = (v, old) => (v === undefined || Number(v) === old ? 6 : v);
        I.sceneDepth = mv(r.inject?.sceneDepth, 2);
        if (r.status && typeof r.status === 'object') r.status = { ...r.status, depth: mv(r.status.depth, 1) };
        if (r.search && typeof r.search === 'object') r.search = { ...r.search, depth: mv(r.search.depth, 4) };
    }
    return {
        enabled: r.enabled !== false,
        scribe: {
            profileId: String(L.profileId || ''), fallbackProfileId: String(L.fallbackProfileId || ''),
            // v0.6.6: 기본 8000. 예전 설정에서 8000보다 작게 저장된 값은 한 번 8000으로 옮깁니다.
            maxTokens: (r.scribe || r.librarian || {}).tokLayout === 2 ? num(L.maxTokens, 300, 32000, 8000) : Math.max(8000, num(L.maxTokens, 300, 32000, 8000)), tokLayout: 2,
            temperature: Math.min(2, Math.max(0, Number.isFinite(Number(L.temperature)) ? Number(L.temperature) : 0.3)),
            reasoningOff: L.reasoningOff !== false, thinkOff: L.thinkOff === true,
        },
        record: {
            batchTokens: num(R.batchTokens, 1000, 40000, 6000), autoLimitBatches: num(R.autoLimitBatches, 1, 50, 3),
            stripCodeBlocks: R.stripCodeBlocks !== false, extraRegex: String(R.extraRegex || ''), useOriginalInput: R.useOriginalInput !== false,
        },
        status: normStatus(r.status),
        names: { propose: r.names?.propose !== false, provisional: r.names?.provisional !== false, seedLines: num(r.names?.seedLines, 1, 30, 5), seedAI: r.names?.seedAI === true, kinds: Array.isArray(r.names?.kinds) && r.names.kinds.filter(k => ['person', 'place', 'group', 'term'].includes(k)).length ? r.names.kinds.filter(k => ['person', 'place', 'group', 'term'].includes(k)) : ['person'] },
        bonds: {
            enabled: r.bonds?.enabled !== false, inject: r.bonds?.inject !== false, filterKnowledge: r.bonds?.filterKnowledge !== false,
            itemsPerBond: num(r.bonds?.itemsPerBond, 1, 60, 12), sceneHistory: num(r.bonds?.sceneHistory, 0, 10, 3), budget: num(r.bonds?.budget, 300, 30000, 3000),
            mentioned: { enabled: r.bonds?.mentioned?.enabled !== false, scan: num(r.bonds?.mentioned?.scan, 1, 20, 4), max: num(r.bonds?.mentioned?.max, 1, 5, 2), items: num(r.bonds?.mentioned?.items, 0, 12, 3) },
        },
        keep: { paused: r.keep?.paused === true, slackTokens: r.keep?.slackTokens == null || r.keep?.slackTokens === '' || !Number.isFinite(Number(r.keep?.slackTokens)) ? null : num(r.keep.slackTokens, 0, 500000, null), tokens: keepRaw === null || keepRaw === '' || keepRaw === undefined || !Number.isFinite(Number(keepRaw)) ? null : num(keepRaw, 1000, 1000000, null) },
        inject: {
            story: I.story !== false, storyBudget: num(I.storyBudget, 500, 100000, 6000),
            scene: I.scene !== false, sceneDepth: num(I.sceneDepth, 0, 50, 6), depthLayout: 2,
            headerLang: ['auto', 'ko', 'ja', 'zh', 'en'].includes(I.headerLang) ? I.headerLang : 'auto',
        },
        translate: { profileId: String(r.translate?.profileId || ''), thinkOff: r.translate?.thinkOff !== false },
        read: {
            recapOnOpen: r.read?.recapOnOpen !== false, recapEntries: num(r.read?.recapEntries, 1, 10, 3),
            // v0.6.5: 자동 번역 기본값을 끔으로 바꿈. 예전 설정(translate 칸 없음)은 저장된 값과 상관없이 끔으로 옮깁니다.
            autoTranslate: r.translate && typeof r.translate === 'object' ? r.read?.autoTranslate === true : false,
            briefRecent: num(r.read?.briefRecent, 1, 100, 8), journalEntries: num(r.read?.journalEntries, 1, 40, 12),
        },
        layers: {
            enabled: r.layers?.enabled !== false, actMin: num(r.layers?.actMin, 2, 20, 3), actMax: Math.max(num(r.layers?.actMin, 2, 20, 3), num(r.layers?.actMax, 2, 40, 8)),
            volSize: num(r.layers?.volSize, 2, 30, 5), recentEntries: num(r.layers?.recentEntries, 0, 50, 4), recentActs: num(r.layers?.recentActs, 0, 30, 2),
        },
        plot: {
            enabled: r.plot?.enabled !== false, inject: r.plot?.inject !== false, divergences: r.plot?.divergences !== false,
            buriedAfter: num(r.plot?.buriedAfter, 1, 200, 10), maxThreads: num(r.plot?.maxThreads, 1, 100, 20),
        },
        search: {
            enabled: r.search?.enabled === true, apiKey: String(r.search?.apiKey || '').trim(),
            model: typeof r.search?.model === 'string' && r.search.model.trim() ? r.search.model.trim() : 'voyage-3.5-lite',
            dims: [256, 512, 1024, 2048].includes(Number(r.search?.dims)) ? Number(r.search.dims) : 512,
            topK: num(r.search?.topK, 1, 10, 3), minScore: Math.min(0.95, Math.max(0, Number.isFinite(Number(r.search?.minScore)) ? Number(r.search.minScore) : 0.35)),
            depth: num(r.search?.depth, 0, 50, 6),
        },
        handoff: { budget: num(r.handoff?.budget, 1000, 60000, 8000) },
        carry: r.carry && typeof r.carry === 'object' ? Object.fromEntries(Object.entries(r.carry).filter(([, v]) => v && typeof v === 'object' && v.v === 1)) : {},
        personas: r.personas && typeof r.personas === 'object' ? r.personas : {},
        ui: { theme: 'paper', ko: r.ui?.ko === true },
    };
}

function normStatus(raw) {
    const d = DEFAULTS.status, r = raw && typeof raw === 'object' ? raw : {};
    const pol = k => (['correct', 'note', 'off'].includes(r.policy?.[k]) ? r.policy[k] : d.policy[k]);
    const ratio = Number(r.jumpRatio);
    return {
        enabled: r.enabled !== false,
        inject: ['anomaly', 'always', 'off'].includes(r.inject) ? r.inject : d.inject,
        depth: num(r.depth, 0, 50, d.depth),
        policy: { time: pol('time'), missing: pol('missing'), jump: pol('jump') },
        jumpRatio: Number.isFinite(ratio) && ratio > 0 ? Math.min(10, ratio) : d.jumpRatio,
        rules: r.rules && typeof r.rules === 'object' ? r.rules : {},
    };
}

export function loadSettings(ctx) {
    const s = normalize(ctx.extensionSettings[KEY]);
    ctx.extensionSettings[KEY] = s;
    return s;
}
