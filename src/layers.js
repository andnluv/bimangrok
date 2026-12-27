// 계층 요약 — 장(기록 하나) → 막 → 권.
// 막: 이어진 장 몇 개를 장소·시간 전환에서 끊어 묶습니다. 성적 장면이 이어지는 중에는 끊지 않습니다.
// 권: 막 몇 개를 묶습니다.
// 막·권은 diary.acts / diary.volumes에 따로 저장하고, 묶은 장(막)의 지문(src)이 바뀌면 낡음으로 보고 다시 만듭니다.
import { hash } from './clean.js';
import { stripThinking } from './scribe.js';
import { logline } from './reading.js';

const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const live = e => e && !e.empty && !e.stale;

/** 묶을 대상의 지문 — 제목·요약이 바뀌면 바뀝니다. */
export const srcHash = items => hash(items.map(x => `${x.id}|${x.title || ''}|${x.summary || ''}`).join('␞'));

/** 이 장 뒤에서 막을 끊어도 되는지 */
export function canBreakAfter(e, next) {
    const st = e?.state || {};
    const intimate = (e?.bonds || []).some(b => b?.intimacy);
    if (intimate && st.continues !== false) return false; // 성적 장면 진행 중
    if (st.continues === false) return true;               // 장면이 끝남
    const a = norm(st.location), b = norm(next?.state?.location);
    if (a && b && a !== b) return true;                    // 장소가 바뀜
    const ta = norm(st.time), tb = norm(next?.state?.time);
    return !!(ta && tb && ta !== tb && !tb.includes(ta) && !ta.includes(tb) && /day|night|morning|evening|dawn|next|날|밤|아침|저녁|日|夜|朝/i.test(tb));
}

/**
 * 아직 막에 들지 않은 장을 막으로 나눕니다(계산만). 마지막 막은 뒤에 장이 하나 더 있어야 닫습니다(경계 확정).
 * @returns {Array<object[]>} 새로 만들 막마다 장 목록
 */
export function planActs(entries, acts, { actMin = 3, actMax = 8, frontier = Infinity } = {}) {
    const used = new Set((acts || []).filter(a => !a.stale).flatMap(a => a.entryIds));
    const list = entries.filter(live).sort((a, b) => a.from.i - b.from.i);
    const out = [];
    let cur = [];
    // 앞뒤가 막으로 막힌 빈틈(중간 장을 다시 기록해 막이 지워진 곳 등)은 경계가 정해져 있으므로 바로 묶습니다.
    // 두 장 이상이면 막으로, 한 장뿐이면 장 그대로 둡니다. 길면 actMax 안에서 고르게 나눕니다.
    const closeGap = () => {
        if (cur.length >= 2) {
            const n = Math.ceil(cur.length / actMax), size = Math.ceil(cur.length / n);
            for (let k = 0; k < cur.length; k += size) { const part = cur.slice(k, k + size); if (part.length >= 2) out.push(part); }
        }
        cur = [];
    };
    for (let k = 0; k < list.length; k++) {
        if (used.has(list[k].id)) { closeGap(); continue; }
        if (list[k].from.i >= frontier) break; // ①에서 장 그대로 들어갈 최근 회는 막에 넣지 않습니다(막이 통째로 못 접히는 것을 막음)
        if (k === list.length - 1) break; // 마지막 막은 뒤에 장이 하나 더 있어야 닫습니다(경계 확정)
        cur.push(list[k]);
        if (used.has(list[k + 1].id)) continue; // 다음이 막이면 빈틈으로 처리
        const brk = cur.length >= actMin && canBreakAfter(list[k], list[k + 1]);
        if (brk || cur.length >= actMax) { out.push(cur); cur = []; }
    }
    return out;
}

/** 아직 권에 들지 않은 막을 volSize개씩 묶습니다(다 찬 것만). */
export function planVolumes(acts, volumes, { volSize = 5 } = {}) {
    const used = new Set((volumes || []).filter(v => !v.stale).flatMap(v => v.actIds));
    const free = (acts || []).filter(a => !a.stale && !used.has(a.id)).sort((a, b) => a.from.i - b.from.i);
    const out = [];
    for (let k = 0; k + volSize <= free.length; k += volSize) out.push(free.slice(k, k + volSize));
    return out;
}

/**
 * 막·권의 번호를 지금 장에 맞추고, 묶은 것이 바뀌었으면 낡음으로 표시합니다.
 * 낡은 막은 지우고(다시 묶음), 그 막이 든 권도 지웁니다.
 * @returns {number} 지운 수
 */
