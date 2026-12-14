import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { candidates, experimentSource } from './flow_candidates.mjs';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const here = path => new URL(path, import.meta.url);
const html = readFileSync(here('../index.html'), 'utf8');
const core = readFileSync(here('./calibration_core_0_6_1.js'), 'utf8');
const { buildEngine } = new Function(core + '\nreturn { buildEngine };')();
const PHASES = ['attack', 'defend', 'regain', 'loss'];
const mean = a => a.reduce((sum, v) => sum + v, 0) / a.length;
const sum = a => a.reduce((total, v) => total + v, 0);

function quantiles(samples) {
  if (!samples.length) return { p50: null, p90: null, p95: null };
  samples.sort((a, b) => a - b);
  return Object.fromEntries([50, 90, 95].map(p => {
    const index = (samples.length - 1) * p / 100;
    const lo = Math.floor(index);
    return ['p' + p, samples[lo] + (index - lo) * (samples[Math.ceil(index)] - samples[lo])];
  }));
}

function simulate(E, seed, clearance) {
  const match = E.create(seed, {}, {}, 5400, true, false, clearance);
  match.record = false;
  const players = match.players.filter(p => p.num !== 1);
  const x = new Float64Array(players.length);
  const y = new Float64Array(players.length);
  const previousSpeeds = new Float64Array(players.length);
  previousSpeeds.fill(NaN);
  const samples = PHASES.map(() => []);
  const launches = new Uint32Array(PHASES.length);
  const restarts = {};
  const gaps = [];
  let previousPass = null;
  let previousOwner = null;
  let ownerChanged = -Infinity;
  let liveTicks = 0;
  let lastCode = null;
  let windowCode = null;
  let previousWindowCode = null;
  let restart = null;
  let openPlayPasses = 0;

  while (!match.done) {
    const liveBefore = match.restartType === null;
    const period = match.half;
    const passesBefore = match.stats.map(t => t.passes - t.cross);
    E.step(match);
    const live = !match.done && match.restartType === null;
    liveTicks += +live;
    if (match.half !== period) {
      // The midpoint kickoff does not mark a restart within either half.
      restart = null;
    } else if (liveBefore && !live && !match.done) {
      restart = { starts: match.tick, kind: match.restartType.replace(/[ -]/g, '_') };
    }
    if (!liveBefore && live) {
      if (restart) {
        const duration = (match.tick - restart.starts) * E.DT;
        if (duration >= 1) (restarts[restart.kind] ??= []).push(duration);
        restart = null;
      }
    }

    const owner = live ? match.possessionTeam : null;
    if (owner !== previousOwner) {
      ownerChanged = owner !== null && previousOwner !== null ? match.tick : -Infinity;
      previousPass = null;
    }
    const code = owner === null ? null : owner + (match.tick - ownerChanged < 5 / E.DT ? 2 : 0);
    if (code !== lastCode) windowCode = null;
    lastCode = code;
    previousOwner = owner;
    for (let team = 0; team < 2; team++) {
      if (liveBefore && match.stats[team].passes - match.stats[team].cross > passesBefore[team]) {
        openPlayPasses++;
        if (live && owner === team) {
          if (previousPass !== null) gaps.push((match.tick - previousPass) * E.DT);
          previousPass = match.tick;
        }
      }
    }

    if (match.tick % 4 !== 0) continue;
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      if (windowCode !== null) {
        const speed = Math.hypot(player.x - x[i], player.y - y[i]) / (4 * E.DT);
        if (!Number.isFinite(speed) || speed > 12.5) throw Error('Invalid speed in uninterrupted play');
        const own = windowCode % 2 === player.team;
        const phase = (windowCode >= 2 ? 2 : 0) + +!own;
        samples[phase].push(speed);
        if (previousWindowCode === windowCode && previousSpeeds[i] <= 1 && speed >= 1.5) launches[phase]++;
        previousSpeeds[i] = speed;
      } else {
        previousSpeeds[i] = NaN;
      }
      x[i] = player.x;
      y[i] = player.y;
    }
    previousWindowCode = windowCode;
    windowCode = code;
  }

  const stats = E.summary(match);
  const movement = Object.fromEntries(PHASES.map((phase, i) => [phase, {
    windows: samples[i].length, ...quantiles(samples[i]),
    launchesPerPlayerMinute: launches[i] * 60 / (4 * E.DT * samples[i].length),
  }]));
  return {
    seed, inPlaySeconds: liveTicks * E.DT,
    stats: { goals: sum(stats.score), shots: sum(stats.teams.map(t => t.shots)),
      fouls: sum(stats.teams.map(t => t.fouls)), teamDistance: sum(stats.teams.map(t => t.distance)) / 2000 },
    restarts, phase: movement,
    passGaps: { events: openPlayPasses, n: gaps.length, ...quantiles(gaps) },
  };
}

