import csv
import glob
import html as html_lib
import io
import json
import math
import os
import re
import unicodedata
import zipfile
from collections import defaultdict

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE_DIR = os.path.join(BASE_DIR, ".data_cache")
WIKI_DIR = os.path.join(CACHE_DIR, "wiki")
OUT_DIR = os.path.join(BASE_DIR, "data")
os.makedirs(OUT_DIR, exist_ok=True)


def norm_text(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"<sup[^>]*>.*?</sup>", "", s, flags=re.S)
    s = re.sub(r"\[[^\]]*\]", "", s)
    s = s.replace("†", "").replace("*", "").replace("‡", "")
    s = re.sub(r"\s+", " ", s).strip()
    return s


def clean_player_name(s: str) -> str:
    s = norm_text(s)
    s = re.sub(r"\s*\(\d+\)$", "", s)
    s = re.sub(r"\d+$", "", s).strip()
    # Normalize dotted initials like "M.S. Dhoni" -> "MS Dhoni"
    s = re.sub(r"\b([A-Z])\.([A-Z])\.", r"\1\2", s)
    s = re.sub(r"\b([A-Z])\.", r"\1", s)
    return re.sub(r"\s+", " ", s).strip()


def norm_key(s: str) -> str:
    s = norm_text(s).lower()
    s = re.sub(r"[^a-z0-9 ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def surname_and_initial(name: str):
    parts = norm_key(name).split()
    if not parts:
        return ("", "")
    if len(parts) == 1:
        return (parts[0], "")
    # Cricsheet style: "V Kohli", "JJ Bumrah", "SPD Smith" or full "Virat Kohli"
    return (parts[-1], parts[0][0])


def clean_int(val: str, default: int = 0) -> int:
    s = norm_text(val).replace(",", "").replace("+", "")
    if not s or s in ("—", "-", "–", "N/A"):
        return default
    m = re.search(r"-?\d+", s)
    return int(m.group(0)) if m else default


def clean_float(val: str, default: float = 0.0) -> float:
    s = norm_text(val).replace(",", "")
    if not s or s in ("—", "-", "–", "N/A"):
        return default
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    return float(m.group(0)) if m else default


def load_people_registry():
    """Load Cricsheet people.csv + names.csv for ESPNcricinfo & Cricbuzz IDs."""
    by_unique = {}
    by_norm = defaultdict(list)

    people_path = os.path.join(CACHE_DIR, "people.csv")
    if os.path.exists(people_path):
        with open(people_path, encoding="utf-8", errors="ignore") as f:
            for row in csv.DictReader(f):
                uid = row.get("identifier", "").strip()
                uname = row.get("unique_name", "").strip()
                name = row.get("name", "").strip()
                rec = {
                    "id": uid,
                    "name": name or uname,
                    "unique_name": uname,
                    "cricinfo": row.get("key_cricinfo", "").strip(),
                    "cricbuzz": row.get("key_cricbuzz", "").strip(),
                }
                if uname:
                    by_unique[uname] = rec
                    by_norm[norm_key(uname)].append(rec)
                if name:
                    by_norm[norm_key(name)].append(rec)
                if uid:
                    by_unique[uid] = rec

    names_path = os.path.join(CACHE_DIR, "names.csv")
    if os.path.exists(names_path):
        with open(names_path, encoding="utf-8", errors="ignore") as f:
            for row in csv.DictReader(f):
                uid = row.get("identifier", "").strip()
                alt = row.get("name", "").strip()
                if uid in by_unique and alt:
                    rec = by_unique[uid]
                    # Prefer longest non-initial full-ish name if needed
                    by_norm[norm_key(alt)].append(rec)

    return by_unique, by_norm


def parse_cricsheet_zip(zip_filename: str, fmt_label: str):
    """Aggregate ball-by-ball stats for every male player in Cricsheet zip."""
    zpath = os.path.join(CACHE_DIR, zip_filename)
    players = {}

    def get_p(name: str):
        if name not in players:
            players[name] = {
                "name": name,
                "countries": defaultdict(int),
                "matches": set(),
                "innings_set": set(),
                "innings_runs": defaultdict(int),
                "innings_out": set(),
                "runs": 0,
                "balls_faced": 0,
                "hundreds": 0,
                "fifties": 0,
                "high_score": 0,
                "high_not_out": False,
                "balls_bowled": 0,
                "runs_conceded": 0,
                "wickets": 0,
                "match_bowl": defaultdict(lambda: [0, 0]),  # match -> [wkts, runs]
                "five_wickets": 0,
                "catches": 0,
                "stumpings": 0,
                "min_year": 9999,
                "max_year": 0,
                "registry_id": "",
            }
        return players[name]

    with zipfile.ZipFile(zpath) as z:
        names = z.namelist()
        info_files = [n for n in names if n.endswith("_info.csv")]
        ball_files = [n for n in names if not n.endswith("_info.csv") and n.endswith(".csv")]

        for inf in info_files:
            match_id = inf.replace("_info.csv", "")
            with z.open(inf) as f:
                for raw in io.TextIOWrapper(f, encoding="utf-8", errors="ignore"):
                    parts = [p.strip() for p in raw.strip().split(",")]
                    if len(parts) >= 4 and parts[0] == "info" and parts[1] == "player":
                        team = parts[2]
                        pname = parts[3]
                        p = get_p(pname)
                        p["matches"].add(match_id)
                        p["countries"][team] += 1
                    elif len(parts) >= 5 and parts[0] == "info" and parts[1] == "registry" and parts[2] == "people":
                        pname = parts[3]
                        reg_id = parts[4]
                        if pname in players and not players[pname]["registry_id"]:
                            players[pname]["registry_id"] = reg_id
                    elif len(parts) >= 3 and parts[0] == "info" and parts[1] == "date":
                        yr_m = re.match(r"(\d{4})", parts[2])
                        if yr_m:
                            yr = int(yr_m.group(1))
                            # track later via ball file or skip

        for bf in ball_files:
            with z.open(bf) as f:
                reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="ignore"))
                for row in reader:
                    mid = row.get("match_id", "")
                    sdate = row.get("start_date", "")
                    yr = int(sdate[:4]) if len(sdate) >= 4 and sdate[:4].isdigit() else 0
                    inn = row.get("innings", "1")
                    bat_team = row.get("batting_team", "")
                    bowl_team = row.get("bowling_team", "")
                    striker = row.get("striker", "")
                    non_striker = row.get("non_striker", "")
                    bowler = row.get("bowler", "")

                    runs_bat = int(row.get("runs_off_bat") or 0)
                    extras = int(row.get("extras") or 0)
                    wides = int(row.get("wides") or 0)
                    noballs = int(row.get("noballs") or 0)
                    byes = int(row.get("byes") or 0)
                    legbyes = int(row.get("legbyes") or 0)
                    penalty = int(row.get("penalty") or 0)

                    if striker:
                        ps = get_p(striker)
                        ps["matches"].add(mid)
                        if bat_team:
                            ps["countries"][bat_team] += 1
                        if yr:
                            ps["min_year"] = min(ps["min_year"], yr)
                            ps["max_year"] = max(ps["max_year"], yr)
                        ik = (mid, inn)
                        ps["innings_set"].add(ik)
                        ps["runs"] += runs_bat
                        ps["innings_runs"][ik] += runs_bat
                        if wides == 0:
                            ps["balls_faced"] += 1

                    if non_striker:
                        pns = get_p(non_striker)
                        pns["matches"].add(mid)
                        if bat_team:
                            pns["countries"][bat_team] += 1
                        if yr:
                            pns["min_year"] = min(pns["min_year"], yr)
                            pns["max_year"] = max(pns["max_year"], yr)
                        pns["innings_set"].add((mid, inn))

                    if bowler:
                        pb = get_p(bowler)
                        pb["matches"].add(mid)
                        if bowl_team:
                            pb["countries"][bowl_team] += 1
                        if yr:
                            pb["min_year"] = min(pb["min_year"], yr)
                            pb["max_year"] = max(pb["max_year"], yr)
                        if wides == 0 and noballs == 0:
                            pb["balls_bowled"] += 1
                        # runs conceded excludes byes, legbyes, penalty
                        rc = runs_bat + wides + noballs
                        pb["runs_conceded"] += rc
                        pb["match_bowl"][(mid, inn)][1] += rc

                    wtype = (row.get("wicket_type") or "").strip().lower()
                    dismissed = (row.get("player_dismissed") or "").strip()
                    if dismissed and wtype and wtype != "retired hurt" and wtype != "retired not out":
                        if dismissed in players:
                            players[dismissed]["innings_out"].add((mid, inn))
                        if bowler and wtype in ("bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"):
                            pb = get_p(bowler)
                            pb["wickets"] += 1
                            pb["match_bowl"][(mid, inn)][0] += 1
                        f1 = (row.get("fielder_1") or "").strip()
                        if wtype == "caught" and f1:
                            pf = get_p(f1)
                            pf["catches"] += 1
                        elif wtype == "caught and bowled" and bowler:
                            get_p(bowler)["catches"] += 1
                        elif wtype == "stumped" and f1:
                            get_p(f1)["stumpings"] += 1

    # Finalize derived metrics
    out = {}
    for pname, p in players.items():
        if not p["matches"]:
            continue
        country = max(p["countries"].items(), key=lambda x: x[1])[0] if p["countries"] else "International"
        inns = len(p["innings_set"])
        outs = len(p["innings_out"])
        not_outs = max(0, inns - outs)
        bat_avg = round(p["runs"] / outs, 2) if outs > 0 else float(p["runs"])
        sr = round((p["runs"] / p["balls_faced"]) * 100, 2) if p["balls_faced"] > 0 else 0.0

        hs = 0
        hs_no = False
        hundreds = 0
        fifties = 0
        for ik, r in p["innings_runs"].items():
            is_no = ik not in p["innings_out"]
            if r > hs or (r == hs and is_no and not hs_no):
                hs = r
                hs_no = is_no
            if r >= 100:
                hundreds += 1
            elif r >= 50:
                fifties += 1

        overs = p["balls_bowled"] / 6.0
        econ = round(p["runs_conceded"] / overs, 2) if overs > 0 else 0.0
        bowl_avg = round(p["runs_conceded"] / p["wickets"], 2) if p["wickets"] > 0 else 0.0

        best_w, best_r = 0, 999
        five_w = 0
        for _, (mw, mr) in p["match_bowl"].items():
            if mw >= 5:
                five_w += 1
            if mw > best_w or (mw == best_w and mw > 0 and mr < best_r):
                best_w, best_r = mw, mr
        bbi = f"{best_w}/{best_r}" if best_w > 0 else "—"

        y1 = p["min_year"] if p["min_year"] < 9999 else 2005
        y2 = p["max_year"] if p["max_year"] > 0 else y1
        span = f"{y1}–{y2}" if y1 != y2 else str(y1)

        out[pname] = {
            "name": pname,
            "country": country,
            "span": span,
            "matches": len(p["matches"]),
            "innings": inns,
            "runs": p["runs"],
            "battingAvg": bat_avg,
            "strikeRate": sr,
            "highScore": f"{hs}{'*' if hs_no and hs > 0 else ''}" if inns > 0 else "—",
            "hundreds": hundreds,
            "fifties": fifties,
            "wickets": p["wickets"],
            "bowlingAvg": bowl_avg,
            "economy": econ,
            "bestBowling": bbi,
            "fiveWickets": five_w,
            "catches": p["catches"],
            "stumpings": p["stumpings"],
            "registry_id": p["registry_id"],
        }
    print(f"Cricsheet {fmt_label}: parsed {len(out)} players")
    return out


