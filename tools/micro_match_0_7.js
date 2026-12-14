function runMicroMatch(E,seed,empirical,cfg){
  const m=E.create(seed,{}, {},5400,true,empirical);m.record=false;
  const speed=[],accel=[],starts=[1000,10000,20000,30000,40000,50000],span=1200;
  let previous=null,previousVelocity=null;
  while(!m.done){E.step(m);const tick=m.tick;
    if(tick%4!==0)continue;
    const active=starts.some(t=>tick>=t&&tick<t+span);
    if(!active){previous=null;previousVelocity=null;continue;}
    const current=m.players.map(p=>({x:p.x,y:p.y}));
    if(previous&&previous.tick===tick-4){
      const velocities=current.map((p,i)=>({vx:(p.x-previous.positions[i].x)/.4,vy:(p.y-previous.positions[i].y)/.4}));
      if(previousVelocity)for(let i=0;i<velocities.length;i++){
        const a=velocities[i],b=previousVelocity[i],v=Math.hypot(a.vx,a.vy),u=Math.hypot(b.vx,b.vy);if(v>12||u>12)continue;speed.push(v);
        if(v>1&&u>1&&(a.vx*b.vx+a.vy*b.vy)/(v*u)>.9&&v>u&&(v-u)/.4<15)accel.push((v-u)/.4);
      }
      previousVelocity=velocities;
    }else previousVelocity=null;
    previous={tick,positions:current};
  }
  if(m.players.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Nonfinite state');
  const x=E.summary(m),sum=k=>x.teams.reduce((s,t)=>s+t[k],0),out=x.players.filter(p=>p.num!==1);
  for(let i=0;i<2;i++){const t=x.teams[i];for(const k of ['passes','completed','shots','takeaways'])if(x.players.filter(p=>p.team===i).reduce((s,p)=>s+p[k],0)!==t[k])throw Error('stat '+k);if(t.ground+t.through+t.loft+t.cross!==t.passes)throw Error('subtype count');}
  const row={seed,score:x.score,goals:sum('goals'),shots:sum('shots'),teamDistance:sum('distance')/2000,passes:sum('passes'),completed:sum('completed'),fouls:sum('fouls'),penalties:sum('penalties'),crosses:sum('cross'),highSeconds:out.reduce((s,p)=>s+p.highSeconds,0)/20};
  row.goals=x.score[0]+x.score[1];
  for(const [role,nums] of Object.entries(cfg.roles))row[role]=x.players.filter(p=>nums.includes(p.num)).reduce((s,p)=>s+p.distance,0)/(2000*nums.length);
  return {row,movement:summarizeMovement(speed,accel),state:m};
}
