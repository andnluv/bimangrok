import test from 'node:test';
import assert from 'node:assert/strict';
import {scanAll} from '../src/seed.js';
import {emptyNames,addSeedGroups,approve,formsOf,seedCanBulk,findPendingSame} from '../src/names.js';
const src=(label,text,keys=[],title='')=>({label,text,keys,title,entry:true});
const sources=[
 src('A','# 가온 (嘉溫)\n## 소속',['가온','청풍문','유성검','별하'],'인물 - 가온'),
 src('B','# 다온 (多溫)\n## 소속',['다온','청풍문','유성검'],'인물 - 다온')
];
const groups=(s)=>scanAll(s).groups;
test('shared faction and art triggers do not merge two headings or become names',()=>{
 for(const order of [sources,[...sources].reverse()]){
  const g=groups(order);
  assert.equal(g.length,2);
  assert(g.every(e=>e.card));
  assert(g.every(e=>!e.kw.includes('청풍문')&&!e.kw.includes('유성검')));
  assert.deepEqual(g.find(e=>e.forms[0]==='가온').forms,['가온']);
  assert(g.find(e=>e.forms[0]==='가온').kw.includes('嘉溫'));
 }
});
test('unmatched heading is review-only, no descriptive comment promoted',()=>{
 const r=scanAll([src('x','# 수련 체계\n## 문서',['청풍문'],'설정 - 수련')]);
 assert(r.groups[0].card); assert.equal(r.missed.length,1);
 assert(!r.groups[0].forms.includes('설정 - 수련'));
});
test('explicit alias and Han pairing preserved, exact overlap joins same identity',()=>{
 const g=groups([src('x','이름: 가온 (嘉溫)\n자: 청솔',['유성검']),src('y','姓名: 嘉溫\n별칭: 봄')],
 );
 assert.equal(g.length,1);
 assert.deepEqual(g[0].forms,['가온','嘉溫','청솔','봄']);
 assert.deepEqual(g[0].kw,['유성검']);
});
test('only explicit overlap merges: no distinct-name promotion from trigger key',()=>{
 const g=groups([src('a','Name: Aster Vale',['Birch Lane','Snow Clan']),src('b','Name: Birch Lane',['Snow Clan'])]);
 assert.equal(g.length,2);
 assert(g.every(e=>!e.kw.includes('Snow Clan')));
 assert(!g[0].kw.includes('Birch Lane'));
});
test('separate batches cannot merge by tentative keywords',()=>{
 const n=emptyNames();
 addSeedGroups(n,[{forms:['Aster Vale'],kw:['Snow Clan'],src:['a']}]);
 addSeedGroups(n,[{forms:['Birch Lane'],kw:['Snow Clan'],src:['b']}]);
 assert.equal(n.pending.length,2);
 for(const p of [...n.pending])approve(n,p.id);
 assert.equal(n.list.length,2);
 assert(n.list.every(e=>!formsOf(e).includes('Snow Clan')));
});
test('unique uncertain art excluded by default; chosen alias only',()=>{
 const n=emptyNames();
 addSeedGroups(n,[{forms:['Aster Vale','Star'],kw:['Moon Blade','Aster'],src:['a']}]);
 const e=approve(n,n.pending[0].id,null,{selectedKw:['Aster']});
 assert(formsOf(e).includes('Star'));assert(formsOf(e).includes('Aster'));assert(!formsOf(e).includes('Moon Blade'));
});
test('existing approved record never changed by rescan; keyword-only candidate has existing canonical head',()=>{
 const n=emptyNames();
 const e={id:'orig',canon:'Aster Vale',forms:{en:'Aster Vale'},variants:['My Aster'],kind:'person'};
 n.list=[e];const before=JSON.stringify(n.list);
 addSeedGroups(n,[{forms:['Aster Vale'],kw:['Moon Blade'],src:['a']}]);
 assert.equal(JSON.stringify(n.list),before);
 const p=n.pending[0];assert.equal(p.name,'Aster Vale'); assert.equal(p.sameAs,'orig');
 approve(n,p.id,p.sameAs);
 assert.equal(JSON.stringify(n.list),before);
});
test('older mixed pending group can safely split when explicit heads reappear',()=>{
 const n=emptyNames();
 addSeedGroups(n,[{forms:['Aster Vale','Birch Lane'],kw:['Snow Clan'],src:['old']}]);
 addSeedGroups(n,groups([src('a','Name: Aster Vale',['Snow Clan']),src('b','Name: Birch Lane',['Snow Clan'])]));
 assert.equal(n.pending.length,2);
 assert(n.pending.every(p=>!p.forms.length&&!p.kw.length));
});
test('different variants sharing common locator stay separate',()=>{
 const g=groups([src('x','Name: Aster Vale',['Aster']),src('y','Name: Aster Vale (Summer)',['Aster'])]);
 assert.equal(g.length,2);
});

test('legacy pending keyword cannot auto-approve or provisionally merge',()=>{
 const n=emptyNames();n.list=[{id:'a',canon:'Aster Vale',forms:{},variants:[],kind:'person'}];
 n.pending=[{id:'old',seed:'scan',name:'Moon Blade',forms:[],kw:[],sameAs:'a'}];
 assert.equal(seedCanBulk(n.pending[0]),false);
 assert.equal(findPendingSame(n,'Moon Blade'),null);
 addSeedGroups(n,[{forms:['Aster Vale','Star'],kw:['Moon Blade'],src:['new']}]);
 assert(n.pending.some(p=>seedCanBulk(p)));
 assert.equal(n.list[0].variants.length,0);
});

test('unconfirmed Han heading parenthesis may be a shared art, never an identity merge',()=>{
 const g=groups([src('a','# 가온 (星劍)',['가온'],'인물 - 가온'),src('b','# 다온 (星劍)',['다온'],'인물 - 다온')]);
 assert.equal(g.length,2); assert(g.every(e=>!e.forms.includes('星劍')&&!e.kw.includes('星劍')));
});
