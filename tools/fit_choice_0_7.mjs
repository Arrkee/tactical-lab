import fs from 'node:fs';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
const {fit,evaluate}=new Function(read('tools/choice_fit_0_7.js')+'\nreturn {fit,evaluate}')();
const train=JSON.parse(read('data/MICRO_GAME_1_0_7.json')),test=JSON.parse(read('data/MICRO_GAME_2_0_7.json'));
const base=[.525,.7,-2.4,-.23,.45*(.65+.5*.76)];
const baseline=[.25,.5,.75,1,1.5,2,3,4].map(t=>({t,b:base.map(v=>v*t),score:evaluate(train.choices,base.map(v=>v*t)).nll})).sort((a,b)=>a.score-b.score)[0];
const model=fit(train.choices,.05);
console.log(JSON.stringify({source:train.source,baseline,model,train:{heuristic:evaluate(train.choices,baseline.b),estimated:evaluate(train.choices,model.b)},test:{heuristic:evaluate(test.choices,baseline.b),estimated:evaluate(test.choices,model.b)}},null,2));
