// 원문 정리 — 서기에게 보내기 전에 기록에 필요 없는 부분을 걷어 냅니다.
// 추론(reasoning)은 message.extra에 따로 있으므로 mes만 쓰면 자동으로 빠집니다.

/** 사용자 규칙(한 줄에 하나)을 정규식으로 바꿉니다. 잘못된 줄은 errors에 모읍니다. */
export function parseRules(text) {
    const rules = [], errors = [];
    for (const line of String(text || '').split('\n')) {
        const t = line.trim();
        if (!t) continue;
        try {
            const m = t.match(/^\/(.+)\/([a-z]*)$/s);
            rules.push(m ? new RegExp(m[1], m[2].includes('g') ? m[2] : m[2] + 'g') : new RegExp(t, 'g'));
        } catch (e) { errors.push(`${t}: ${e.message}`); }
    }
    return { rules, errors };
}

/**
 * @param {string} text
 * @param {{stripCodeBlocks?:boolean, rules?:RegExp[]}} opt
 */
export function cleanText(text, { stripCodeBlocks = true, rules = [] } = {}) {
    let s = String(text ?? '');
    s = s.replace(/<(think|thinking|reasoning)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    // 선택지 블록: 고르지 않은 선택지는 없던 일입니다.
    s = s.replace(/<details\b[\s\S]*?<\/details>/gi, '');
    s = s.replace(/<(choices|choice|menu|status|statusbar|style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    if (stripCodeBlocks) s = s.replace(/```[\s\S]*?```/g, '');
    s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
    s = s.replace(/<img\b[^>]*>/gi, '');
    s = s.replace(/<br\s*\/?>/gi, '\n');
    // 남은 태그는 글자만 남깁니다. <OOC: …> 같은 꺾쇠 메모도 여기서 빠집니다.
    s = s.replace(/<\/?[a-zA-Z][^>]*>/g, '');
    for (const r of rules) { r.lastIndex = 0; s = s.replace(r, ''); }
    return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 짧고 빠른 문자열 지문(FNV-1a 32bit). 기록한 원문이 바뀌었는지 확인하는 데 씁니다. */
export function hash(str) {
    let h = 0x811c9dc5;
    const s = String(str ?? '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
}
