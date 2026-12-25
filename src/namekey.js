// 이름 비교용 열쇠 — 같은 인물이 표기 차이로 여러 명으로 갈라지지 않게 합니다(v0.6.7).
// ① 괄호 메모 떼기: 한서(서지) · 韓瑞（瑞之） · Kai [the spy] → 한서 · 韓瑞 · Kai
//    단, 다른 버전을 가리키는 괄호(Rowan (Winter version))는 다른 인물이라 떼지 않습니다(v0.6.17).
// ② 번체 → 간체 접기(비교할 때만): 韓瑞 = 韩瑞, 程遠 = 程远. 표시·저장하는 이름은 바꾸지 않습니다.
// ③ 호칭 떼기: 이미 아는 이름에 호칭이 붙은 경우만(한서 장군 → 한서, 瑞之將軍 → 瑞之, Lord Kai → Kai).
//    모르는 이름에서는 떼지 않습니다(공손무의 '공'처럼 이름 일부일 수 있으므로).

const TS_PAIRS = `趙赵 張张 劉刘 關关 孫孙 馬马 呂吕 諸诸 喬乔 賈贾 許许 龐庞 魯鲁 肅肃 遼辽 雲云 飛飞 權权 堅坚 備备 衛卫 淵渊
蘇苏 黃黄 陸陆 遜逊 鄧邓 維维 楊杨 紹绍 術术 蟬蝉 陳陈 華华 東东 門门 樂乐 進进 韋韦 顏颜 統统 紀纪 靈灵 獻献 漢汉
吳吴 將将 軍军 國国 龍龙 鳳凤 倫伦 豐丰 興兴 衝冲 鄴邺 廣广 閻阎 嚴严 韓韩 龔龚 譚谭 萬万 葉叶 蔣蒋 鄭郑 賀贺 謝谢
錢钱 馮冯 項项 夢梦 蓮莲 憶忆 聽听 愛爱 戀恋 書书 畫画 劍剑 傳传 鳥鸟 魚鱼 齊齐 晉晋 範范 歐欧 陽阳 盧卢 鍾钟 曉晓
寶宝 鈴铃 嬋婵 嬌娇 鶯莺 麗丽 實实 傑杰 偉伟 輝辉 瑩莹 鄒邹 遠远 達达 義义 禮礼 賢贤 錦锦 綺绮 銀银 鐵铁 臺台 灣湾
島岛 嶺岭 閣阁 樓楼 廳厅 寧宁 蕭萧 單单 費费 習习 闞阚 詡诩 禕祎 頤颐 碩硕 遙遥 鬱郁 豔艳 長长 風风 憐怜 鈺钰 瀾澜
澤泽 鏡镜 臨临 環环 繡绣 緣缘 紅红 綠绿 藍蓝 濤涛 嵐岚 蘭兰 鴻鸿 鵬鹏 驍骁 騎骑 駿骏 誠诚 謙谦 讓让 詩诗 婦妇 兒儿
親亲 師师 爺爷 憲宪 軒轩 輕轻 隨随 隱隐 陰阴 雙双 離离 靜静 頌颂 順顺 願愿 顧顾 餘余 館馆 驚惊 體体 髮发 發发 後后
當当 慶庆 應应 懷怀 戰战 擊击 歲岁 歸归 殺杀 氣气 燈灯 爭争 聖圣 舊旧 莊庄 處处 號号 補补 裝装 覺觉 觀观 記记 識识
護护 讀读 變变 貴贵 車车 轉转 輪轮 農农 選选 還还 邊边 鄉乡 醫医 釋释 錄录 開开 間间 陣阵 際际 雞鸡 電电 霧雾 響响
頭头 題题 類类 騰腾 鬧闹 點点 帥帅 異异 齡龄 黨党 麥麦 鬥斗 綿绵 縣县 總总 羅罗 結结 絕绝 經经 終终 紙纸 節节 種种
禪禅 確确 眾众 盡尽 畢毕 現现 獄狱 牆墙 滅灭 時时 會会 斷断 數数 職职 腦脑 臉脸 蟲虫 見见 視视 說说 語语 論论 調调`;

const TS = new Map();
for (const p of TS_PAIRS.split(/\s+/)) if (p.length === 2) TS.set(p[0], p[1]);

/** 번체를 간체로 접습니다(비교용). */
export function foldHan(s) {
    let out = '';
    for (const ch of String(s ?? '')) out += TS.get(ch) ?? ch;
    return out;
}

// 괄호 안이 메모가 아니라 '같은 이름의 다른 인물'을 가리키는 말. 떼면 서로 다른 인물이 한 사람으로 합쳐집니다.
// 잘못 갈라진 이름은 [합치기]로 묶을 수 있지만 잘못 합쳐진 기록은 나눌 수 없어, 이 말들은 남깁니다.
const VARIANT_WORDS = `alter オルタ 얼터|santa サンタ 산타|lily リリィ リリー 릴리|swimsuit 水着 수영복|summer サマー
saber セイバー 세이버|archer アーチャー 아처|lancer ランサー 랜서|rider ライダー 라이더|caster キャスター 캐스터|assassin アサシン 어새신|berserker バーサーカー 버서커
ruler ルーラー 룰러|avenger アヴェンジャー 어벤저|foreigner フォーリナー 포리너|pretender プリテンダー 프리텐더`;
const VARIANT = new Map();
for (const g of VARIANT_WORDS.split(/[|\n]/)) { const w = g.trim().split(/\s+/); for (const x of w) VARIANT.set(x, w[0]); }

