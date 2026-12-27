import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBonds, factsForScribe, visibleTo, emptyBonds, addPin, ledgerForScribe} from '../src/bonds.js';
import {writeRecord, profileLabels} from '../src/scribe.js';
import {buildPlot, openForScribe} from '../src/plot.js';
import {normalize} from '../src/settings.js';
const E=(id,i,text,prev='',knownBy=['P','Q'])=>({id,from:{i},to:{i},bonds:[{with:'Q',facts:[{kind:'promise',text,knownBy,...(prev?{replaces:prev+':0:0'}:{})}]}]});
const [a,b,c]=[E('a',0,'A'),E('b',1,'B','a'),E('c',2,'C','b')];
const fold=(entries,edits={})=>buildBonds({entries,userName:'P',overlay:{edits}});
const values=(es,edits)=>fold(es,edits).bonds[0].items.map(x=>x.text);
test('시간순 갱신, 후속 기록 삭제와 무효화',()=>{
 assert.deepEqual(values([c,b,a]),['C']);
 assert.deepEqual(values([a,b,{...c,stale:true}]),['B']);
 assert.deepEqual(values([a]),['A']);
});
test('중간 항목 숨김',()=>assert.deepEqual(values([a,b,c],{'b:0:0':{hidden:true}}),['C']));
test('마지막 항목 숨김',()=>assert.deepEqual(values([a,b,c],{'c:0:0':{hidden:true}}),['B']));
test('이전 수동 수정은 자동 대체보다 우선',()=>assert.deepEqual(values([a,b,c],{'a:0:0':{text:'manual'}}),['manual']));
test('인지자 미기재는 자동 상속 금지',()=>{
 const v=fold([a,E('d',1,'revised','a',[])]).bonds[0].items.at(-1);
 assert.deepEqual(v.knownBy,[]); assert.equal(visibleTo(v,['Q'],'p').show,false);
});
test('제3자 비밀, 명단 미기재, 고정',()=>{
 assert.equal(visibleTo({knownBy:['R']},['Q'],'p').show,false);
 assert.equal(visibleTo({knownBy:['P']},['Q'],'p').note.includes('NOT know'),false);
 const overlay=emptyBonds();addPin(overlay,'Q','fixed');overlay.edits['a:0:0']={text:'manual'};
 const built=buildBonds({entries:[a],overlay});
 assert.match(ledgerForScribe(built),/FIXED: fixed/); assert.equal(factsForScribe(built).length,0);
});
test('이름 공백 및 다른 인물 성별 배제',()=>{
 const labels=description=>profileLabels({characters:[{name:'Jane Doe',description}],characterId:0});
 assert.deepEqual(labels('Name: Jane Doe\nGender: female (note)'),[{name:'Jane Doe',gender:'female'}]);
 assert.deepEqual(labels('Name: Jane Doe\n## Brother\nGender: male'),[]);
 assert.deepEqual(labels('Name: Unrelated\nGender: male'),[]);
});
test('오래된 약속과 최근 사실의 시간순',()=>{
 const es=Array.from({length:25},(_,i)=>E('a'+i,i,'s'+i));
 const facts=factsForScribe(fold(es));assert.equal(facts.length,18);
 assert.deepEqual(facts.map(x=>x.i),facts.map(x=>x.i).sort((x,y)=>x-y));assert.equal(facts[0].i,0);
});
const request=async facts=>{
 const ctx={generateRaw:async()=>JSON.stringify({summary:'new',bonds:[{with:'Q',facts}],plot:{resolved:['a:t0','a:t0','bad']}})};
 return (await writeRecord(ctx,normalize({}),{lines:['#1 Q: returned'],from:1,to:1,askBonds:true,askPlot:true,facts:factsForScribe(fold([a])),openIds:['a:t0']})).record;
};
const f={text:'done',kind:'promise',replaces:'a:0:0',known_by:['P','Q'],evidence:'direct',source:1};
test('직접 장면은 계획 교체와 복선 종료를 함께 반영',async()=>{
 const r=await request([f]);
 const first={...a,plot:{opened:[{kind:'promise',text:'A'}]}};
 const entries=[first,{...b,...r}];
 assert.deepEqual(values(entries),['done']);
 assert.equal(buildPlot({entries}).threads[0].status,'resolved');
 entries[1].stale=true;
 assert.deepEqual(values(entries),['A']);
 assert.equal(buildPlot({entries}).threads[0].status,'open');
});
test('다른 종류와 최초 사건 보호',async()=>{
 const r=await request([{...f,kind:'like'}]);
 assert.equal(r.bonds[0].facts[0].replaces,undefined);
 assert.equal(values([a,{...b,...r}])[0],'A');
});
test('최근 목록 밖에서도 관련 복선을 제시',()=>{
 const threads=Array.from({length:60},(_,i)=>({id:i,status:'open',age:0,text:i===15?'indigo garment':'other'}));
 assert.ok(openForScribe({threads},'garment').some(t=>t.id===15));
});
test('이름에 맞는 성별만 전달',()=>{
 const labels=profileLabels({characters:[{name:'카이',description:'Name: 海（カイ／카이）\nAlias: A\nAge: 28\nGender: 男性（추가 메모）'}],characterId:0,
     powerUserSettings:{persona_description:'- 名前: A 林\n- 年齢: 30\n- 性別: 男性'},name1:'林'});
 assert.deepEqual(labels,[{name:'카이',gender:'男性'},{name:'林',gender:'男性'}]);
});
test('잘못된 참조와 분리된 두 번째 사실 보존',async()=>{
 const r=await request([f,{...f,text:'other'},{...f,replaces:'bad',text:'unknown'}]);
 assert.deepEqual(r.bonds[0].facts.map(x=>x.replaces),['a:0:0',undefined,undefined]);
 assert.deepEqual(r.plot.resolved,['a:t0']);
});
test('회상·추측·범위 밖은 확정 대체 불가',async()=>{
 const r=await request([{...f,evidence:'recall'},{...f,evidence:'guess'},{...f,source:22}]);
 assert.ok(r.bonds[0].facts.every(x=>!x.replaces));assert.deepEqual(values([a,{...b,...r}]),['A']);
});
test('열린 복선 순환·사용자 항목 보호·재기록 복원',()=>{
 const es=Array.from({length:42},(_,i)=>({...E('x'+i,i,'x'),plot:{opened:[{kind:'goal',text:'step '+i}]}}));
 const overlay={edits:{'x1:t0':{text:'manual'}},added:[{type:'thread',id:'u1',text:'mine'}]};
 const open=()=>openForScribe(buildPlot({entries:es,overlay})).map(x=>x.id);
 const seen=new Set();
 for(let i=0;i<5;i++){open().forEach(x=>seen.add(x));es.push(E('y'+i,50+i,'end'))}
 assert.equal(seen.size,41);assert.ok(!seen.has('u1')&&!seen.has('x1:t0'));
 es.push({...E('end',60,'end'),plot:{resolved:['x41:t0']}});
 assert.ok(!open().includes('x41:t0'));es.at(-1).stale=true;assert.ok(open().includes('x41:t0'));
});
