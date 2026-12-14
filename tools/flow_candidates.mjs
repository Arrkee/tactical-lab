export const candidates = Object.fromEntries([
  { id: 'baseline' },
  { id: 'quick-release', cal: { decision: 8, passBias: 0.02 } },
  { id: 'transition-run', transitionRun: true },
  { id: 'deflection', deflection: true },
  { id: 'clearance', clearance: true },
].map(candidate => [candidate.id, candidate]));

function replaceOnce(source, original, updated) {
  if (source.split(original).length !== 2) throw Error('Experiment anchor changed: ' + original);
  return source.replace(original, updated);
}

export function experimentSource(html, candidate) {
  if (candidate.transitionRun) {
    html = replaceOnce(html, 'CAL.burst:CAL.cruise);',
      'CAL.burst:(phaseFor(m,p.team)===\'regain\'?Math.max(CAL.cruise,.49):CAL.cruise));');
  }
  if (candidate.deflection) {
    const anchor = 'if(p){if(b.offsideIds?.includes(p.id))';
    html = replaceOnce(html, anchor, `if(p){
      const speed=norm(b.vx,b.vy), incoming=b.last===null?null:m.players[b.last];
      if(incoming && incoming.team!==p.team &&
          ((b.flightType==='shot' && speed>14 && (p.num!==1 || dmin>1.0)) ||
           (b.flightType==='pass' && speed>8 && dmin>.65)) && m.random()<.28){
        // A glancing block redirects the ball from the segment's contact point.
        const ix=ox+first*dx,iy=oy+first*dy;
        const cross=dx*(iy-p.y)-dy*(ix-p.x);
        const angle=Math.atan2(b.vy,b.vx)+(cross>0?1:-1)*(.35+.65*m.random());
        b.x=ix;b.y=iy;b.z=oz+(b.z-oz)*first;
        b.vx=Math.cos(angle)*speed*.64;b.vy=Math.sin(angle)*speed*.64;b.vz=Math.max(0,b.vz)*.35;
        b.pendingPass=null;b.pendingReceiver=null;b.target=null;b.flightType='deflection';
        b.kickTick=m.tick;b.last=p.id;m.lastLink=null;
        event(m,'deflection',p);return;
      }
      if(b.offsideIds?.includes(p.id))`);
  }
  return html;
}