export function resolveLayers(diary) {
    diary.acts ||= []; diary.volumes ||= [];
    const byId = new Map(diary.entries.map(e => [e.id, e]));
    let dropped = 0;
    diary.acts = diary.acts.filter(a => {
        const es = a.entryIds.map(id => byId.get(id));
        if (es.some(e => !live(e)) || srcHash(es) !== a.src) { dropped++; return false; }
        a.from = { i: es[0].from.i }; a.to = { i: es.at(-1).to.i };
        return true;
    });
    const actById = new Map(diary.acts.map(a => [a.id, a]));
    diary.volumes = diary.volumes.filter(v => {
        const as = v.actIds.map(id => actById.get(id));
        if (as.some(a => !a) || srcHash(as) !== v.src) { dropped++; return false; }
        v.from = { i: as[0].from.i }; v.to = { i: as.at(-1).to.i };
        return true;
    });
    diary.acts.sort((a, b) => a.from.i - b.from.i);
    diary.volumes.sort((a, b) => a.from.i - b.from.i);
    return dropped;
}

// ---------- 서기 프롬프트 ----------
export const LAYER_SYSTEM = `You condense records of a long-form roleplay into a higher-level record, so the story can be recalled when the detailed records no longer fit.

Rules:
- Use names instead of guessed pronouns. Preserve actor, recipient, owner and story time. Distinguish observed events from later recollections. Keep the latest confirmed status of plans and who learned what, without turning guesses into facts.
- Write in English. Keep personal names, nicknames, honorifics, terms of address, invented terms and quoted lines exactly as written (Korean, Chinese, Japanese, etc.).
- Keep what matters later: turning points, decisions, promises and conditions, firsts, relationship changes, secrets and who knows them, lasting injuries or changes, important objects, in-story dates. Drop moment-to-moment detail.
- Sexual and violent events are recorded plainly when they matter to the story or the relationship, without euphemism or judgment.
- Do not invent or speculate. Do not add anything that is not in the records.

Return only one JSON object, no code fence:
{"title": "short English title (max 8 words)", "logline": "one English sentence (max 25 words)", "summary": "English past-tense record", "quotes": ["0-3 lines worth remembering, copied verbatim from the given records' remembered lines"]}`;

export function buildLayerPrompt({ kind, items, previous }) {
    const label = kind === 'volume' ? 'acts' : 'scene records';
    const len = kind === 'volume' ? '6-14 sentences' : '4-10 sentences';
    const prev = previous ? `[Previous ${kind} — context only, do not repeat]\n${previous.title}\n${previous.summary}\n\n` : '';
    const body = items.map(x => `#${x.from.i}–#${x.to.i} ${x.title}\n${x.summary}${(x.quotes || []).length ? `\nRemembered lines: ${x.quotes.join(' / ')}` : ''}`).join('\n\n');
    return `${prev}[${kind === 'volume' ? 'Acts' : 'Scene records'} to condense, oldest first, covering #${items[0].from.i}–#${items.at(-1).to.i}]\n${body}\n\n[Task]\nCondense these ${items.length} ${label} into one ${kind} record. "summary": ${len}.`;
}

