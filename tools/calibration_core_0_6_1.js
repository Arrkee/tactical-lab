function buildEngine(html,candidate){
  const source=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
  const replace=(code,key,patch)=>code.replace(new RegExp('/\\*'+key+'_START\\*/([\\s\\S]*?)/\\*'+key+'_END\\*/'),(_,s)=>'/*'+key+'_START*/'+JSON.stringify({...JSON.parse(s),...patch})+'/*'+key+'_END*/');
  return new Function(replace(replace(source,'CAL',candidate.cal),'TECH',candidate.tech)+'\nreturn TacticalLab')();
}
function runOne(html,candidate,seed,roles){
  const E=buildEngine(html,candidate),m=E.create(seed);m.record=false;E.run(m);
  if(!m.done||!m.players.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.distance)))throw Error('Invalid match');
  for(let i=0;i<2;i++){
    const s=m.stats[i];
    for(const k of ['passes','completed','shots','takeaways'])if(m.players.filter(p=>p.team===i).reduce((a,p)=>a+p.stats[k],0)!==s[k])throw Error('Stat mismatch: '+k);
    if(s.ground+s.through+s.loft+s.cross!==s.passes||s.fouls>s.duels||s.quick>s.passes)throw Error('Technical count mismatch');
  }
  const x=E.summary(m),out=x.players.filter(p=>p.num!==1);
  const sum=k=>x.teams.reduce((s,t)=>s+t[k],0);
  const row={seed,score:x.score,goals:x.score[0]+x.score[1],shots:sum('shots'),teamDistance:sum('distance')/2000,passes:sum('passes'),completed:sum('completed'),fouls:sum('fouls'),penalties:sum('penalties'),crosses:sum('cross'),highSeconds:out.reduce((s,p)=>s+p.highSeconds,0)/20};
  for(const [role,nums] of Object.entries(roles))row[role]=x.players.filter(p=>nums.includes(p.num)).reduce((s,p)=>s+p.distance,0)/(2000*nums.length);
  return row;
}
function summarize(rows,cfg){
  const mean=x=>x.reduce((s,v)=>s+v,0)/x.length;
  const sd=x=>{const a=mean(x);return Math.sqrt(mean(x.map(v=>(v-a)**2)));};
  const quant=(x,p)=>{const a=[...x].sort((a,b)=>a-b),i=(a.length-1)*p;return a[Math.floor(i)]+(a[Math.ceil(i)]-a[Math.floor(i)])*(i%1);};
  const corr=(x,y)=>{const a=mean(x),b=mean(y),d=sd(x)*sd(y);return d?mean(x.map((v,i)=>(v-a)*(y[i]-b)))/d:null;};
  const moments={};
  for(const k of Object.keys(cfg.target)){
    if(k==='passRate')moments[k]=mean(rows.map(r=>r.completed))/mean(rows.map(r=>r.passes));
    else if(k.endsWith('Corr')){const [a,b]=k.slice(0,-4).split('_');moments[k]=corr(rows.map(r=>r[a]),rows.map(r=>r[b]));}
    else if(k.endsWith('SD'))moments[k]=sd(rows.map(r=>r[k.slice(0,-2)]));
    else if(/Q(25|50|75)$/.test(k))moments[k]=quant(rows.map(r=>r[k.slice(0,-3)]),+k.slice(-2)/100);
    else moments[k]=mean(rows.map(r=>r[k]));
  }
  const terms=Object.fromEntries(Object.keys(cfg.target).map(k=>[k,moments[k]===null?cfg.weights[k]:cfg.weights[k]*((moments[k]-cfg.target[k])/cfg.scales[k])**2]));
  const loss=Object.values(terms).reduce((a,b)=>a+b,0);
  return {loss,moments,terms,n:rows.length};
}
