// 기록 범위 계산과 기록 대기열.
// - 메시지는 채팅 원래 번호(i)로 가리키고, 보낸 시각(send_date)을 같이 적어 두었다가 번호가 밀리면 시각으로 다시 찾습니다.
// - 기록이 덮는 메시지의 정리된 원문 지문(hash)을 보관해, 원문이 바뀌면 그 기록을 '낡음'으로 표시합니다.
// - 확정 범위: 마지막 유저 메시지 앞까지(리롤이 끝나고 다음 입력을 보낸 시점에 확정).
// - 비망록이 숨긴 메시지도 이야기의 일부로 보고 기록·지문 계산에 넣습니다.
import { cleanText, hash, parseRules } from './clean.js';
import { writeRecord } from './scribe.js';
import { stripOOC } from './status.js';

export const HIDE_FLAG = 'bimangrok_hidden';

/** 다락방 textHash와 같은 지문(FNV-1a 36진 + ':' + 길이) */
export function transHash(text) {
    let h = 0x811c9dc5;
    const s = String(text ?? '');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36) + ':' + s.length;
}

/** 글자 수 기반 토큰 어림값: 한중일 글자는 1자≈1토큰, 나머지는 4자≈1토큰 */
export function estimateTokens(text) {
    const s = String(text || '');
    const cjk = (s.match(/[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7a3]/g) || []).length;
    return Math.ceil(cjk + (s.length - cjk) / 4);
}
/** 이야기 메시지: 숨기지 않은 메시지 + 비망록이 숨긴 메시지(사용자가 직접 숨긴 메시지는 빠짐) */
export const isStory = m => !!m && (!m.is_system || m.extra?.[HIDE_FLAG] === true);

export class Recorder {
    /** @param {{getCtx:()=>any, getSettings:()=>any, save:(diary:object)=>Promise<void>, onChange:()=>void, notify:(type:string,msg:string,detail?:string)=>void}} o */
    constructor(o) {
        Object.assign(this, o);
        this.tokenCache = new Map();
        this.cleanCache = new Map();
        this.running = false;
        this.ctrl = null;
        this.progress = null; // {done, total}
    }

    rules() { return parseRules(this.getSettings().record.extraRegex).rules; }

    /** 메시지 하나의 정리된 원문 */
    text(m, rules = this.rules()) {
        const raw = String(m?.mes ?? '');
        const set = this.getSettings().record;
        const key = `${set.stripCodeBlocks ? 1 : 0}|${hash(set.extraRegex)}|${raw.length}|${hash(raw)}`;
        const hit = this.cleanCache.get(key);
        if (hit !== undefined) return hit;
        const out = cleanText(raw, { stripCodeBlocks: set.stripCodeBlocks, rules });
        if (this.cleanCache.size > 8000) this.cleanCache.clear();
        this.cleanCache.set(key, out);
        return out;
    }

    /**
     * 서기에게 보낼 글. 지문(hash)과 달리 설정에 따라 바뀌어도 기록을 낡게 만들지 않습니다.
     * - 유저 글: 다락방 입력 번역을 썼으면 번역 전 원문(ttk_input.original, 보낸 글과 지문이 맞을 때만)
     * - 상태창 규칙의 블록도 뺍니다.
     */
    storyText(m, rules = this.rules()) {
        let raw = String(m?.mes ?? '');
        const ti = m?.extra?.ttk_input;
        if (m?.is_user && this.getSettings().record.useOriginalInput && ti?.original && ti.sent === transHash(raw)) raw = String(ti.original);
        const extra = this.getExtraStrip?.() || [];
        const set = this.getSettings().record;
        // 괄호형 [ooc: …]·(OOC: …)와 줄 맨 앞 ooc: 줄은 서기에게 보내지 않습니다(지문 계산에는 영향 없음).
        return cleanText(stripOOC(raw), { stripCodeBlocks: set.stripCodeBlocks, rules: [...rules, ...extra] });
    }

    async tokens(text) {
        const key = hash(text) + ':' + text.length;
        if (this.tokenCache.has(key)) return this.tokenCache.get(key);
        let n;
        try { n = await this.getCtx().getTokenCountAsync(text); } catch { n = Math.ceil(text.length / 2.5); }
        if (this.tokenCache.size > 5000) this.tokenCache.clear();
        this.tokenCache.set(key, n);
        return n;
    }