export function parseLayer(text) {
    let s = stripThinking(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let o;
    try { o = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
    if (!o || typeof o.summary !== 'string' || !o.summary.trim()) return null;
    const str = v => (typeof v === 'string' ? v.trim() : '');
    return {
        title: str(o.title).slice(0, 120) || 'Untitled', logline: str(o.logline).slice(0, 300), summary: o.summary.trim(),
        quotes: Array.isArray(o.quotes) ? o.quotes.filter(q => typeof q === 'string' && q.trim()).map(q => q.trim()).slice(0, 4) : [],
    };
}

export function makeAct(entries, rec, profile = '') {
    return { id: `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, entryIds: entries.map(e => e.id), src: srcHash(entries),
        from: { i: entries[0].from.i }, to: { i: entries.at(-1).to.i }, ...rec, profile, at: Date.now() };
}
export function makeVolume(acts, rec, profile = '') {
    return { id: `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, actIds: acts.map(a => a.id), src: srcHash(acts),
        from: { i: acts[0].from.i }, to: { i: acts.at(-1).to.i }, ...rec, profile, at: Date.now() };
}

/**
 * ①에서 장 그대로 들어가는 최근 회 중 가장 앞 회의 시작 번호. 막은 이보다 앞의 회로만 묶습니다.
 * boundary가 없으면(숨긴 원문 없음) 전체 회 기준으로 셉니다. recentEntries가 0이면 제한 없음.
 */
export function detailFrontier(entries, boundary, recentEntries = 4) {
    if (!recentEntries) return Infinity;
    const pool = entries.filter(e => live(e) && (boundary === null || boundary === undefined || e.from.i <= boundary)).sort((a, b) => a.from.i - b.from.i);
    if (pool.length < recentEntries) return pool[0]?.from.i ?? Infinity;
    return pool.at(-recentEntries).from.i;
}

/** 최근 회(frontier 이후)와 겹쳐서 ①에서 접히지 못하는 막 */
export function overlapActs(acts, entries, frontier) {
    const byId = new Map(entries.map(e => [e.id, e]));
    return (acts || []).filter(a => !a.stale && a.entryIds.some(id => (byId.get(id)?.from.i ?? -1) >= frontier));
}

// ---------- ① 장면 요약에 쓸 단위 ----------
/**
 * 숨긴 구간(boundary까지)의 기록을 가장 굵은 단위로 바꿉니다. 단, 경계에 가까운 최근 장 recentEntries개는 장 그대로,
 * 그 앞 recentActs개 막은 권으로 접지 않고 막 그대로 둡니다. 결정적이라 같은 판·같은 경계면 같은 결과(캐시 유지).
 * @returns {Array<{level:'volume'|'act'|'entry', no:number, item:object}>} 오래된 것부터
 */
export function storyUnits({ entries, acts = [], volumes = [], boundary, recentEntries = 4, recentActs = 2 }) {
    const pool = entries.filter(e => live(e) && e.from.i <= boundary).sort((a, b) => a.from.i - b.from.i);
    const inPool = new Set(pool.map(e => e.id));
    const tail = (list, n) => (n > 0 ? list.slice(-n) : []); // slice(-0)은 전체를 돌려주므로 0을 따로 봅니다
    const detailed = new Set(tail(pool, recentEntries).map(e => e.id));
    const actsOk = acts.filter(a => !a.stale && a.entryIds.every(id => inPool.has(id)) && !a.entryIds.some(id => detailed.has(id)));
    const actNo = new Map(acts.filter(a => !a.stale).sort((a, b) => a.from.i - b.from.i).map((a, k) => [a.id, k + 1]));
    const keepActs = new Set(tail(actsOk, recentActs).map(a => a.id));
    const okIds = new Set(actsOk.map(a => a.id));
    const volsOk = volumes.filter(v => !v.stale && v.actIds.every(id => okIds.has(id) && !keepActs.has(id)));
    const volNo = new Map(volumes.filter(v => !v.stale).sort((a, b) => a.from.i - b.from.i).map((v, k) => [v.id, k + 1]));
    const units = [], done = new Set();
    for (const v of volsOk) { units.push({ level: 'volume', no: volNo.get(v.id), item: v }); for (const aid of v.actIds) done.add(aid); }
    for (const a of actsOk) if (!done.has(a.id)) { units.push({ level: 'act', no: actNo.get(a.id), item: a }); done.add(a.id); }
    const covered = new Set(acts.filter(a => done.has(a.id)).flatMap(a => a.entryIds));
    for (const e of pool) if (!covered.has(e.id)) units.push({ level: 'entry', no: 0, item: e });
    return units.sort((a, b) => a.item.from.i - b.item.from.i);
}

const unitHead = ({ level, no, item: x }) => `### ${level === 'volume' ? `Volume ${no} · ` : level === 'act' ? `Act ${no} · ` : ''}#${x.from.i}–#${x.to.i} · ${x.title}`;
export function unitBlock(u) {
    const x = u.item, q = (x.quotes || []).length ? `\nRemembered lines: ${x.quotes.join(' / ')}` : '';
    return `${unitHead(u)}\n${x.summary}${q}`;
}
/** 한 줄로 줄인 단위 — 한 줄 줄거리, 없으면(예전 기록·가져온 막) 요약의 첫 문장. */
export const unitLine = u => `${unitHead(u)}\n${logline(u.item)}`;

// ---------- 회차 목록(막으로 묶기) ----------
/**
 * 회차를 권·막 아래로 묶습니다. 막에 들지 않은 최근 회는 '진행 중' 묶음.
 * @returns {Array<{kind:'volume'|'act'|'open', no:number, item:object|null, eps:object[]}>} 오래된 것부터, 권은 그 안의 막 묶음을 children에
 */
export function groupEpisodes(eps, acts = [], volumes = []) {
    const liveActs = acts.filter(a => !a.stale).sort((a, b) => a.from.i - b.from.i);
    const epOf = new Map(eps.map(ep => [ep.id, ep]));
    const used = new Set();
    const actGroups = liveActs.map((a, k) => {
        const list = a.entryIds.map(id => epOf.get(id)).filter(Boolean);
        list.forEach(ep => used.add(ep.id));
        return { kind: 'act', no: k + 1, item: a, eps: list };
    });
    const actGroupById = new Map(actGroups.map(g => [g.item.id, g]));
    const out = [], inVol = new Set();
    volumes.filter(v => !v.stale).sort((a, b) => a.from.i - b.from.i).forEach((v, k) => {
        const children = v.actIds.map(id => actGroupById.get(id)).filter(Boolean);
        children.forEach(g => inVol.add(g.item.id));
        out.push({ kind: 'volume', no: k + 1, item: v, eps: [], children });
    });
    for (const g of actGroups) if (!inVol.has(g.item.id)) out.push(g);
    const rest = eps.filter(ep => !used.has(ep.id));
    // 막 사이에 낀 회(낡음 등)는 앞 묶음 뒤에 따로 둡니다
    if (rest.length) out.push({ kind: 'open', no: 0, item: null, eps: rest });
    return out.sort((a, b) => (a.item?.from.i ?? a.eps[0]?.from ?? Infinity) - (b.item?.from.i ?? b.eps[0]?.from ?? Infinity));
}
