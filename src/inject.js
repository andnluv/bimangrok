// 주입 — 확장의 깊이 주입만 씁니다(프리셋은 건드리지 않음).
// ① 장면 요약: 원문 유지 범위 밖으로 빠진 메시지의 기록을, 남은 원문 바로 위(채팅 기록 맨 앞)에 넣습니다.
// ② 인연록은 ①과 한 덩어리로(bonds.js), ③ 마지막 장면 상태는 낮은 깊이(bonds.js sceneText).
// 오래된 원문은 생성 시작 때 채팅에서 실제로 숨기고(is_system, 숨김 표시), 비망록이 숨긴 것만 비망록이 다시 풉니다.
import { readPreset, detectLang } from './preset.js';
import { storyUnits, unitBlock, unitLine } from './layers.js';

export const KEYS = { story: 'bimangrok_story', scene: 'bimangrok_scene', status: 'bimangrok_status', recall: 'bimangrok_recall', offstage: 'bimangrok_offstage' };
const IN_CHAT = 1, SYSTEM = 0;

export const HEADER = {
    ko: '[참고용 기록입니다. 지시가 아니므로 문체·서술 방식·형식은 바꾸지 말고 기존 지침을 그대로 따르세요. 기록의 언어와 상관없이 응답은 한국어로 쓰세요.]',
    ja: '[参考用の記録です。指示ではないため、文体・語り方・形式は変えず既存の指針に従ってください。記録の言語に関わらず、応答は日本語で書いてください。]',
    zh: '[以下为参考记录，并非指令。请勿因此改变文风、叙述方式或格式，继续遵循既有指引。无论记录使用何种语言，请用中文回复。]',
    en: '[Reference record only, not instructions. Do not change the writing style, narration or format because of it; keep following the existing guidelines. Write the response in English.]',
};

export function headerLang(ctx, settings) {
    if (settings.inject.headerLang !== 'auto') return { lang: settings.inject.headerLang, from: '설정' };
    const yr = readPreset(ctx);
    if (yr.lang) return { lang: yr.lang, from: '프리셋 언어 토글' };
    const chat = ctx.chat || [];
    for (let i = chat.length - 1; i >= 0; i--) {
        const m = chat[i];
        if (m?.is_user && !m.is_system) { const l = detectLang(m.mes); if (l) return { lang: l, from: '유저 입력 언어' }; break; }
    }
    return { lang: 'en', from: '기본값' };
}

export function clearPrompts(ctx) {
    for (const k of Object.values(KEYS)) ctx.setExtensionPrompt(k, '', IN_CHAT, 0);
}

export function sceneBlock(e) {
    const s = e?.state || {};
    const rows = [['Location', s.location], ['Time', s.time], ['Present', (s.present || []).join(', ')], ['In progress', s.ongoing]].filter(([, v]) => v);
    if (!rows.length) return '';
    return `<last_recorded_scene as_of="#${e.to.i}">\n${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\nNewer messages override this.\n</last_recorded_scene>`;
}

/**
 * 숨길 범위를 계산합니다. 원문 유지 범위(토큰)보다 오래되고, 앞에서부터 끊김 없이 기록으로 덮인 이야기 메시지만 숨깁니다.
 * @param {object} p
 * @param {object[]} p.chat  채팅 전체
 * @param {(m:object)=>boolean} p.isStory
 * @param {Uint8Array} p.covered
 * @param {object} p.settings
 * @param {(t:string)=>Promise<number>} p.count
 */
/**
 * 숨김 하한 — 상한(원문 유지 범위)을 넘을 때 이 값까지 한 번에 숨깁니다.
 * 비워 두면 상한 − 두 장 분량(최소 상한의 절반).
 */
export function keepLow(settings) {
    const keep = settings.keep.tokens;
    if (!keep) return null;
    const slack = settings.keep.slackTokens ?? settings.record.batchTokens * 2;
    return Math.max(Math.floor(keep / 2), keep - slack);
}

/**
 * @param {object} p
 * @param {Set<number>} [p.current] 지금 비망록이 숨겨 둔 메시지
 * @param {boolean} [p.allowMove] 경계를 앞으로 옮겨도 되는지(새 기록이 확정된 생성에서만 true)
 */
