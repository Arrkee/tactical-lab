import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const base = new URL('./reference_0_6_1.html', import.meta.url);
const config = new URL('../data/MOMENTS_0_6_1.json', import.meta.url);
const core = new URL('./calibration_core_0_6_1.js', import.meta.url);
const html = fs.readFileSync(base, 'utf8');
const cfg = JSON.parse(fs.readFileSync(config, 'utf8'));
const coreSource = fs.readFileSync(core, 'utf8');
const { runOne, summarize } = new Function(coreSource + '\nreturn {runOne,summarize}')();

if (!isMainThread) {
  parentPort.on('message', ({ candidate, seed }) => {
    try { parentPort.postMessage({ row: runOne(html, candidate, seed, cfg.roles) }); }
    catch (error) { parentPort.postMessage({ error: String(error.stack || error) }); }
  });
} else {
  const arg = (key, fallback) => process.argv.find(s => s.startsWith('--' + key + '='))?.split('=').slice(1).join('=') ?? fallback;
  const integer = (key, fallback, min, max) => {
    const n = Number(arg(key, fallback));
    if (!Number.isInteger(n) || n < min || n > max) throw Error('Invalid --' + key);
    return n;
  };
  const screenN = integer('screen', 16, 3, 100000);
  const trainN = integer('train', 64, screenN, 100000);
  const valN = integer('validation', 128, 3, 100000);
  const nWorkers = integer('workers', Math.min(4, os.availableParallelism()), 1, 128);
  const trainStart = integer('train-start', 10001, 0, 4294967295);
  const valStart = integer('validation-start', 1000001, 0, 4294967295);
  if (trainStart + trainN > 4294967296 || valStart + valN > 4294967296 || !(trainStart+trainN<=valStart || valStart+valN<=trainStart)) throw Error('Overlapping or invalid seed ranges');
  const output = path.resolve(arg('output', 'calibration-0.6.1-result.json'));
  const sha = crypto.createHash('sha256').update(html).update(JSON.stringify(cfg)).update(coreSource).digest('hex');
  const checkpoint = output + '.checkpoint.json';
  const state = fs.existsSync(checkpoint) ? JSON.parse(fs.readFileSync(checkpoint, 'utf8')) : { sha, rows: {} };
  if (state.sha !== sha) throw Error('Checkpoint source mismatch; use a new --output path');
  const write = (p, value) => { fs.writeFileSync(p + '.tmp', JSON.stringify(value, null, 2)); fs.renameSync(p + '.tmp', p); };
  const seeds = (start,n) => Array.from({length:n}, (_,i)=>start+i);
  const keyOf = (candidate,seed) => JSON.stringify([candidate,seed]);
  const candidates = cfg.candidates;
  const baseline = candidates.find(c=>c.id==='baseline');
  const workers = Array.from({length:nWorkers},()=>new Worker(new URL(import.meta.url), {workerData:{}}));
  let finished = 0;
  async function evaluate(items, sampleSeeds) {
    const jobs=[];
    for (const candidate of items) for (const seed of sampleSeeds) {
      const key=keyOf(candidate,seed);
      if (!state.rows[key]) jobs.push({candidate,seed,key});
    }
    let next=0;
    async function consume(worker) {
      while(next<jobs.length) {
        const job=jobs[next++];
        const message=await new Promise((resolve,reject)=>{
          const onError=e=>{worker.off('message',onMessage);reject(e);};
          const onMessage=v=>{worker.off('error',onError);resolve(v);};
          worker.once('message',onMessage);worker.once('error',onError);
          worker.postMessage({candidate:job.candidate,seed:job.seed});
        });
        if(message.error)throw Error(message.error);
        state.rows[job.key]=message.row;
        if(++finished%8===0) {write(checkpoint,state);console.error('Completed '+finished+' new matches');}
      }
    }
    await Promise.all(workers.map(consume));
    write(checkpoint,state);
    return items.map(candidate=>{
      const rows=sampleSeeds.map(seed=>state.rows[keyOf(candidate,seed)]);
      return {candidate,rows,...summarize(rows,cfg)};
    });
  }
  try {
    const screen=await evaluate(candidates,seeds(trainStart,screenN));
    const finalists=[baseline,...screen.filter(f=>f.candidate.id!=='baseline').sort((a,b)=>a.loss-b.loss).slice(0,2).map(f=>f.candidate)];
    const extended=await evaluate(finalists,seeds(trainStart,trainN));
    const selected=[...extended].sort((a,b)=>a.loss-b.loss)[0].candidate;
    const comparison=selected.id===baseline.id?[baseline]:[baseline,selected];
    const validation=await evaluate(comparison,seeds(valStart,valN));
    const result={sha,protocol:{screenN,trainN,valN,trainStart,valStart,nWorkers},screen,extended,selected,validation,newMatches:finished,accepted:validation.length===2&&validation[1].loss<validation[0].loss};
    if(process.argv.includes('--sensitivity')) {
      const buildEngine=new Function(coreSource+'\nreturn buildEngine')();
      const E=buildEngine(html,selected), variations=[];
      const specs=[['tech','boxFoulScale',.05,.02,1],['tech','variety',.05,0,1],['tech','foulRate',.05,0,.8],['cal','shotSpread',.2,.5,4],['cal','shotBias',.025,-.2,.3],['cal','passError',.02,.01,.4],['cal','decision',1,5,30]];
      for(const [group,k,delta,lo,hi] of specs) {
        const value=(group==='tech'?E.TECH:E.CAL)[k];
        if(!Number.isFinite(value))throw Error('Missing parameter: '+k);
        for(const sign of [-1,1]) {
          const v=Math.max(lo,Math.min(hi,value+sign*delta));
          variations.push({...selected,id:'sensitivity-'+k+'-'+sign,[group]:{...selected[group],[k]:v}});
        }
      }
      result.sensitivity=await evaluate(variations,seeds(trainStart,trainN));
      result.newMatches=finished;
    }
    write(output,result);
    console.log(JSON.stringify({selected,accepted:result.accepted,validation:validation.map(f=>({id:f.candidate.id,loss:f.loss})),newMatches:finished,output},null,2));
  } finally {await Promise.all(workers.map(w=>w.terminate()));}
}
