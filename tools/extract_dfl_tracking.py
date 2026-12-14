"""Rebuild the derived tracking tables from the two IDSSE Bundesliga matches."""

import argparse
import csv
from collections import Counter, defaultdict
from pathlib import Path
import xml.etree.ElementTree as ET

import numpy as np


MATCH_IDS = ("J03WMX", "J03WN1")
FPS = 25
STRIDE = 10
MAX_MPS = 12.5


def read_tracks(path, roster, on_ball=None):
    tracks = []
    ball_frames = {}
    stoppages = 0
    for _, node in ET.iterparse(path, events=("end",)):
        if node.tag != "FrameSet":
            continue
        half = node.attrib["GameSection"]
        person = node.attrib["PersonId"]
        if node.attrib["TeamId"] == "BALL":
            if on_ball is not None:
                on_ball(half, node)
            ball_frames[half] = {
                int(f.attrib["N"]) for f in node
                if f.get("BallStatus") == "1"
            }
            stopped = {int(f.attrib["N"]) for f in node if f.get("BallStatus") == "0"}
            stoppages += sum(
                frame - 1 not in stopped
                and all(frame + offset in stopped for offset in range(1, FPS))
                for frame in stopped
            )
        elif person in roster:
            samples = np.array([
                (int(f.attrib["N"]), float(f.attrib["X"]), float(f.attrib["Y"]))
                for f in node if int(f.attrib["N"]) % STRIDE == 0
                and f.get("X") is not None and f.get("Y") is not None
            ], dtype=float)
            if len(samples) > 1:
                dt = np.diff(samples[:, 0])
                mps = np.linalg.norm(np.diff(samples[:, 1:], axis=0), axis=1) * FPS / STRIDE
                contiguous = (dt == STRIDE) & np.isfinite(mps)
                keep = contiguous & (mps <= MAX_MPS)
                tracks.append((half, person, samples[:-1, 0][keep].astype(int),
                               mps[keep], np.count_nonzero(contiguous & ~keep)))
        node.clear()
    return tracks, ball_frames, stoppages


def speed_fields(mps, prefix):
    values = {f"{prefix}_windows": len(mps)}
    for q in (50, 90, 95, 99):
        values[f"{prefix}_p{q}_mps"] = round(float(np.percentile(mps, q)), 3) if len(mps) else ""
    return values


def read_match(source, match_id):
    meta = ET.parse(next(source.glob(f"*matchinformation*{match_id}.xml"))).getroot()
    general = meta.find(".//General")
    roster = {}
    for team in meta.findall(".//Teams/Team"):
        for player in team.findall(".//Player"):
            roster[player.get("PersonId")] = (
                team.get("TeamName"), player.get("FirstName") + " " + player.get("LastName"),
                player.get("PlayingPosition", ""),
            )
    events = ET.parse(next(source.glob(f"*events_raw*{match_id}.xml"))).getroot()
    passes, complete = Counter(), Counter()
    for play in events.findall(".//Play"):
        if play.get("FromOpenPlay") == "true" and play.find("Pass") is not None:
            player = play.get("Player")
            passes[player] += 1
            complete[player] += play.get("Evaluation") == "successfullyCompleted"

    tracks, ball_frames, stoppages = read_tracks(next(source.glob(f"*observed*{match_id}.xml")), roster)
    starts_in_play = {
        half: {frame for frame in frames if frame % STRIDE == 0
               and all(frame + offset in frames for offset in range(1, STRIDE + 1))}
        for half, frames in ball_frames.items()
    }

    all_speeds, live_speeds = defaultdict(list), defaultdict(list)
    rejected = Counter()
    for half, person, starts, speed, bad_count in tracks:
        live = np.fromiter((i in starts_in_play[half] for i in starts), dtype=bool, count=len(starts))
        all_speeds[person].append(speed)
        live_speeds[person].append(speed[live])
        rejected[person] += bad_count

    players = []
    outfield_all, outfield_live = [], []
    for person, runs in all_speeds.items():
        club, name, position = roster[person]
        all_mps, live_mps = np.concatenate(runs), np.concatenate(live_speeds[person])
        if position != "TW":
            outfield_all.append(all_mps)
            outfield_live.append(live_mps)
        players.append({
            "match_id": match_id, "player_id": person, "player": name, "club": club,
            "position_dfl": position, "tracking_seconds": round(len(all_mps) * STRIDE / FPS, 1),
            "distance_km_xy": round(float(all_mps.sum()) * STRIDE / FPS / 1000, 3),
            "open_play_passes": passes[person], "completed_open_play_passes": complete[person],
            "rejected_windows": rejected[person], **speed_fields(all_mps, "all"),
            **speed_fields(live_mps, "in_play"),
        })

    info = meta.find(".//OtherGameInformation")
    metadata_net = sum(int(info.get("PlayingTime" + half)) for half in ("FirstHalf", "SecondHalf")) / 1000
    tracking_net = sum(map(len, ball_frames.values())) / FPS
    gross = sum(int(info.get("TotalTime" + half)) for half in ("FirstHalf", "SecondHalf")) / 1000
    assert abs(metadata_net - tracking_net) < 60, (match_id, metadata_net, tracking_net)
    non_roster = passes.keys() - all_speeds.keys()
    assert not non_roster, (match_id, non_roster)
    match = {
        "match_id": match_id, "home": general.get("HomeTeamName"), "away": general.get("GuestTeamName"),
        "score": general.get("Result"), "net_play_seconds_metadata": round(metadata_net, 2),
        "net_play_seconds_tracking": round(tracking_net, 2),
        "gross_play_seconds_metadata": round(gross, 2), "stoppages_at_least_one_second": stoppages,
        "open_play_passes": sum(passes.values()), "completed_open_play_passes": sum(complete.values()),
        **speed_fields(np.concatenate(outfield_all), "all_outfield"),
        **speed_fields(np.concatenate(outfield_live), "in_play_outfield"),
    }
    return players, match


def write_rows(path, rows):
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    results = [read_match(args.source, match) for match in MATCH_IDS]
    write_rows(args.output / "tracking_players.csv", [p for players, _ in results for p in players])
    write_rows(args.output / "tracking_matches.csv", [match for _, match in results])