/** 괄호 안의 말이 다른 버전 표시면 비교용 말(水着 → swimsuit), 아니면 ''. "Santa Form"·"younger version"도 봅니다. */
export function variantOf(note) {
    const t = String(note ?? '').normalize('NFKC').toLowerCase().trim();
    const m = /^(.+?)\s*(?:version|ver\.?|aspect|버전|バージョン)$/.exec(t);
    const words = (m ? m[1] : t.replace(/\s*(?:form|class|폼|클래스|クラス)$/, '')).split(/[\s·・/]+/).filter(Boolean);
    if (words.length && words.every(w => VARIANT.has(w))) return words.map(w => VARIANT.get(w)).sort().join(' ');
    return m ? m[1] : '';
}

const NOTE = /\s*[([【〔<《]([^)\]】〕>》]*)[)\]】〕>》]\s*/g;
/** 괄호 메모를 뗍니다. 괄호뿐인 이름과 다른 버전 표시(Rowan (Winter version))는 그대로 둡니다. */
export function stripNotes(s) {
    const t = String(s ?? '').normalize('NFKC').trim();
    const out = t.replace(NOTE, (m, x) => (variantOf(x) ? ` (${x.trim()}) ` : ' ')).replace(/\s+/g, ' ').trim();
    return out || t;
}
/** 다른 버전 표시까지 뗀 이름(Rowan (Winter version) → Rowan) */
export function baseName(s) { return stripNotes(s).replace(/\s*\([^)]*\)$/, '') || stripNotes(s); }
/** 이름에 붙은 다른 버전 표시. 괄호 없이도 분명한 말까지 봅니다. */
export function variantIn(s) {
    const t = stripNotes(s), inner = /\(([^)]*)\)$/.exec(t);
    if (inner && variantOf(inner[1])) return variantOf(inner[1]);
    const words = t.toLowerCase().split(/[\s·・]+/);
    return words.length > 1 ? words.map(w => VARIANT.get(w)).filter(w => w === 'alter' || w === 'santa').sort().join(' ') : '';
}

/** 비교용 이름 열쇠 */
export function nameKey(s) {
    return foldHan(stripNotes(s)).replace(/\s*\(([^)]*)\)$/, (m, x) => (variantOf(x) ? ` ${variantOf(x)}` : m)).toLowerCase();
}

// 이름 뒤에 붙는 호칭(한국어·중국어·일본어)과 앞에 붙는 호칭(영어)
const SUFFIX = ['장군', '대장군', '도독', '승상', '공자', '낭자', '아가씨', '도련님', '대인', '선생', '선생님', '선배', '전하', '폐하', '마마', '나리', '님', '씨', '공', '군', '형', '오라버니', '오빠', '언니', '누나', '누님', '형님',
    '将军', '大将军', '都督', '丞相', '公子', '姑娘', '小姐', '大人', '先生', '殿下', '陛下', '主公', '夫人', '兄', '公', '君', '哥', '姐', '妹',
    'さん', '様', 'さま', '殿', 'くん', '君', 'ちゃん', '先輩', '先生'];
const PREFIX = ['lord', 'lady', 'general', 'sir', 'master', 'prince', 'princess', 'king', 'queen', 'mr.', 'mrs.', 'ms.', 'miss', 'dr.', 'captain', 'commander'];
const SUFFIX_KEYS = [...new Set(SUFFIX.map(foldHan))].sort((a, b) => b.length - a.length);
const TITLE_SET = new Set([...SUFFIX_KEYS, ...PREFIX, '主公', '主上', '大哥', '哥哥', '姐姐', '妹妹', '夫君', '娘子']);
/** 호칭뿐인 말인지(주공·장군·Lord 등) — 이름 찾기에서 흔한 호칭으로 엉뚱한 인물을 잡지 않게. */
export function isBareTitle(s) { return TITLE_SET.has(nameKey(s)); }

/**
 * 호칭을 떼서 이미 아는 이름이 되면 그 열쇠를, 아니면 null.
 * @param {string} name
 * @param {(key:string)=>boolean} known 열쇠가 아는 이름인지
 */
export function titleBase(name, known) {
    const k = nameKey(name);
    const ok = b => (b && [...b].length >= 2 && b !== k && known(b) ? b : null);
    for (const sfx of SUFFIX_KEYS) {
        if (k.length > sfx.length && k.endsWith(sfx)) {
            const b = ok(k.slice(0, -sfx.length).replace(/[\s·・]+$/, ''));
            if (b) return b;
        }
    }
    for (const pre of PREFIX) {
        if (k.startsWith(pre + ' ')) {
            const b = ok(k.slice(pre.length + 1).trim());
            if (b) return b;
        }
    }
    return null;
}
