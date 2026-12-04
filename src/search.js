// Voyage 검색 — 숨긴 구간의 기록 중 지금 장면과 닮은 것을 찾아 따로 넣습니다.
// 브라우저에서 Voyage API를 바로 부릅니다(CORS가 막히면 오류를 알리고 이번에는 넣지 않음).
// 기록 벡터는 기억 파일(diary.vectors)에 8비트로 줄여 저장합니다(기록 하나에 수백 바이트).
import { hash } from './clean.js';

export const VOYAGE_URL = 'https://api.voyageai.com/v1/embeddings';
export const MODELS = ['voyage-3.5-lite', 'voyage-3.5', 'voyage-3-large'];

export class SearchError extends Error {
    constructor(message, detail = '') { super(message); this.detail = detail; }
}

export const docText = e => [e.title, e.summary, ...(e.quotes || [])].filter(Boolean).join('\n');
export const docHash = e => `${hash(docText(e))}:${docText(e).length}`;

/** 정규화한 벡터를 -127..127 정수로 줄여 base64로 */
export function packVec(v) {
    let n = 0;
    for (const x of v) n += x * x;
    n = Math.sqrt(n) || 1;
    const b = new Int8Array(v.length);
    for (let k = 0; k < v.length; k++) b[k] = Math.max(-127, Math.min(127, Math.round((v[k] / n) * 127)));
    let s = '';
    for (const x of new Uint8Array(b.buffer)) s += String.fromCharCode(x);
    return btoa(s);
}
export function unpackVec(s) {
    const bin = atob(s), b = new Int8Array(bin.length);
    for (let k = 0; k < bin.length; k++) b[k] = (bin.charCodeAt(k) << 24) >> 24;
    return b;
}
/** 코사인 유사도(정규화된 정수 벡터 둘, 또는 정수 벡터와 실수 쿼리) */
export function cosine(a, b) {
    let d = 0, na = 0, nb = 0;
    const n = Math.min(a.length, b.length);
    for (let k = 0; k < n; k++) { d += a[k] * b[k]; na += a[k] * a[k]; nb += b[k] * b[k]; }
    return na && nb ? d / Math.sqrt(na * nb) : 0;
}

/**
 * Voyage 호출.
 * @param {{apiKey:string, model:string, dims:number}} S
 * @param {string[]} input
 * @param {'document'|'query'} type
 * @returns {Promise<number[][]>}
 */
export async function embed(S, input, type, { fetchFn = globalThis.fetch, timeoutMs = 15000 } = {}) {
    if (!S.apiKey) throw new SearchError('Voyage API 키가 없습니다. 설정 → 검색에 넣어 주세요.');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    let res;
    try {
        res = await fetchFn(VOYAGE_URL, {
            method: 'POST', signal: ctrl?.signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${S.apiKey}` },
            body: JSON.stringify({ input, model: S.model, input_type: type, output_dimension: S.dims, truncation: true }),
        });
    } catch (e) {
        throw new SearchError(ctrl?.signal.aborted ? 'Voyage 응답이 없습니다(시간 초과)' : 'Voyage에 연결하지 못했습니다. 브라우저가 직접 호출을 막았을(CORS) 수 있습니다.', String(e?.message || e));
    } finally { if (timer) clearTimeout(timer); }
    if (!res.ok) {
        let detail = '';
        try { detail = (await res.text()).slice(0, 300); } catch { /* 없음 */ }
        throw new SearchError(res.status === 401 ? 'Voyage API 키가 맞지 않습니다' : res.status === 429 ? 'Voyage 호출 한도에 걸렸습니다' : `Voyage 오류 (HTTP ${res.status})`, detail);
    }
    const data = await res.json();
    const rows = Array.isArray(data?.data) ? [...data.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)) : [];
    if (rows.length !== input.length || !rows.every(r => Array.isArray(r.embedding))) throw new SearchError('Voyage 응답 형식이 맞지 않습니다');
    return rows.map(r => r.embedding);
}

/** 벡터가 없거나(또는 글이 바뀌어) 다시 만들어야 할 기록 */
export function missingVectors(diary, S) {
    const vs = diary.vectors || {};
    const tag = `${S.model}/${S.dims}`;
    return diary.entries.filter(e => !e.empty && !e.stale && (vs[e.id]?.h !== docHash(e) || vs[e.id]?.m !== tag));
}

/** 기록 벡터를 채웁니다(한 번에 64개씩). 지운 기록의 벡터는 버립니다. @returns 새로 만든 수 */
export async function indexEntries(diary, S, opt = {}) {
    diary.vectors ||= {};
    const ids = new Set(diary.entries.map(e => e.id));
    for (const k of Object.keys(diary.vectors)) if (!ids.has(k)) delete diary.vectors[k];
    const todo = missingVectors(diary, S);
    let n = 0;
    for (let k = 0; k < todo.length; k += 64) {
        const part = todo.slice(k, k + 64);
        const vecs = await embed(S, part.map(docText), 'document', opt);
        part.forEach((e, j) => { diary.vectors[e.id] = { h: docHash(e), m: `${S.model}/${S.dims}`, v: packVec(vecs[j]) }; });
        n += part.length;
    }
    return n;
}

/** 지금 장면을 묻는 글: 마지막 유저 입력 + 직전 응답 끝부분 */
export function queryText(chat, { isStory, userText = m => m.mes, maxChars = 1500 } = {}) {
    const parts = [];
    for (let i = chat.length - 1; i >= 0 && parts.length < 2; i--) {
        const m = chat[i];
        if (!isStory(m)) continue;
        const t = String(m.is_user ? userText(m) : m.mes || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        if (t) parts.unshift(m.is_user ? t.slice(-900) : t.slice(-600));
    }
    return parts.join('\n').slice(-maxChars);
}

/**
 * 후보 기록 중 쿼리와 닮은 것 topK개(minScore 이상).
 * @param {object[]} candidates 기록
 */
export function rank(diary, candidates, qvec, { topK = 3, minScore = 0.35 } = {}) {
    const out = [];
    for (const e of candidates) {
        const v = diary.vectors?.[e.id];
        if (!v || v.h !== docHash(e)) continue;
        out.push({ e, score: cosine(unpackVec(v.v), qvec) });
    }
    return out.filter(x => x.score >= minScore).sort((a, b) => b.score - a.score).slice(0, topK);
}

export function recallText(hits) {
    if (!hits.length) return '';
    const rows = [...hits].sort((a, b) => a.e.from.i - b.e.from.i).map(({ e }) => `### #${e.from.i}–#${e.to.i} · ${e.title}\n${e.summary}${(e.quotes || []).length ? `\nRemembered lines: ${e.quotes.join(' / ')}` : ''}`);
    return `<recalled_records>\nEarlier records that relate to the current scene, retrieved by similarity. Background only; the story record above stays authoritative for order.\n\n${rows.join('\n\n')}\n</recalled_records>`;
}
