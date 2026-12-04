// 기억 본체 저장 — 채팅 파일 밖, 사용자 파일 폴더(data/<사용자>/user/files)에 채팅마다 JSON 하나.
// 채팅에는 chat_metadata.bimangrok = { id, chat } 만 남깁니다(채팅 파일이 커지지 않게).
import { KEY } from './settings.js';
import { emptyBonds } from './bonds.js';
import { emptyPlot } from './plot.js';

export const FORMAT = 'bimangrok/1';

const newId = () => (crypto.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`).replace(/[^a-zA-Z0-9-]/g, '');
const fileName = id => `bimangrok-${id}.json`;

function toBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
}

export function emptyDiary(id, chatId) {
    return { format: FORMAT, id, chat: chatId, createdAt: Date.now(), updatedAt: Date.now(), entries: [], status: { accepts: [], manual: [] }, names: { list: [], pending: [], ignored: [] }, bonds: emptyBonds(), ko: {}, journals: {}, acts: [], volumes: [], plot: emptyPlot(), vectors: {}, changes: [] };
}

export async function readFile(ctx, id) {
    const res = await fetch(`/user/files/${fileName(id)}`, { cache: 'no-store', headers: ctx.getRequestHeaders?.() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`기억 파일을 읽지 못했습니다 (HTTP ${res.status})`);
    const data = await res.json();
    if (!data || data.format !== FORMAT || !Array.isArray(data.entries)) throw new Error('기억 파일 형식이 맞지 않습니다');
    data.status ||= { accepts: [], manual: [] };
    data.names ||= { list: [], pending: [], ignored: [] };
    data.bonds = { ...emptyBonds(), ...(data.bonds || {}) };
    data.ko ||= {};
    data.journals ||= {};
    data.acts ||= [];
    data.volumes ||= [];
    data.plot = { ...emptyPlot(), ...(data.plot || {}) };
    data.vectors ||= {};
    return data;
}

export async function writeFile(ctx, diary) {
    diary.updatedAt = Date.now();
    const res = await fetch('/api/files/upload', {
        method: 'POST',
        headers: ctx.getRequestHeaders(),
        body: JSON.stringify({ name: fileName(diary.id), data: toBase64(JSON.stringify(diary)) }),
    });
    if (!res.ok) throw new Error(`기억 파일을 저장하지 못했습니다 (HTTP ${res.status})`);
}

/**
 * 현재 채팅의 기억을 엽니다.
 * - 처음이면 새 id를 만들어 메타데이터에 적습니다(파일은 첫 기록 때 만듭니다).
 * - 메타데이터의 채팅 이름이 지금과 다르면(분기·이름 변경) resolveMoved로 물어봅니다.
 * @returns {Promise<{diary:object, isNew:boolean} | null>} null이면 이번에는 쓰지 않음
 */
export async function openDiary(ctx, resolveMoved) {
    const chatId = ctx.getCurrentChatId?.();
    if (!chatId) return null;
    const meta = ctx.chatMetadata;
    const tag = meta?.[KEY];
    if (!tag?.id) {
        const id = newId();
        meta[KEY] = { id, chat: chatId };
        ctx.saveMetadataDebounced?.();
        return { diary: emptyDiary(id, chatId), isNew: true };
    }
    let diary = await readFile(ctx, tag.id);
    if (!diary) diary = emptyDiary(tag.id, chatId);
    // 메타데이터가 지금 채팅을 가리켜도 파일 주인이 다른 채팅이면(분기에서 '옮기기'를 고른 원래 채팅 등) 같은 파일을 함께 쓰게 되므로 다시 묻습니다.
    const owner = tag.chat && tag.chat !== chatId ? tag.chat : diary.chat && diary.chat !== chatId ? diary.chat : null;
    if (owner) {
        const choice = await resolveMoved(owner, chatId);
        if (choice === 'copy') {
            const id = newId();
            diary = { ...structuredClone(diary), id, chat: chatId, createdAt: Date.now(), copiedFrom: tag.id };
            meta[KEY] = { id, chat: chatId };
            ctx.saveMetadataDebounced?.();
            await writeFile(ctx, diary);
        } else if (choice === 'move') {
            diary.chat = chatId;
            meta[KEY] = { id: tag.id, chat: chatId };
            ctx.saveMetadataDebounced?.();
            await writeFile(ctx, diary);
        } else {
            return null;
        }
    }
    return { diary, isNew: false };
}
