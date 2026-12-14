import fs from 'node:fs';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const audit=JSON.parse(fs.readFileSync(new URL('../docs/CALIBRATION_0_3_2.json',import.meta.url),'utf8'));
const {target,weights,roleMapping:roles,trainingSeeds,holdoutSeeds}=audit;
const source=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
function evaluate(params,seeds){
  const code=source.replace(/\/\*CAL_START\*\/[\s\S]*?\/\*CAL_END\*\//,'/*CAL_START*/'+JSON.stringify(params)+'/*CAL_END*/');
  const E=new Function(code+'\nreturn TacticalLab')();
  const raw=seeds.map(seed=>{
    const m=E.create(seed);m.record=false;E.run(m);
    if(!m.done||!m.players.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.distance)))throw Error('Simulation did not finish normally');
    const x=E.summary(m);
    const outfield=x.players.filter(p=>p.num!==1);
    const row={seed,goals:x.score[0]+x.score[1],shots:x.teams.reduce((s,t)=>s+t.shots,0),teamDistance:x.teams.reduce((s,t)=>s+t.distance,0)/2000,passes:x.teams.reduce((s,t)=>s+t.passes,0),completed:x.teams.reduce((s,t)=>s+t.completed,0),highSeconds:outfield.reduce((s,p)=>s+p.highSeconds,0)/20,peak:outfield.reduce((s,p)=>s+p.peakSpeed*3.6,0)/20};
    for(const [role,nums] of Object.entries(roles))row[role]=x.players.filter(p=>nums.includes(p.num)).reduce((s,p)=>s+p.distance,0)/(2000*nums.length);
    return row;
  });
  const mean=k=>raw.reduce((s,r)=>s+r[k],0)/raw.length;
  const moments=Object.fromEntries(Object.keys(target).map(k=>[k,k==='passRate'?mean('completed')/mean('passes'):mean(k)]));
  const loss=Object.keys(target).reduce((s,k)=>s+weights[k]*((moments[k]-target[k])/target[k])**2,0);
  return {params,loss,moments,raw,peak:mean('peak')};
}
const seedsArg=process.argv.find(s=>s.startsWith('--seeds='));
const seeds=seedsArg?seedsArg.slice(8).split(',').map(Number):trainingSeeds;
if(!seeds.length||seeds.some(s=>!Number.isInteger(s)||s<0||s>4294967295))throw Error('Invalid seeds');
const fits=audit.candidates.map(c=>evaluate(c.p,seeds));
const best=fits.reduce((a,b)=>a.loss<=b.loss?a:b);
console.log(JSON.stringify({seeds,target,weights,fits,best,holdout:seedsArg?null:[evaluate(audit.candidates[0].p,holdoutSeeds),evaluate(best.params,holdoutSeeds)]},null,2));
