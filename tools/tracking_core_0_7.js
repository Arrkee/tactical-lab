const W=105,H=68, norm=Math.hypot, clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const split=s=>s.trim().split(/\r?\n/).map(x=>x.split(','));
const num=x=>x===''||x==null?NaN:Number(x);
const mean=x=>x.reduce((s,v)=>s+v,0)/x.length;
const quant=(x,p)=>{if(!x.length)return null;const a=[...x].sort((a,b)=>a-b),i=(a.length-1)*p;return a[Math.floor(i)]+(a[Math.ceil(i)]-a[Math.floor(i)])*(i%1);};
function parseTracking(header,text){
  const names=split(header)[2],map=new Map();
  for(const a of split(text)){const frame=+a[1],players=[];if(!Number.isInteger(frame))throw Error('Frame parse');
    for(let i=3;i<names.length-1;i+=2){if(!/^Player\s*\d+$/.test(names[i]))continue;const x=num(a[i])*W,y=num(a[i+1])*H;if(Number.isFinite(x)&&Number.isFinite(y))players.push({id:names[i].replace(/\s/g,''),x,y});}
    map.set(frame,{period:+a[0],time:+a[2],players});
  }return map;
}
function parseEvents(text){const [names,...rows]=split(text);return rows.map(a=>Object.fromEntries(names.map((k,i)=>[k,a[i]]))).filter(e=>e.Type==='PASS'&&e.To);}
function velocity(cur,prev,dt){return {vx:(cur.x-prev.x)/dt,vy:(cur.y-prev.y)/dt};}
function snapshot(map,f){const a=map.get(f),b=map.get(f-10);if(!a||!b||a.period!==b.period)return null;const dt=a.time-b.time;if(Math.abs(dt-.4)>.03)return null;return a.players.flatMap(p=>{const q=b.players.find(q=>q.id===p.id);if(!q)return [];const v=velocity(p,q,dt);return norm(v.vx,v.vy)<=12?[{...p,...v}]:[];});}
function arrival(p,x,y){const dx=x-p.x,dy=y-p.y,d=norm(dx,dy);if(d<.7)return 0;const speed=8.5,accel=4,v=clamp((p.vx*dx+p.vy*dy)/d,0,speed),sprint=(speed*speed-v*v)/(2*accel);return .18+(d<=sprint?(Math.sqrt(v*v+2*accel*d)-v)/accel:(speed-v)/accel+(d-sprint)/speed);}
function eta(d,v){return 2*d/(v+Math.sqrt(Math.max(0,v*v-3.2*d)));}
function features(p,q,opp,dir){
  const tx=clamp(q.x+q.vx*.6,.5,W-.5),ty=clamp(q.y+q.vy*.6,.5,H-.5),dx=tx-p.x,dy=ty-p.y,d=norm(dx,dy);if(d<3||d>45)return null;
  let risk=0,space=12,margin=3,near=3;const v=Math.sqrt(36+3.2*d),t=eta(d,v),rt=arrival(q,tx,ty);
  for(const o of opp){const u=clamp(((o.x-p.x)*dx+(o.y-p.y)*dy)/(d*d),0,1);if(u>=.06)risk=Math.max(risk,Math.exp(-norm(o.x-p.x-dx*u,o.y-p.y-dy*u)/2.5));const a=clamp(u,.12,1);margin=Math.min(margin,arrival(o,p.x+dx*a,p.y+dy*a)-eta(d*a,v));near=Math.min(near,arrival(o,tx,ty)-Math.max(t,rt));space=Math.min(space,norm(o.x+o.vx*.38-tx,o.y+o.vy*.38-ty));}
  const safe=1/(1+Math.exp(-(Math.min(margin,near)-Math.max(0,rt-t))*1.6));return [dx*dir/10,Math.min(space,10)/5,risk,d/10,2*safe-1];
}
function extractWindow(home,away,events,first,last){
  const windows=[home,away],movement=[],accel=[],choices=[],audit={eligible:0,missing:0,distanceExcluded:0,alignmentExcluded:0,accepted:0,frames:last-first+1};
  const dirs=windows.map(map=>{const x=[];for(let f=first;f<=last;f+=100){const p=map.get(f)?.players[0];if(p)x.push(p.x);}return quant(x,.5)<W/2?1:-1;});
  if(dirs[0]===dirs[1])throw Error('Ambiguous orientation');
  for(const map of windows)for(let f=first+20;f<=last;f+=10){const a=snapshot(map,f),b=snapshot(map,f-10);if(!a||!b)continue;for(const p of a){const q=b.find(q=>q.id===p.id);if(!q)continue;const v=norm(p.vx,p.vy),u=norm(q.vx,q.vy);movement.push(v);if(v>1&&u>1&&(p.vx*q.vx+p.vy*q.vy)/(v*u)>.9&&v>u){const a=(v-u)/.4;if(a<15)accel.push(a);}}}
  for(const e of events){const f=+e['Start Frame'];if(f<first+10||f>last)continue;audit.eligible++;const t=e.Team==='Home'?0:1,own=snapshot(windows[t],f),opp=snapshot(windows[1-t],f);
    if(!own||!opp||own.length!==11||opp.length!==11){audit.missing++;continue;}
    const p=own.find(p=>p.id===e.From.replace(/\s/g,'')),target=own.find(p=>p.id===e.To.replace(/\s/g,''));if(!p||!target){audit.missing++;continue;}
    const ex=num(e['Start X'])*W,ey=num(e['Start Y'])*H;if(!Number.isFinite(ex)||!Number.isFinite(ey)||norm(p.x-ex,p.y-ey)>3){audit.alignmentExcluded++;continue;}
    const rows=own.filter(q=>q.id!==p.id).map(q=>({id:q.id,x:features(p,q,opp,dirs[t])})).filter(q=>q.x);
    const y=rows.findIndex(q=>q.id===target.id);if(y<0||rows.length<2){audit.distanceExcluded++;continue;}
    choices.push({x:rows.map(q=>q.x.map(v=>+v.toFixed(5))),y});audit.accepted++;
  }
  return {movement,accel,choices,audit,dirs};
}
function summarizeMovement(speed,accel){return {observations:speed.length,meanSpeed:mean(speed),speedQ50:quant(speed,.5),speedQ90:quant(speed,.9),speedQ95:quant(speed,.95),speedQ99:quant(speed,.99),above15_5:speed.filter(v=>v>15.5/3.6).length/speed.length,positiveAlignedAcceleration:{n:accel.length,q50:quant(accel,.5),q90:quant(accel,.9),q95:quant(accel,.95),q99:quant(accel,.99)}};}
