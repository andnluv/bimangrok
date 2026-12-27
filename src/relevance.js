// 서기에게 보여 줄 기존 항목의 일부만 원문과 겹치는 단어로 우선합니다.
// 단어가 같다는 이유로 기억을 변경하거나 복선을 종료하지 않습니다.
export function relevantItems(items, excerpt, limit) {
    if (!excerpt || !limit) return [];
    const terms = text => new Set(String(text).toLowerCase().match(/[a-z]{4,}|[가-힣]{2,}|[\p{Script=Han}]{2,}|\d{2,}/gu) || []);
    const keys = terms(excerpt);
    const scores = items.map(item => ({ item, score: [...terms(item.text)].filter(t => keys.has(t)).length }));
    return scores.filter(x => x.score).sort((a, b) => b.score - a.score).slice(0, limit).map(x => x.item);
}
