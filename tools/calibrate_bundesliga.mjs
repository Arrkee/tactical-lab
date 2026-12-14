import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const here = path => new URL(path, import.meta.url);
const html = readFileSync(here('../index.html'), 'utf8');
const core = readFileSync(here('./calibration_core_0_6_1.js'), 'utf8');
const { buildEngine } = new Function(core + '\nreturn { buildEngine };')();

function experimentSource(restartScale) {
  if (restartScale === 1) return html;
  // Change only wait intervals, without adding an experimental browser setting.
  const replace = (source, original, replacement) => {
    if (source.split(original).length !== 2) throw Error('Restart expression changed');
    return source.replace(original, replacement);
  };
  const kickoff = 'm.tick+(m.tick===0?10:140)';
  const wait = 'penalty:220}[type]||80)';
  const source = replace(html, kickoff, 'm.tick+Math.round((m.tick===0?10:140)*' + restartScale + ')');
  return replace(source, wait, wait + '*' + restartScale);
}
const benchmark = JSON.parse(readFileSync(here('../data/BUNDESLIGA_BENCHMARK.json'), 'utf8'));
const baseline = { id: 'baseline', cal: {}, tech: {} };
// Explicit baseline values keep the comparison reproducible even after a release updates the defaults.
const baseCal = { speed: 1.13, cruise: 0.26, chase: 0.9,
  burst: 0.65, burstDist: 15, shotRange: 30, shotBias: 0.09,
  shotSpread: 2.35, passError: 0.09, passBias: 0.1, decision: 12 };
const baseTech = { variety: 0.22, foulRate: 0.43, duel: 0.65, boxFoulScale: 0.12 };
const candidates = [
  baseline,
  { id: 'cruise', cal: { cruise: 0.40, burstDist: 11 } },
  { id: 'cruise-fewer-fouls', cal: { cruise: 0.40, burstDist: 11 }, tech: { foulRate: 0.32 } },
  { id: 'moderate', cal: { cruise: 0.36, burstDist: 12 }, tech: { foulRate: 0.34 } },
  { id: 'moderate-short-burst', cal: { cruise: 0.36, burstDist: 10 }, tech: { foulRate: 0.34 } },
  { id: 'low-cruise', cal: { cruise: 0.32, burstDist: 11 }, tech: { foulRate: 0.35 } },
  { id: 'moderate-more-shots', cal: { cruise: 0.36, burstDist: 12, shotRange: 32, shotBias: 0.11 },
    tech: { foulRate: 0.34 } },
  { id: 'wide-speed-range', cal: { speed: 1.18, cruise: 0.36, burstDist: 13 }, tech: { foulRate: 0.34 } },
];

const stoppageCandidates = [
  baseline,
  { id: 'rest-2x', restartScale: 2 },
  { id: 'rest-4x', restartScale: 4 },
  { id: 'rest-4x-cruise', restartScale: 4, cal: { cruise: 0.40, burstDist: 11 },
    tech: { foulRate: 0.34 } },
  { id: 'rest-6x-cruise', restartScale: 6, cal: { cruise: 0.40, burstDist: 11 },
    tech: { foulRate: 0.34 } },
  { id: 'rest-4x-shots', restartScale: 4, cal: { cruise: 0.40, burstDist: 11, shotRange: 34, shotBias: 0.15 },
    tech: { foulRate: 0.34 } },
];

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
function quantile(sorted, p) {
  const index = (sorted.length - 1) * p;
  const lo = Math.floor(index);
  return sorted[lo] + (sorted[Math.ceil(index)] - sorted[lo]) * (index - lo);
}

function runMatch(E, seed) {
  const m = E.create(seed);
  m.record = false;
  const outfield = m.players.filter(player => player.num !== 1);
  const x = new Float64Array(outfield.length);
  const y = new Float64Array(outfield.length);
  const speeds = [];
  let liveWindow = false;
  let liveTicks = 0;
  let stoppages = 0;
  let rejected = 0;
  let openPlayPasses = 0;
  while (!m.done) {
    const inPlayBefore = m.restartType === null;
    const passCount = m.stats[0].passes + m.stats[1].passes;
    const crosses = m.stats[0].cross + m.stats[1].cross;
    E.step(m);
    if (inPlayBefore) openPlayPasses += m.stats[0].passes + m.stats[1].passes - passCount
      - (m.stats[0].cross + m.stats[1].cross - crosses);
    const live = !m.done && m.restartType === null;
    liveTicks += +live;
    if (inPlayBefore && !live && !m.done) stoppages++;
    liveWindow &&= live;
    if (m.tick % 4 !== 0) continue;
    for (let i = 0; i < outfield.length; i++) {
      const player = outfield[i];
      if (liveWindow) {
        const speed = Math.hypot(player.x - x[i], player.y - y[i]) / (4 * E.DT);
        if (speed <= 12.5) speeds.push(speed);
        else rejected++;
      }
      x[i] = player.x;
      y[i] = player.y;
    }
    liveWindow = live;
  }
  speeds.sort((a, b) => a - b);
  const summary = E.summary(m);
  const shots = summary.players.map(p => p.shots);
  const total = field => summary.teams.reduce((sum, team) => sum + team[field], 0);
  if (!speeds.length || rejected || shots.reduce((a, b) => a + b) !== total('shots')
      || !summary.players.every(p => Number.isFinite(p.distance))) {
    throw Error('Invalid statistics at seed ' + seed);
  }
  return {
    seed, goals: summary.score[0] + summary.score[1], shots: total('shots'),
    fouls: total('fouls'), teamDistance: total('distance') / 2000, playerShots: shots,
    outfieldP50: quantile(speeds, .50), outfieldP90: quantile(speeds, .90),
    outfieldP95: quantile(speeds, .95), outfieldP99: quantile(speeds, .99),
    inPlaySeconds: liveTicks * E.DT, stoppages, openPlayPasses, movementWindows: speeds.length,
  };
}

