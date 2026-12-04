// 비망록 설정 — extension_settings.bimangrok에 저장합니다.
export const KEY = 'bimangrok';
export const VERSION = '0.2.0';

export const DEFAULTS = Object.freeze({
    enabled: true,
    scribe: {
        profileId: '',          // '' = 지금 쓰는 연결(generateRaw)
        fallbackProfileId: '',  // 거절·형식 오류 때 다시 요청할 프로필
        maxTokens: 1500,
        temperature: 0.3,
        reasoningOff: true,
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
        depth: 1,
        policy: { time: 'correct', missing: 'correct', jump: 'note' }, // correct: 정정 지시 | note: 직전값 참고 | off
        jumpRatio: 0.5,         // 직전값(또는 최대치) 대비 이 비율보다 크게 바뀌면 급변
        rules: {},              // { 카드키: 규칙 }
    },
    names: { propose: true },   // D. 서기가 새 이름·표기를 제안
    keep: {
        tokens: null,           // 원문 유지 범위(토큰). 비어 있으면 원문을 빼지 않음
        paused: false,          // 숨김 멈춤(숨김 모두 풀기). 다시 켜기 전까지 숨기지 않음
        slackTokens: null,      // 숨김 여유폭. 남은 원문이 상한을 넘으면 (상한 − 여유폭)까지 한 번에 숨김. 비우면 두 장 분량
    },
    inject: {
        story: true,            // ① 장면 요약 — 원문 유지 범위 바로 위
        storyBudget: 6000,      // ① 최대 토큰
        scene: false,           // ③ 마지막 장면 상태 — v0.3에서 장면 상태를 따로 갱신할 때 켭니다(v0.1에서는 항상 꺼짐)
        sceneDepth: 2,
        headerLang: 'auto',     // auto | ko | ja | zh | en
    },
    ui: { theme: 'paper' },
});

const clone = o => JSON.parse(JSON.stringify(o));
const num = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d; };

export function normalize(raw) {
    const d = clone(DEFAULTS), r = raw && typeof raw === 'object' ? raw : {};
    const L = { ...d.scribe, ...(r.scribe || r.librarian || {}) }, R = { ...d.record, ...(r.record || {}) }, I = { ...d.inject, ...(r.inject || {}) };
    const keepRaw = r.keep?.tokens;
    return {
        enabled: r.enabled !== false,
        scribe: {
            profileId: String(L.profileId || ''), fallbackProfileId: String(L.fallbackProfileId || ''),
            maxTokens: num(L.maxTokens, 300, 8000, 1500),
            temperature: Math.min(2, Math.max(0, Number.isFinite(Number(L.temperature)) ? Number(L.temperature) : 0.3)),
            reasoningOff: L.reasoningOff !== false,
        },
        record: {
            batchTokens: num(R.batchTokens, 1000, 40000, 6000), autoLimitBatches: num(R.autoLimitBatches, 1, 50, 3),
            stripCodeBlocks: R.stripCodeBlocks !== false, extraRegex: String(R.extraRegex || ''), useOriginalInput: R.useOriginalInput !== false,
        },
        status: normStatus(r.status),
        names: { propose: r.names?.propose !== false },
        keep: { paused: r.keep?.paused === true, slackTokens: r.keep?.slackTokens == null || r.keep?.slackTokens === '' || !Number.isFinite(Number(r.keep?.slackTokens)) ? null : num(r.keep.slackTokens, 0, 500000, null), tokens: keepRaw === null || keepRaw === '' || keepRaw === undefined || !Number.isFinite(Number(keepRaw)) ? null : num(keepRaw, 1000, 1000000, null) },
        inject: {
            story: I.story !== false, storyBudget: num(I.storyBudget, 500, 100000, 6000),
            scene: false, sceneDepth: num(I.sceneDepth, 0, 50, 2),
            headerLang: ['auto', 'ko', 'ja', 'zh', 'en'].includes(I.headerLang) ? I.headerLang : 'auto',
        },
        ui: { theme: ['paper', 'nocturne', 'porcelain', 'studio'].includes(r.ui?.theme) ? r.ui.theme : 'paper' },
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