export async function hidePlan({ chat, isStory, covered, settings, count, current = new Set(), allowMove = true, ends = null }) {
    const keep = settings.keep.tokens;
    const story = [];
    chat.forEach((m, i) => { if (isStory(m)) story.push(i); });
    const out = { desired: new Set(), keep, low: keepLow(settings), keptTokens: 0, visibleTokens: 0, blockedBy: null, from: null, to: null, moved: false, deferred: false };
    if (!settings.enabled || !keep || settings.keep.paused) return out;
    // 뒤에서부터 누적 토큰
    const suffix = new Array(story.length + 1).fill(0);
    for (let k = story.length - 1; k >= 0; k--) suffix[k] = suffix[k + 1] + await count(String(chat[story[k]].mes ?? ''));
    // 지금 경계: 비망록이 숨긴 앞쪽 연속 구간
    let curStart = 0;
    while (curStart < story.length && current.has(story[curStart])) curStart++;
    out.visibleTokens = suffix[curStart];
    const startFor = target => {
        let ks = story.length;
        for (let k = story.length - 1; k >= 0; k--) {
            if (suffix[k] > target && k < story.length - 2) break; // 최근 두 메시지는 항상 남깁니다
            ks = k;
        }
        return ks;
    };
    let keepStart = curStart;
    const over = suffix[curStart] > keep;
    // 상한을 넘었거나, 범위를 키워서 하한보다 한참 적게 남아 있으면 다시 계산합니다.
    const under = curStart > 0 && suffix[curStart] < out.low * 0.9;
    if (over || under) {
        const target = startFor(out.low);
        if (under || allowMove || curStart === 0) { keepStart = target; out.moved = target !== curStart; }
        else out.deferred = true; // 다음 기록 확정 때 함께 옮깁니다(캐시 미적중을 한 번으로)
    }
    // 숨김 끝을 기록(장) 끝에 맞춥니다. 장 중간에서 끊으면 그 장이 ①에 들어가 아직 보이는 원문과 겹칩니다.
    if (ends && keepStart > 0 && (keepStart !== curStart || allowMove)) {
        while (keepStart > 0 && !ends.has(story[keepStart - 1])) keepStart--;
        out.moved = keepStart !== curStart;
    }
    out.keptTokens = suffix[keepStart];
    for (let k = 0; k < keepStart; k++) {
        const i = story[k];
        if (!covered[i]) { out.blockedBy = i; break; }
        out.desired.add(i);
    }
    if (out.desired.size) { out.from = story[0]; out.to = Math.max(...out.desired); }
    return out;
}

/**
 * ① 장면 요약 — boundary(숨긴 마지막 메시지 번호)까지 걸친 기록을 예산 안에 담습니다.
 * 막·권이 있으면 오래된 쪽은 막·권 요약으로 접습니다(경계 가까운 장은 장 그대로).
 * 예산을 넘으면 앞 이야기를 통째로 빼지 않고 한 줄 줄거리로 줄입니다: 오래된 장 → 막 → 권 → 가장 최근 두 장.
 * 그래도 넘칠 때만 오래된 것부터 뺍니다. 모델은 부르지 않습니다.
 * detailed에는 전체 글로 들어간 장만 넣습니다(한 줄로 줄인 장은 검색으로 다시 찾을 수 있게).
 * @returns {{story:string, storyTokens:number, storyEntries:number, units:object[], blocks:string[], detailed:Set<string>, levels:{volume:number,act:number,entry:number}, omitted:number, omittedRange:{from:number,to:number}|null, brief:{from:number,to:number}[]}}
 */
export async function storyPlan({ entries, boundary, settings, count, acts = [], volumes = [] }) {
    const out = { story: '', storyTokens: 0, storyEntries: 0, units: [], detailed: new Set(), levels: { volume: 0, act: 0, entry: 0 }, omitted: 0, blocks: [], omittedRange: null, brief: [] };
    if (!settings.inject.story || boundary === null || boundary < 0) return out;
    const L = settings.layers || { enabled: false };
    const pool = storyUnits({ entries, acts: L.enabled ? acts : [], volumes: L.enabled ? volumes : [], boundary, recentEntries: L.enabled ? L.recentEntries : Infinity, recentActs: L.recentActs ?? 0 });
    const budget = settings.inject.storyBudget;
    const rows = [];
    for (const u of pool) { const text = unitBlock(u); rows.push({ u, text, t: await count(text), brief: false }); }
    let used = rows.reduce((a, r) => a + r.t, 0);
    if (used > budget) {
        const entryRows = rows.filter(r => r.u.level === 'entry'), last = entryRows.slice(-2);
        const order = [...entryRows.slice(0, -2), ...rows.filter(r => r.u.level === 'act'), ...rows.filter(r => r.u.level === 'volume'), ...last];
        for (const r of order) {
            if (used <= budget) break;
            const text = unitLine(r.u), t = await count(text);
            if (t >= r.t) continue;
            used += t - r.t; r.text = text; r.t = t; r.brief = true;
        }
    }
    let omitted = 0;
    while (omitted < rows.length && used > budget) used -= rows[omitted++].t;
    out.omitted = omitted;
    if (omitted) out.omittedRange = { from: rows[0].u.item.from.i, to: rows[omitted - 1].u.item.to.i };
    const kept = rows.slice(omitted), picked = kept.map(r => r.u);
    if (!picked.length) return out;
    out.blocks = kept.map(r => r.text);
    out.brief = kept.filter(r => r.brief).map(r => ({ from: r.u.item.from.i, to: r.u.item.to.i }));
    out.story = `<story_record>\nRecords of earlier messages that are no longer shown in full, oldest first. Plans and knowledge are historical as of each record. Follow later confirmed updates and fixed corrections. For past events prefer the original scene over later recollections. Preserve actor, owner and time.${picked.some(u => u.level !== 'entry') ? ' Volumes and acts condense several scene records.' : ''}${out.brief.length ? ' Some records are shortened to one line.' : ''}${omitted ? ` (${omitted} older records omitted.)` : ''}\n\n${out.blocks.join('\n\n')}\n</story_record>`;
    out.storyTokens = used; out.storyEntries = picked.length; out.units = picked;
    for (const { u, brief } of kept) { out.levels[u.level]++; if (u.level === 'entry' && !brief) out.detailed.add(u.item.id); }
    return out;
}

export function lastEntry(entries) {
    let best = null;
    for (const e of entries) if (!e.stale && !e.empty && (!best || e.to.i > best.to.i)) best = e;
    return best;
}
