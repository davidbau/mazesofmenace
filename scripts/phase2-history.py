#!/usr/bin/env python3
"""Rebuild leaderboard/phase2/history.json (Total score per team over time)
from the git history of leaderboard/phase2/data.json, one point per judge
mirror commit. Run from the repository root; commit the result."""
import json, subprocess

PATH = "leaderboard/phase2/data.json"
commits = subprocess.check_output(["git", "log", "--reverse", "--format=%H", "--", PATH], text=True).split()
points = []
for c in commits:
    try:
        d = json.loads(subprocess.check_output(["git", "show", f"{c}:{PATH}"], text=True))
    except Exception:
        continue
    teams = {t["owner"]: round(t["composite"], 2) for t in d.get("teams", []) if t.get("composite") is not None}
    points.append({"ts": d.get("generatedAt"), "kit": (d.get("kit") or {}).get("version"), "teams": teams})
json.dump({"format": "phase2-history-1", "points": points}, open("leaderboard/phase2/history.json", "w"), separators=(",", ":"))
print(len(points), "points")