function evaluate(rows, metrics) {
  const playerShots = rows[0].playerShots.map((_, slot) =>
    mean(rows.map(row => row.playerShots[slot]))).sort((a, b) => a - b);
  const goals = mean(rows.map(row => row.goals));
  const overrides = {
    goalsSD: Math.sqrt(rows.reduce((sum, row) => sum + (row.goals - goals) ** 2, 0) / (rows.length - 1)),
    playerShotsP50: quantile(playerShots, .5),
    playerShotsP90: quantile(playerShots, .9),
  };
  const names = Object.keys(metrics);
  const moments = Object.fromEntries([...names, 'outfieldP99', 'inPlaySeconds', 'stoppages', 'openPlayPasses']
    .map(name => [name, overrides[name] ?? mean(rows.map(row => row[name]))]));
  const terms = Object.fromEntries(names.map(name => {
    const { target, scale, weight } = metrics[name];
    return [name, weight * ((moments[name] - target) / scale) ** 2];
  }));
  return { loss: Object.values(terms).reduce((a, b) => a + b, 0), moments, terms };
}

if (!isMainThread) {
  const { candidate, seeds } = workerData;
  const E = buildEngine(experimentSource(candidate.restartScale ?? 1), { cal: { ...baseCal, ...candidate.cal }, tech: { ...baseTech, ...candidate.tech } });
  parentPort.postMessage(seeds.map(seed => runMatch(E, seed)));
} else {
  const flags = new Map(process.argv.slice(2).map(str => str.replace(/^--/, '').split('=')));
  function integer(name, fallback, min, max) {
    const value = Number(flags.get(name) ?? fallback);
    if (!Number.isInteger(value) || value < min || value > max) throw Error('Invalid --' + name);
    return value;
  }
  const screenN = integer('screen', 8, 2, 1000);
  const trainN = integer('train', 20, screenN, 2000);
  const validationN = integer('validation', 24, 2, 2000);
  const parallel = integer('workers', Math.min(availableParallelism(), 8), 1, 16);
  const stoppages = flags.has('stoppages');
  const metrics = { ...benchmark.metrics };
  if (stoppages) {
    for (const [name, metric] of Object.entries(metrics)) {
      metrics[name] = { ...metric, weight: metric.weight * .9 };
    }
    const inPlaySeconds = 5400 * mean(benchmark.trackingMatches.map(r => r.inPlaySeconds / r.grossSeconds));
    metrics.inPlaySeconds = { target: inPlaySeconds, scale: inPlaySeconds, weight: .1 };
  }
  const trainStart = stoppages ? 20270501 : 20270301;
  const validationStart = stoppages ? 20280501 : 20280301;
  const seeds = (start, count) => Array.from({ length: count }, (_, i) => start + i);
  const output = flags.get('output') ?? 'bundesliga-calibration-result.json';
  const recorded = new Map();
  async function sample(items, sampleSeeds) {
    const jobs = [];
    for (const candidate of items) {
      const old = recorded.get(candidate.id) ?? new Map();
      recorded.set(candidate.id, old);
      const missing = sampleSeeds.filter(seed => !old.has(seed));
      const size = Math.max(1, Math.ceil(missing.length * items.length / parallel));
      for (let i = 0; i < missing.length; i += size) {
        jobs.push({ candidate, seeds: missing.slice(i, i + size) });
      }
    }
    async function consume() {
      while (jobs.length > 0) {
        const job = jobs.shift();
        const rows = await new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: job });
          worker.on('message', resolve);
          worker.on('error', reject);
          worker.on('exit', code => { if (code !== 0) reject(Error('Worker exit: ' + code)); });
        });
        for (const row of rows) recorded.get(job.candidate.id).set(row.seed, row);
      }
    }
    await Promise.all(Array.from({ length: Math.min(parallel, jobs.length) }, consume));
    return items.map(candidate => {
      const rows = sampleSeeds.map(seed => recorded.get(candidate.id).get(seed));
      return { candidate, ...evaluate(rows, metrics), rows };
    });
  }
  const screen = await sample(stoppages ? stoppageCandidates : candidates, seeds(trainStart, screenN));
  console.error('Screening', screen.map(({ candidate, loss }) => [candidate.id, +loss.toFixed(5)]));
  const finalists = [baseline, ...screen.slice(1).sort((a, b) => a.loss - b.loss)
    .slice(0, 2).map(result => result.candidate)];
  const train = await sample(finalists, seeds(trainStart, trainN));
  console.error('Training', train.map(({ candidate, loss }) => [candidate.id, +loss.toFixed(5)]));
  const selected = train.reduce((a, b) => a.loss <= b.loss ? a : b).candidate;
  const validation = await sample(selected === baseline ? [baseline] : [baseline, selected],
    seeds(validationStart, validationN));
  const improvedLoss = validation.length === 2 && validation[1].loss < validation[0].loss;
  const result = {
    engineSha256: createHash('sha256').update(html).digest('hex'),
    baseCal, baseTech, screenN, trainN, validationN, trainStart, validationStart,
    metrics, screen, train, selected, validation, improvedLoss,
  };
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify({ selected, improvedLoss, validation: validation.map(({ candidate, loss, moments }) =>
    ({ id: candidate.id, loss, moments })) }, null, 2));
}
