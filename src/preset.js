// 프리셋 토글 읽기 — 읽기만 하고 고치지 않습니다.
// 채팅 완성(Chat Completion) 프리셋의 전역 순서(character_id 100001)에서 켜진 항목을 봅니다.

const LANG_PATTERNS = [['ko', /ko|kor|한/i], ['ja', /ja|jp|jpn|日/i], ['zh', /zh|cn|chi|中/i], ['en', /en|eng|英/i]];

export function langFromCode(code) {
    for (const [lang, re] of LANG_PATTERNS) if (re.test(String(code || ''))) return lang;
    return null;
}

export function readPreset(ctx) {
    const s = ctx.chatCompletionSettings;
    const empty = { found: false, lang: null, choices: false, slowEvents: false, npcLead: false, documents: false, ids: [] };
    if (!s || ctx.mainApi !== 'openai') return empty;
    const orders = Array.isArray(s.prompt_order) ? s.prompt_order : [];
    const order = (orders.find(o => String(o?.character_id) === '100001') || orders.at(-1))?.order || [];
    const prompts = new Map((Array.isArray(s.prompts) ? s.prompts : []).map(p => [p?.identifier, p]));
    const on = order.filter(o => o?.enabled && o.identifier).map(o => o.identifier);
    const yr = on.filter(id => id.startsWith('yr-'));
    if (!yr.length) {
        // 언어 토글이 없는 프리셋: 켜진 지침 본문의 출력 언어 문장을 봅니다.
        for (const id of on) {
            const m = String(prompts.get(id)?.content || '').match(/\bWrite the (?:main RP prose|output) in (?:Simplified |Traditional )?(Korean|Japanese|Chinese|English)\b/);
            if (m) return { ...empty, lang: { Korean: 'ko', Japanese: 'ja', Chinese: 'zh', English: 'en' }[m[1]] };
        }
        return empty;
    }
    const langId = yr.find(id => id.startsWith('yr-output-lang_'));
    const isChoice = id => /choice|select/i.test(id) || /선택지/.test(prompts.get(id)?.name || '');
    return {
        found: true,
        lang: langId ? langFromCode(langId.slice('yr-output-lang_'.length)) : null,
        choices: yr.some(isChoice),
        slowEvents: yr.includes('yr-progress-slow_events'),
        npcLead: yr.includes('yr-progress-npc_lead'),
        documents: yr.includes('yr-progress-documents'),
        ids: yr,
    };
}

/** 문자 비율로 대략의 언어를 봅니다(유저 입력 언어 판단용). */
export function detectLang(text) {
    const s = String(text || '');
    const count = re => (s.match(re) || []).length;
    const ko = count(/[가-힣]/g), kana = count(/[぀-ヿ]/g), han = count(/[一-鿿]/g), latin = count(/[a-zA-Z]/g);
    if (ko > 5 && ko >= kana && ko * 2 >= han) return 'ko';
    if (kana > 3) return 'ja';
    if (han > 5) return 'zh';
    if (latin > 10) return 'en';
    return null;
}