    /**
     * 지문용 원문 — 사용자 설정(코드 블록 제거·추가 정규식)과 상관없이 늘 같은 방식으로 정리합니다.
     * 설정을 바꿔도 기록이 '원문이 바뀜'이 되지 않게.
     */
    hashText(m) {
        const raw = String(m?.mes ?? '');
        const key = `h|${raw.length}|${hash(raw)}`;
        const hit = this.cleanCache.get(key);
        if (hit !== undefined) return hit;
        const out = cleanText(raw, { stripCodeBlocks: true, rules: [] });
        if (this.cleanCache.size > 8000) this.cleanCache.clear();
        this.cleanCache.set(key, out);
        return out;
    }

    rangeHash(chat, from, to) {
        const parts = [];
        for (let i = from; i <= to; i++) if (isStory(chat[i])) parts.push(this.hashText(chat[i]));
        return hash(parts.join('␞'));
    }

    /**
     * 기록들의 번호를 지금 채팅에 맞추고, 원문이 바뀐 기록을 낡음으로 표시합니다.
     * @returns {number} 이번에 새로 낡음이 된 기록 수
     */
    resolve(diary) {
        const chat = this.getCtx().chat || [];
        const byDate = new Map(); // 보낸 시각 → 번호들(예전 채팅은 분 단위라 여러 메시지가 같은 시각일 수 있음)
        chat.forEach((m, i) => { if (m?.send_date) (byDate.get(m.send_date) || byDate.set(m.send_date, []).get(m.send_date)).push(i); });
        // 보낸 시각이 없는 메시지는 null끼리 같은 것으로 봅니다.
        const dateAt = i => chat[i]?.send_date ?? null;
        const find = ref => (chat[ref.i] && dateAt(ref.i) === (ref.date ?? null) ? ref.i : byDate.get(ref.date)?.[0]);
        let newlyStale = 0;
        for (const e of diary.entries) {
            const from0 = e.from.i, to0 = e.to.i;
            const f = find(e.from), t = find(e.to);
            let stale = false;
            if (f === undefined || t === undefined || t < f) stale = true;
            else {
                e.from.i = f; e.to.i = t;
                stale = this.rangeHash(chat, f, t) !== e.hash;
            }
            // 같은 시각이 여럿이면 길이와 원문 지문이 맞는 자리를 찾습니다.
            if (stale) {
                const len = to0 - from0;
                const hit = (byDate.get(e.from.date) || []).find(i => dateAt(i + len) === (e.to.date ?? null) && this.rangeHash(chat, i, i + len) === e.hash);
                if (hit !== undefined) { e.from.i = hit; e.to.i = hit + len; stale = false; }
            }
            if (stale && !e.stale) newlyStale++;
            e.stale = stale;
        }
        diary.entries.sort((a, b) => a.from.i - b.from.i);
        return newlyStale;
    }

    /** 덮인 메시지 표시(낡은 기록은 덮지 않음) */
    coverage(diary) {
        const chat = this.getCtx().chat || [];
        const covered = new Uint8Array(chat.length);
        for (const e of diary.entries) {
            if (e.stale) continue;
            for (let i = Math.max(0, e.from.i); i <= Math.min(chat.length - 1, e.to.i); i++) covered[i] = 1;
        }
        return covered;
    }

    /** 확정 한계(이 번호 앞까지만 기록) */
    confirmLimit() {
        const chat = this.getCtx().chat || [];
        for (let i = chat.length - 1; i >= 0; i--) if (isStory(chat[i]) && chat[i].is_user) return i;
        return 0;
    }

    /**
     * 밀린 양: 확정 범위 안에서 덮이지 않은 메시지 수와 토큰(어림값).
     * 토크나이저는 메시지마다 서버에 묻기 때문에, 수천 개가 밀린 채팅에서 몇 분씩 걸리지 않도록 글자 수로 어림합니다.
     */
    async pending(diary) {
        const chat = this.getCtx().chat || [], covered = this.coverage(diary), limit = this.confirmLimit(), rules = this.rules();
        let count = 0, tokens = 0;
        for (let i = 0; i < limit; i++) {
            if (!isStory(chat[i]) || covered[i]) continue;
            count++; tokens += estimateTokens(this.text(chat[i], rules));
        }
        return { count, tokens, limit, estimated: true };
    }

