"""Extract phase-specific movement and restarts from synchronized DFL data."""

import argparse
from bisect import bisect_right
from collections import Counter, defaultdict
from datetime import datetime
import json
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np

from extract_dfl_tracking import FPS, MATCH_IDS, STRIDE, read_tracks


RESTART_TAGS = {
    "ThrowIn": "throw_in", "GoalKick": "goal_kick", "CornerKick": "corner",
    "FreeKick": "free_kick", "KickOff": "kickoff", "Penalty": "penalty",
    "RefereeBall": "dropped_ball",
}
PHASES = ("attack", "defend", "regain", "loss")
CHANGE_SECONDS = 5
WINDOW_SECONDS = STRIDE / FPS


def timestamp(value):
    return datetime.fromisoformat(value).timestamp()


def runs(values):
    edges = [0, *(np.flatnonzero(values[1:] != values[:-1]) + 1), len(values)]
    return zip(edges[:-1], edges[1:])


def quantiles(samples, percentiles):
    if not len(samples):
        return [None for _ in percentiles]
    return np.percentile(samples, percentiles).round(3).tolist()


def read_match(source, match_id):
    metadata = ET.parse(next(source.glob(f"*matchinformation*{match_id}.xml"))).getroot()
    roster = {}
    teams = {}
    for team in metadata.findall(".//Teams/Team"):
        code = {"home": 1, "guest": 2}[team.get("Role")]
        teams[team.get("TeamId")] = code
        for player in team.findall(".//Player"):
            roster[player.get("PersonId")] = (code, player.get("PlayingPosition", ""))
    events = ET.parse(next(source.glob(f"*events_raw*{match_id}.xml"))).getroot()
    restart_events, offsides, passes = [], [], []
    for event in events:
        if len(event) != 1 or event[0].tag == "Delete":
            continue
        time = timestamp(event.get("EventTime"))
        record = event[0]
        if record.tag in RESTART_TAGS:
            restart_events.append((time, RESTART_TAGS[record.tag]))
        if record.tag == "Offside":
            offsides.append(time)
        if record.tag == "Play" and record.get("FromOpenPlay") == "true" and record.find("Pass") is not None:
            passes.append((time, teams[record.get("Team")]))

    periods = {}

    def on_ball(half, frames):
        start = int(frames[0].get("N"))
        times = np.array([timestamp(f.get("T")) for f in frames])
        assert all(int(f.get("N")) == start + i for i, f in enumerate(frames))
        live = np.array([f.get("BallStatus") == "1" for f in frames])
        owners = np.array([
            int(f.get("BallPossession")) if f.get("BallPossession") in ("1", "2") else 0
            for f in frames
        ])
        owners[~live] = 0
        spell = np.zeros(len(frames), dtype=int)
        phases = np.zeros(len(frames), dtype=np.int8)
        previous = 0
        for begin, end in runs(owners):
            owner = owners[begin]
            if owner:
                spell[begin:end] = begin + 1
                phases[begin:end] = owner
                if previous and owner != previous:
                    phases[begin:min(end, begin + FPS * CHANGE_SECONDS)] = owner + 2
            previous = owner
        periods[half] = (start, times, live, owners, spell, phases)

    tracks, _, _ = read_tracks(next(source.glob(f"*observed*{match_id}.xml")), roster, on_ball)
    speeds_by_phase = defaultdict(list)
    starts_by_phase = defaultdict(int)
    restart_waits = defaultdict(list)
    gaps_by_team = []
    matched_passes = 0
    used_events = set()

    for half, (start, times, live, owners, spell, phases) in periods.items():
        for begin, end in runs(live):
            if live[begin] or end - begin < FPS:
                continue
            seconds = (end - begin) / FPS
            if begin == 0 or end == len(live):
                restart_waits["period_boundary"].append(seconds)
                continue
            candidates = [
                (abs(time - times[end]), i, tag)
                for i, (time, tag) in enumerate(restart_events)
                if i not in used_events and abs(time - times[end]) <= 1.5
            ]
            if candidates:
                _, i, tag = min(candidates)
                used_events.add(i)
                if tag == "free_kick" and any(times[begin] - 2 <= t < times[end] for t in offsides):
                    tag = "offside"
            else:
                tag = "unmatched"
            restart_waits[tag].append(seconds)

        for track_half, person, starts, speed, _ in tracks:
            team, position = roster[person]
            if track_half != half or position == "TW":
                continue
            offsets = starts - start
            candidates = np.flatnonzero((offsets >= 0) & (offsets + STRIDE < len(live)))
            i = offsets[candidates]
            labels = phases[i]
            ends = i + STRIDE
            stable = (labels > 0) & (phases[ends] == labels) & (spell[ends] == spell[i])
            for phase, label in zip(PHASES, (team, 3 - team, team + 2, 5 - team)):
                selected = candidates[stable & (labels == label)]
                speeds_by_phase[phase].extend(speed[selected])
                adjacent = np.diff(starts[selected]) == STRIDE
                launches = (speed[selected[:-1]] <= 1) & (speed[selected[1:]] >= 1.5)
                starts_by_phase[phase] += int(np.count_nonzero(adjacent & launches))

        previous = {}
        for time, team in sorted(passes):
            if not times[0] <= time <= times[-1]:
                continue
            frame = min(bisect_right(times, time), len(times) - 1)
            if frame > 0 and abs(time - times[frame - 1]) < abs(time - times[frame]):
                frame -= 1
            if owners[frame] != team:
                continue
            matched_passes += 1
            key = (team, int(spell[frame]))
            if key in previous:
                gaps_by_team.append(time - previous[key])
            previous[key] = time

    phases = {}
    for phase in PHASES:
        values = speeds_by_phase[phase]
        p50, p90, p95 = quantiles(values, [50, 90, 95])
        phases[phase] = {
            "windows": len(values), "p50": p50, "p90": p90, "p95": p95,
            "launchesPerPlayerMinute": round(starts_by_phase[phase] * 60 / (len(values) * WINDOW_SECONDS), 3),
        }
    return {
        "match": match_id,
        "restartEvents": dict(sorted(Counter(tag for _, tag in restart_events).items())),
        "restarts": {tag: {"count": len(waits), "totalSeconds": round(sum(waits), 3),
                           "medianSeconds": quantiles(waits, [50])[0]}
                     for tag, waits in sorted(restart_waits.items())},
        "phase": phases,
        "passGaps": {"events": len(passes), "matched": matched_passes, "n": len(gaps_by_team),
                     "p50": quantiles(gaps_by_team, [50])[0],
                     "p90": quantiles(gaps_by_team, [90])[0]},
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    print(json.dumps({"matches": [read_match(args.source, match) for match in MATCH_IDS]}, indent=2))