def parse_wiki_tables(fmt_suffix: str):
    """Parse Wikipedia Test / ODI / Twenty20_International cricketer tables."""
    countries = [
        ("England", "England"),
        ("Australia", "Australia"),
        ("South Africa", "South_Africa"),
        ("West Indies", "West_Indies"),
        ("New Zealand", "New_Zealand"),
        ("India", "India"),
        ("Pakistan", "Pakistan"),
        ("Sri Lanka", "Sri_Lanka"),
        ("Zimbabwe", "Zimbabwe"),
        ("Bangladesh", "Bangladesh"),
        ("Ireland", "Ireland"),
        ("Afghanistan", "Afghanistan"),
    ]
    results = []
    for country, slug in countries:
        fpath = os.path.join(WIKI_DIR, f"List_of_{slug}_{fmt_suffix}.json")
        if not os.path.exists(fpath):
            continue
        data = json.loads(open(fpath, encoding="utf-8").read())
        raw_html = data.get("parse", {}).get("text", {}).get("*", "")
        tables = re.findall(r"<table[^>]*wikitable[^>]*>.*?</table>", raw_html, flags=re.S)
        for tbl in tables:
            rows = re.findall(r"<tr[^>]*>.*?</tr>", tbl, flags=re.S)
            if len(rows) < 3:
                continue
            header_idx = -1
            headers = []
            for idx, r in enumerate(rows[:4]):
                cells = [norm_text(html_lib.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<sup[^>]*>.*?</sup>", "", c, flags=re.S)))) for c in re.findall(r"<t[hd][^>]*>.*?</t[hd]>", r, flags=re.S)]
                if any(c.lower() == "name" for c in cells):
                    header_idx = idx
                    headers = cells
                    break
            if header_idx < 0:
                continue

            # Map columns carefully (handle duplicate Runs / Avg headers)
            col_map = {}
            seen_runs = 0
            seen_avg = 0
            for ci, h in enumerate(headers):
                hl = h.lower()
                if hl == "name":
                    col_map["name"] = ci
                elif hl in ("career", "span"):
                    col_map["span"] = ci
                elif hl.startswith("first"):
                    col_map["first"] = ci
                elif hl.startswith("last"):
                    col_map["last"] = ci
                elif hl == "mat":
                    col_map["mat"] = ci
                elif hl == "inn":
                    col_map["inn"] = ci
                elif hl == "runs":
                    if seen_runs == 0:
                        col_map["runs"] = ci
                    else:
                        col_map["bowl_runs"] = ci
                    seen_runs += 1
                elif hl == "hs":
                    col_map["hs"] = ci
                elif hl in ("avg", "ave"):
                    if seen_avg == 0:
                        col_map["bat_avg"] = ci
                    else:
                        col_map["bowl_avg"] = ci
                    seen_avg += 1
                elif hl == "100/50":
                    col_map["100_50"] = ci
                elif hl == "100":
                    col_map["100"] = ci
                elif hl == "50":
                    col_map["50"] = ci
                elif hl in ("wkt", "wkts"):
                    col_map["wkt"] = ci
                elif hl in ("bbi", "bb", "best", "bbm"):
                    if "bbi" not in col_map:
                        col_map["bbi"] = ci
                elif hl in ("5wi", "5/10 wicket"):
                    col_map["5w"] = ci
                elif hl in ("ca", "ct"):
                    col_map["ca"] = ci
                elif hl == "st":
                    col_map["st"] = ci

            if "name" not in col_map or "mat" not in col_map:
                continue

            for r in rows[header_idx + 1:]:
                raw_cells = re.findall(r"<t[hd][^>]*>.*?</t[hd]>", r, flags=re.S)
                if len(raw_cells) < 5:
                    continue
                vals = [norm_text(html_lib.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<sup[^>]*>.*?</sup>", "", c, flags=re.S)))) for c in raw_cells]
                # Skip subheader or notes
                if col_map["name"] >= len(vals):
                    continue
                pname = clean_player_name(vals[col_map["name"]])
                if not pname or pname.lower() in ("name", "player", "note", "notes"):
                    continue
                if re.match(r"^\d+$", pname):
                    continue

                def g(k):
                    idx = col_map.get(k)
                    return vals[idx] if idx is not None and idx < len(vals) else ""

                mat = clean_int(g("mat"), 0)
                if mat <= 0:
                    continue

                span = g("span")
                if not span:
                    y1, y2 = g("first"), g("last")
                    if y1 and y2:
                        span = f"{y1}–{y2}" if y1 != y2 else y1
                    else:
                        span = y1 or y2 or "—"

                inn = clean_int(g("inn"), 0)
                runs = clean_int(g("runs"), 0)
                hs = g("hs") or "—"
                bat_avg = clean_float(g("bat_avg"), 0.0)

                hundreds = clean_int(g("100"), 0)
                fifties = clean_int(g("50"), 0)
                if g("100_50") and "/" in g("100_50"):
                    parts_150 = g("100_50").split("/")
                    hundreds = clean_int(parts_150[0], 0)
                    fifties = clean_int(parts_150[1], 0)

                wkt = clean_int(g("wkt"), 0)
                bbi = g("bbi") or "—"
                bowl_avg = clean_float(g("bowl_avg"), 0.0)
                five_w = 0
                if g("5w"):
                    five_w = clean_int(g("5w").split("/")[0], 0)
                catches = clean_int(g("ca"), 0)
                stumpings = clean_int(g("st"), 0)

                results.append({
                    "name": pname,
                    "country": country,
                    "span": span,
                    "matches": mat,
                    "innings": inn if inn > 0 else mat,
                    "runs": runs,
                    "highScore": hs,
                    "battingAvg": bat_avg,
                    "hundreds": hundreds,
                    "fifties": fifties,
                    "wickets": wkt,
                    "bestBowling": bbi,
                    "bowlingAvg": bowl_avg,
                    "fiveWickets": five_w,
                    "catches": catches,
                    "stumpings": stumpings,
                    "strikeRate": 0.0,
                    "economy": 0.0,
                })
    print(f"Wikipedia {fmt_suffix}: parsed {len(results)} rows")
    return results


def classify_and_rate(p: dict, fmt: str):
    """Assign Role, OVR (32-99), Quality Tier (S..F), Base Price (Lakhs), and Auction Set."""
    m = max(1, p["matches"])
    runs = p["runs"]
    b_avg = p["battingAvg"]
    sr = p["strikeRate"]
    wkts = p["wickets"]
    bw_avg = p["bowlingAvg"]
    econ = p["economy"]
    stumpings = p["stumpings"]
    catches = p["catches"]
    hundreds = p["hundreds"]
    fifties = p["fifties"]

    # Determine Role
    bat_volume = runs / m
    bowl_volume = wkts / m
    is_wk = stumpings >= 3 or (stumpings >= 1 and m <= 25 and wkts <= 2)
    if is_wk:
        role = "WK"
    elif (runs >= 400 and wkts >= 40 and bowl_volume >= 0.45 and bat_volume >= 14) or (
        bat_volume >= 16 and bowl_volume >= 0.65 and m >= 3
    ):
        role = "AR"
    elif bowl_volume >= 0.7 and bat_volume < 22:
        role = "BOWL"
    elif wkts > 0 and runs == 0:
        role = "BOWL"
    elif bat_volume >= 15 or runs >= 300:
        role = "BAT"
    elif bowl_volume >= 0.35:
        role = "BOWL"
    else:
        role = "BAT" if runs >= wkts * 15 else "BOWL"

    # Format-specific Quality Score (0..100 raw -> mapped to 32..99 OVR)
    # Sample-size confidence dampener so 1-match wonders don't beat 100-match legends
    if fmt == "TEST":
        conf = min(1.0, math.log1p(m) / math.log1p(45))
        bat_skill = (min(b_avg, 65.0) / 55.0) * 55.0 + min(22.0, math.log1p(runs) * 2.3) + min(12.0, hundreds * 0.45)
        bowl_skill = 0.0
        if wkts > 0 and bw_avg > 0:
            eff_avg = max(16.0, min(65.0, bw_avg))
            bowl_skill = ((52.0 - eff_avg) / 30.0) * 52.0 + min(24.0, math.log1p(wkts) * 3.6) + min(10.0, p["fiveWickets"] * 0.5)
        field_bonus = min(6.0, (stumpings * 0.25) + (catches / max(1, m)) * 2.5)
        raw_base = 34.0
    elif fmt == "ODI":
        conf = min(1.0, math.log1p(m) / math.log1p(65))
        sr_eff = sr if sr > 0 else 78.0
        bat_skill = (min(b_avg, 58.0) / 48.0) * 48.0 + (min(max(sr_eff - 55.0, 0.0), 75.0) / 75.0) * 14.0 + min(20.0, math.log1p(runs) * 2.1)
        bowl_skill = 0.0
        if wkts > 0:
            eff_avg = max(16.0, min(60.0, bw_avg if bw_avg > 0 else 36.0))
            econ_eff = econ if econ > 0 else 5.2
            bowl_skill = ((50.0 - eff_avg) / 28.0) * 44.0 + max(0.0, (6.5 - econ_eff) * 4.0) + min(22.0, math.log1p(wkts) * 3.4)
        field_bonus = min(6.0, (stumpings * 0.22) + (catches / max(1, m)) * 3.0)
        raw_base = 34.0
    else:  # T20I
        conf = min(1.0, math.log1p(m) / math.log1p(45))
        sr_eff = sr if sr > 0 else 118.0
        bat_skill = (min(b_avg, 48.0) / 38.0) * 38.0 + (min(max(sr_eff - 85.0, 0.0), 85.0) / 85.0) * 24.0 + min(20.0, math.log1p(runs) * 2.3)
        bowl_skill = 0.0
        if wkts > 0:
            eff_avg = max(12.0, min(50.0, bw_avg if bw_avg > 0 else 28.0))
            econ_eff = econ if econ > 0 else 7.8
            bowl_skill = ((42.0 - eff_avg) / 25.0) * 38.0 + max(0.0, (9.8 - econ_eff) * 5.0) + min(22.0, math.log1p(wkts) * 3.9)
        field_bonus = min(6.0, (stumpings * 0.28) + (catches / max(1, m)) * 3.5)
        raw_base = 32.0

    if role == "AR":
        core_skill = max(bat_skill, bowl_skill) * 0.65 + min(bat_skill, bowl_skill) * 0.62
    elif role == "WK":
        core_skill = bat_skill * 0.96 + min(4.5, stumpings * 0.08 + catches * 0.025)
    elif role == "BOWL":
        core_skill = bowl_skill * 0.96 + bat_skill * 0.14
    else:
        core_skill = bat_skill * 0.98 + bowl_skill * 0.10

    # Tier boost for Full Members vs associate opposition strength
    full_members = {
        "India", "Australia", "England", "South Africa", "New Zealand",
        "Pakistan", "West Indies", "Sri Lanka", "Bangladesh", "Zimbabwe", "Ireland", "Afghanistan"
    }
    is_full = p["country"] in full_members
    opp_factor = 1.0 if is_full else 0.78
    member_bonus = 7.0 if is_full else 0.0

    score = raw_base + (core_skill * 0.68 * opp_factor + field_bonus + member_bonus) * (0.32 + 0.68 * conf)
    if not is_full:
        score = min(84.0, score)
    ovr = int(max(32, min(99, round(score))))

    # Tier & Base Price (Worst to Best)
    if ovr >= 88:
        tier, tier_label, base_price = "S", "Marquee Icon", 200  # ₹2.00 Cr
        auction_set = "Marquee Icons"
    elif ovr >= 80:
        tier, tier_label, base_price = "A", "Elite Star", 150    # ₹1.50 Cr
        auction_set = {
            "BAT": "Elite Batters", "BOWL": "Strike Bowlers",
            "AR": "Premier All-Rounders", "WK": "Star Wicketkeepers"
        }[role]
    elif ovr >= 70:
        tier, tier_label, base_price = "B", "Proven Starter", 100  # ₹1.00 Cr
        auction_set = {
            "BAT": "Proven Batters", "BOWL": "Frontline Bowlers",
            "AR": "Impact All-Rounders", "WK": "Glovework Specialists"
        }[role]
    elif ovr >= 60:
        tier, tier_label, base_price = "C", "Solid Int'l", 50      # ₹50 L
        auction_set = "Solid Internationals"
    elif ovr >= 50:
        tier, tier_label, base_price = "D", "Squad Depth", 20      # ₹20 L
        auction_set = "Squad Depth"
    else:
        tier, tier_label, base_price = "F", "Rookie / Fringe", 10  # ₹10 L
        auction_set = "Uncapped & Fringe"

    p["role"] = role
    p["ovr"] = ovr
    p["tier"] = tier
    p["tierLabel"] = tier_label
    p["basePrice"] = base_price
    p["set"] = auction_set
    return p


def match_cricsheet(wiki_row, cs_dict, cs_by_surname_country, people_by_norm):
    """Find matching Cricsheet record & people registry entry for a Wikipedia player."""
    nk = norm_key(wiki_row["name"])
    country = wiki_row["country"]
    sur, ini = surname_and_initial(wiki_row["name"])

    cs_match = None
    # Exact key lookup in cs_dict
    for cname, rec in cs_dict.items():
        if norm_key(cname) == nk:
            cs_match = rec
            break

    if not cs_match and (sur, ini, country) in cs_by_surname_country:
        cands = cs_by_surname_country[(sur, ini, country)]
        # Pick candidate closest in matches or highest matches
        cs_match = max(cands, key=lambda x: x["matches"])
    elif not cs_match and (sur, country) in cs_by_surname_country:
        cands = cs_by_surname_country[(sur, country)]
        cs_match = max(cands, key=lambda x: x["matches"])

    cricinfo_id = ""
    cricbuzz_id = ""
    if cs_match and cs_match.get("registry_id"):
        # lookup in people_by_norm or people_by_unique
        pass
    for cand_rec in people_by_norm.get(nk, []):
        if cand_rec.get("cricinfo"):
            cricinfo_id = cand_rec["cricinfo"]
        if cand_rec.get("cricbuzz"):
            cricbuzz_id = cand_rec["cricbuzz"]
        if cricinfo_id:
            break

    return cs_match, cricinfo_id, cricbuzz_id


def build_format(fmt: str, cs_zip: str, wiki_suffix: str, people_by_unique, people_by_norm):
    cs_players = parse_cricsheet_zip(cs_zip, fmt)
    wiki_rows = parse_wiki_tables(wiki_suffix) if wiki_suffix else []

    # Index Cricsheet players by (surname, initial, country) and (surname, country)
    cs_idx = defaultdict(list)
    for cname, rec in cs_players.items():
        sur, ini = surname_and_initial(cname)
        cs_idx[(sur, ini, rec["country"])].append(rec)
        cs_idx[(sur, rec["country"])].append(rec)

    used_cs_names = set()
    final_players = []
    seen_name_country = set()

    # 1. Process Wikipedia Full Member entries first (great full names & historical spans)
    for wr in wiki_rows:
        key_nc = (norm_key(wr["name"]), wr["country"])
        if key_nc in seen_name_country:
            continue
        seen_name_country.add(key_nc)

        cs_match, ci_id, cb_id = match_cricsheet(wr, cs_players, cs_idx, people_by_norm)
        if cs_match:
            used_cs_names.add(cs_match["name"])
            if cs_match.get("registry_id") and cs_match["registry_id"] in people_by_unique:
                reg = people_by_unique[cs_match["registry_id"]]
                ci_id = ci_id or reg.get("cricinfo", "")
                cb_id = cb_id or reg.get("cricbuzz", "")
            # Enrich Strike Rate, Economy, and latest year/matches if Cricsheet has more recent data
            if cs_match["strikeRate"] > 0:
                wr["strikeRate"] = cs_match["strikeRate"]
            if cs_match["economy"] > 0:
                wr["economy"] = cs_match["economy"]
            if cs_match["matches"] > wr["matches"] and fmt == "T20I":
                wr["matches"] = cs_match["matches"]
                wr["runs"] = max(wr["runs"], cs_match["runs"])
                wr["wickets"] = max(wr["wickets"], cs_match["wickets"])

        p = {
            "id": f"{fmt.lower()}_{len(final_players)+1:04d}",
            "name": wr["name"],
            "country": wr["country"],
            "format": fmt,
            "span": wr["span"],
            "matches": wr["matches"],
            "innings": wr["innings"],
            "runs": wr["runs"],
            "battingAvg": round(wr["battingAvg"], 2),
            "strikeRate": round(wr["strikeRate"], 2),
            "highScore": wr["highScore"],
            "hundreds": wr["hundreds"],
            "fifties": wr["fifties"],
            "wickets": wr["wickets"],
            "bowlingAvg": round(wr["bowlingAvg"], 2),
            "economy": round(wr["economy"], 2),
            "bestBowling": wr["bestBowling"],
            "fiveWickets": wr["fiveWickets"],
            "catches": wr["catches"],
            "stumpings": wr["stumpings"],
            "cricinfoId": ci_id or None,
            "cricbuzzId": cb_id or None,
            "source": "ESPN/Cricsheet + Archive" if cs_match else "International Archive",
        }
        classify_and_rate(p, fmt)
        final_players.append(p)

    # 2. Add remaining Cricsheet players (Associate nations, modern debutants, etc.)
    for cname, cs in cs_players.items():
        if cname in used_cs_names:
            continue
        reg = people_by_unique.get(cs.get("registry_id", "")) or people_by_unique.get(cname)
        display_name = cname
        ci_id = reg.get("cricinfo", "") if reg else ""
        cb_id = reg.get("cricbuzz", "") if reg else ""
        if not ci_id:
            for cand in people_by_norm.get(norm_key(cname), []):
                if cand.get("cricinfo"):
                    ci_id = cand["cricinfo"]
                    cb_id = cb_id or cand.get("cricbuzz", "")
                    break

        key_nc = (norm_key(display_name), cs["country"])
        if key_nc in seen_name_country:
            continue
        seen_name_country.add(key_nc)

        p = {
            "id": f"{fmt.lower()}_{len(final_players)+1:04d}",
            "name": display_name,
            "country": cs["country"],
            "format": fmt,
            "span": cs["span"],
            "matches": cs["matches"],
            "innings": cs["innings"],
            "runs": cs["runs"],
            "battingAvg": round(cs["battingAvg"], 2),
            "strikeRate": round(cs["strikeRate"], 2),
            "highScore": cs["highScore"],
            "hundreds": cs["hundreds"],
            "fifties": cs["fifties"],
            "wickets": cs["wickets"],
            "bowlingAvg": round(cs["bowlingAvg"], 2),
            "economy": round(cs["economy"], 2),
            "bestBowling": cs["bestBowling"],
            "fiveWickets": cs["fiveWickets"],
            "catches": cs["catches"],
            "stumpings": cs["stumpings"],
            "cricinfoId": ci_id or None,
            "cricbuzzId": cb_id or None,
            "source": "Cricsheet + ESPN/Cricbuzz ID" if ci_id else "Cricsheet Ball-by-Ball",
        }
        classify_and_rate(p, fmt)
        final_players.append(p)

    # Sort descending by OVR, then matches, and clean None keys
    final_players.sort(key=lambda x: (-x["ovr"], -x["matches"], -x["runs"]))
    for idx, p in enumerate(final_players, 1):
        p["id"] = f"{fmt.lower()}_{idx:04d}"
        if not p["cricinfoId"]:
            p.pop("cricinfoId", None)
        if not p["cricbuzzId"]:
            p.pop("cricbuzzId", None)

    return final_players


def main():
    people_by_unique, people_by_norm = load_people_registry()

    meta = {}
    specs = [
        ("TEST", "tests_male_csv2.zip", "Test_cricketers", "players_test.json"),
        ("ODI", "odis_male_csv2.zip", "ODI_cricketers", "players_odi.json"),
        ("T20I", "t20s_male_csv2.zip", "Twenty20_International_cricketers", "players_t20i.json"),
    ]
    for fmt, cs_zip, wiki_suf, out_fn in specs:
        players = build_format(fmt, cs_zip, wiki_suf, people_by_unique, people_by_norm)
        out_path = os.path.join(OUT_DIR, out_fn)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(players, f, separators=(",", ":"))
        tiers = defaultdict(int)
        for p in players:
            tiers[p["tier"]] += 1
        meta[fmt] = {
            "count": len(players),
            "tiers": dict(tiers),
            "top5": [(p["name"], p["country"], p["ovr"], p["tier"], p["basePrice"]) for p in players[:5]],
            "bottom5": [(p["name"], p["country"], p["ovr"], p["tier"], p["basePrice"]) for p in players[-5:]],
        }
        print(f"SAVED {out_fn}: {len(players)} players | tiers={dict(tiers)}")
        print("  Top 5:", meta[fmt]["top5"])
        print("  Bottom 5:", meta[fmt]["bottom5"])

    with open(os.path.join(OUT_DIR, "meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)


if __name__ == "__main__":
    main()