    /**
     * 다음에 기록할 한 장. 가장 앞의 빈 곳부터, 한 장 분량만큼(끝은 되도록 캐릭터 응답에서) 자릅니다.
     * @returns {Promise<null | {from:number,to:number,lines:string[],tokens:number,full:boolean}>}
     */
    async nextBatch(diary, from = 0) {
        const chat = this.getCtx().chat || [], covered = this.coverage(diary), limit = this.confirmLimit(), rules = this.rules();
        const size = this.getSettings().record.batchTokens;
        let start = -1;
        for (let i = from; i < limit; i++) if (isStory(chat[i]) && !covered[i]) { start = i; break; }
        if (start < 0) return null;
        const lines = [];
        let tokens = 0, end = start, full = false;
        for (let i = start; i < limit; i++) {
            const m = chat[i];
            if (!isStory(m)) continue;
            if (covered[i]) { full = true; break; } // 뒤가 이미 기록된 빈틈은 장이 덜 차도 채웁니다
            const t = this.storyText(m, rules);
            end = i;
            if (t) { lines.push(`#${i} ${m.name || (m.is_user ? 'User' : 'Character')}: ${t}`); tokens += await this.tokens(t); }
            if (tokens >= size && !m.is_user) { full = true; break; }
            if (tokens >= size * 1.5) { full = true; break; }
        }
        return { from: start, to: end, lines, tokens, full };
    }

    previousEntry(diary, before) {
        let best = null;
        for (const e of diary.entries) if (!e.stale && e.to.i < before && (!best || e.to.i > best.to.i)) best = e;
        return best;
    }

    stop() { this.ctrl?.abort(); }

    /**
     * 대기열 실행.
     * @param {object} diary
     * @param {{force?:boolean, max?:number}} opt force: 장이 덜 찼어도 확정 범위 끝까지 기록
     */
    async run(diary, { force = false, max = Infinity, from = 0 } = {}) {
        if (this.running) return 0;
        this.running = true;
        this.ctrl = new AbortController();
        let done = 0;
        this.lastError = null;
        try {
            const p = await this.pending(diary);
            const size = this.getSettings().record.batchTokens;
            this.progress = { done: 0, total: Math.max(1, Math.min(max, Math.ceil(p.tokens / size))) };
            this.onChange();
            const chatId = this.getCtx().getCurrentChatId?.();
            const signal = this.ctrl.signal;
            while (done < max && !signal.aborted) {
                const batch = await this.nextBatch(diary, from);
                if (!batch || (!batch.full && !force)) break;
                if (!batch.lines.length) {
                    // 이미지만 있는 메시지처럼 기록할 글이 없는 구간은 빈 기록으로 덮어 둡니다(주입하지 않음).
                    this.addEntry(diary, batch, { title: '(empty)', summary: '', quotes: [], state: {}, empty: true }, '');
                    await this.save(diary);
                    continue;
                }
                const prev = this.previousEntry(diary, batch.from);
                const { record, profileId } = await writeRecord(this.getCtx(), this.getSettings(), { previous: prev, lines: batch.lines, from: batch.from, to: batch.to, ...(this.getRoster?.(batch) || {}) }, signal);
                // 기다리는 사이 채팅이 바뀌었거나 [중지]를 눌렀으면 버립니다(지금 연결은 호출 자체를 끊지 못하므로 결과를 버림).
                if (this.getCtx().getCurrentChatId?.() !== chatId || signal.aborted) break;
                const { names, ...rest } = record;
                const entry = this.addEntry(diary, batch, rest, profileId);
                this.onRecorded?.(diary, entry, names || []);
                await this.save(diary);
                done++;
                this.progress = { done, total: Math.max(this.progress.total, done) };
                this.onChange();
            }
        } catch (e) {
            if (e?.kind !== 'aborted') { this.lastError = e; this.notify('error', e?.message || String(e), e?.detail); }
        } finally {
            this.running = false; this.ctrl = null; this.progress = null;
            this.onChange();
        }
        return done;
    }

    addEntry(diary, batch, record, profileId) {
        const chat = this.getCtx().chat;
        const entry = {
            id: `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
            from: { i: batch.from, date: chat[batch.from]?.send_date ?? null },
            to: { i: batch.to, date: chat[batch.to]?.send_date ?? null },
            hash: this.rangeHash(chat, batch.from, batch.to),
            tokens: batch.tokens,
            ...record,
            profile: profileId,
            at: Date.now(),
            stale: false,
        };
        // 이 범위와 겹치는 낡은 기록은 새 기록으로 바꿉니다.
        diary.entries = diary.entries.filter(e => !(e.stale && e.from.i <= batch.to && e.to.i >= batch.from));
        diary.entries.push(entry);
        diary.rev = (diary.rev || 0) + 1; // 기억 판 번호 — 주입 블록은 이 값이 바뀔 때만 다시 만듭니다
        diary.entries.sort((a, b) => a.from.i - b.from.i);
        return entry;
    }
}