function summarize(rows) {
  const avg = f => mean(rows.map(f));
  const stats = Object.fromEntries(Object.keys(rows[0].stats).map(k => [k, avg(row => row.stats[k])]));
  const keys = [...new Set(rows.flatMap(row => Object.keys(row.restarts)))].sort();
  const restarts = Object.fromEntries(keys.map(kind => {
    const waits = rows.flatMap(row => row.restarts[kind] ?? []);
    return [kind, { perMatch: waits.length / rows.length,
      secondsPerMatch: sum(waits) / rows.length, medianSeconds: quantiles(waits).p50 }];
  }));
  const phase = Object.fromEntries(PHASES.map(name => [name, Object.fromEntries(
    Object.keys(rows[0].phase[name]).map(key => [key, avg(row => row.phase[name][key])])
  )]));
  return { matches: rows.length, stats, restarts, phase, inPlaySeconds: avg(r => r.inPlaySeconds),
    passGaps: { events: avg(r => r.passGaps.events), n: avg(r => r.passGaps.n),
      p50: avg(r => r.passGaps.p50), p90: avg(r => r.passGaps.p90) } };
}

if (!isMainThread) {
  const { candidate, seeds } = workerData;
  const E = buildEngine(experimentSource(html, candidate), candidate);
  parentPort.postMessage(seeds.map(seed => simulate(E, seed, candidate.clearance)));
} else {
  const [output = 'match-flow-result.json', offset = '20280901', count = '16',
    settings = 'baseline'] = process.argv.slice(2);
  const n = Number(count);
  const start = Number(offset);
  if (!Number.isInteger(n) || n < 1 || n > 1024 || !Number.isInteger(start)
      || start < 0 || start + n > 2 ** 32) throw Error('Invalid seed range');
  const selected = settings.split(',').map(id => candidates[id]);
  if (selected.some(candidate => candidate === undefined)) throw Error('Unknown experimental setting');
  const threads = Math.min(availableParallelism(), 8, n * selected.length);
  const seeds = Array.from({ length: n }, (_, i) => start + i);
  const perCandidate = Math.max(1, Math.floor(threads / selected.length));
  const jobs = selected.flatMap(candidate => Array.from({ length: perCandidate }, (_, i) =>
    ({ candidate, seeds: seeds.filter((_, j) => j % perCandidate === i) })
  )).filter(job => job.seeds.length);
  const batches = await Promise.all(jobs.map(job => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: job });
    worker.on('message', rows => resolve({ id: job.candidate.id, rows }));
    worker.on('error', reject);
    worker.on('exit', status => { if (status !== 0) reject(Error('Worker exit: ' + status)); });
  })));
  const results = selected.map(candidate => {
    const rows = batches.filter(batch => batch.id === candidate.id).flatMap(batch => batch.rows)
      .sort((a, b) => a.seed - b.seed);
    return { candidate, summary: summarize(rows), rows };
  });
  writeFileSync(output, JSON.stringify({ results }, null, 2) + '\n');
  for (const { candidate, summary } of results) {
    console.log(JSON.stringify({ id: candidate.id, goals: summary.stats.goals,
      shots: summary.stats.shots, teamDistance: summary.stats.teamDistance,
      passGapP50: summary.passGaps.p50, regainSpeedP90: summary.phase.regain.p90,
      inPlayMinutes: summary.inPlaySeconds / 60,
      throws: summary.restarts.throw_in?.perMatch ?? 0, corners: summary.restarts.corner?.perMatch ?? 0 }));
  }
}
