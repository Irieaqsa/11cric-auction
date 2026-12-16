import csv
import glob
import html as html_lib
from html.parser import HTMLParser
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


class WikiTableParser(HTMLParser):
    """Parse Wikipedia wikitables preserving colspan/rowspan in header grids."""
    def __init__(self):
        super().__init__()
        self.tables = []
        self._in_table = 0
        self._cur_table = None
        self._cur_row = None
        self._in_cell = False
        self._cell_tag = ""
        self._cell_attrs = {}
        self._cell_buf = []
        self._skip_sup = 0
        self._skip_style = 0

    def handle_starttag(self, tag, attrs):
        attrs_d = dict(attrs)
        if tag == "table":
            cls = attrs_d.get("class", "")
            if "wikitable" in cls or self._in_table > 0:
                if self._in_table == 0:
                    self._cur_table = []
                self._in_table += 1
        elif self._in_table == 1:
            if tag == "tr":
                self._cur_row = []
            elif tag in ("th", "td") and self._cur_row is not None:
                self._in_cell = True
                self._cell_tag = tag
                self._cell_attrs = attrs_d
                self._cell_buf = []
            elif self._in_cell:
                if tag == "sup":
                    self._skip_sup += 1
                elif tag == "style":
                    self._skip_style += 1

    def handle_endtag(self, tag):
        if tag == "table" and self._in_table > 0:
            self._in_table -= 1
            if self._in_table == 0 and self._cur_table is not None:
                self.tables.append(self._cur_table)
                self._cur_table = None
        elif self._in_table == 1:
            if self._in_cell and tag == "sup" and self._skip_sup > 0:
                self._skip_sup -= 1
            elif self._in_cell and tag == "style" and self._skip_style > 0:
                self._skip_style -= 1
            elif self._in_cell and tag == self._cell_tag:
                txt = norm_text("".join(self._cell_buf))
                cs = int(self._cell_attrs.get("colspan") or 1)
                rs = int(self._cell_attrs.get("rowspan") or 1)
                self._cur_row.append((tag, cs, rs, txt))
                self._in_cell = False
            elif tag == "tr" and self._cur_row is not None and self._cur_table is not None:
                if self._cur_row:
                    self._cur_table.append(self._cur_row)
                self._cur_row = None

    def handle_data(self, data):
        if self._in_table == 1 and self._in_cell and self._skip_sup == 0 and self._skip_style == 0:
            self._cell_buf.append(data)


def parse_wiki_tables(fmt_suffix: str):
    """Parse Wikipedia Test / ODI / Twenty20_International cricketer tables with full colspan/rowspan grid."""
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
        parser = WikiTableParser()
        parser.feed(raw_html)

        for tbl_rows in parser.tables:
            if len(tbl_rows) < 3:
                continue

            # Identify header rows (rows at top composed predominantly of <th>)
            hdr_rows = []
            data_start = 0
            for r_idx, row in enumerate(tbl_rows[:4]):
                th_count = sum(1 for tag, _, _, _ in row if tag == "th")
                if th_count >= max(2, len(row) // 2):
                    hdr_rows.append(row)
                    data_start = r_idx + 1
                else:
                    break
            if not hdr_rows:
                continue

            # Expand header rows into a 2D grid resolving colspan & rowspan
            grid = []
            occupied = {}
            max_cols = 0
            for r_i, row in enumerate(hdr_rows):
                while len(grid) <= r_i:
                    grid.append([])
                c_i = 0
                for _, cs, rs, txt in row:
                    while (r_i, c_i) in occupied:
                        c_i += 1
                    for dr in range(rs):
                        for dc in range(cs):
                            occupied[(r_i + dr, c_i + dc)] = (txt, r_i)
                    c_i += cs
                    max_cols = max(max_cols, c_i)

            num_hdr_rows = len(hdr_rows)
            group_banners = {"batting", "bowling", "fielding", "general", "ref", "ref(s)", "ref.", "notes"}
            col_leaf = []
            col_group = []
            for c_i in range(max_cols):
                # Some Wikipedia sortable tables place group banners (Batting/Bowling/Fielding) in row 0,
                # while others (e.g. England Test/ODI) place actual headers in row 0 and group banners in row 1!
                leaf = ""
                group = ""
                for r_i in range(num_hdr_rows):
                    val = occupied.get((r_i, c_i), ("", -1))[0]
                    vl = val.lower().strip()
                    if vl in ("batting", "bowling", "fielding", "general"):
                        group = vl
                    elif vl and vl not in group_banners:
                        leaf = vl
                col_leaf.append(leaf)
                col_group.append(group)

            col_map = {}
            seen_runs = 0
            seen_avg = 0
            for ci, h in enumerate(col_leaf):
                grp = col_group[ci]
                if h == "name":
                    col_map["name"] = ci
                elif h in ("career", "span"):
                    col_map["span"] = ci
                elif h.startswith("first"):
                    col_map["first"] = ci
                elif h.startswith("last"):
                    col_map["last"] = ci
                elif h == "mat":
                    col_map["mat"] = ci
                elif h == "inn":
                    col_map["inn"] = ci
                elif h == "runs":
                    if grp == "bowling" or (grp == "" and seen_runs > 0):
                        col_map["bowl_runs"] = ci
                    else:
                        col_map["runs"] = ci
                    seen_runs += 1
                elif h == "hs":
                    col_map["hs"] = ci
                elif h in ("avg", "ave"):
                    if grp == "bowling" or (grp == "" and seen_avg > 0):
                        col_map["bowl_avg"] = ci
                    else:
                        col_map["bat_avg"] = ci
                    seen_avg += 1
                elif h == "100/50":
                    col_map["100_50"] = ci
                elif h in ("100", "100s"):
                    col_map["100"] = ci
                elif h in ("50", "50s"):
                    col_map["50"] = ci
                elif h in ("wkt", "wkts"):
                    col_map["wkt"] = ci
                elif h in ("bbi", "bb", "best", "bbm"):
                    if "bbi" not in col_map:
                        col_map["bbi"] = ci
                elif h in ("5wi", "5/10 wicket"):
                    col_map["5w"] = ci
                elif h in ("ca", "ct"):
                    col_map["ca"] = ci
                elif h == "st":
                    col_map["st"] = ci

            if "name" not in col_map or "mat" not in col_map:
                continue

            for row in tbl_rows[data_start:]:
                # Expand data row respecting colspan if any
                vals = []
                for _, cs, _, txt in row:
                    vals.append(txt)
                    for _ in range(cs - 1):
                        vals.append("")
                if len(vals) < 5 or col_map["name"] >= len(vals):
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
    """Assign unbiased Role, OVR (32-99), Quality Tier (S..F), Base Price (Lakhs), and Auction Set."""
    m = max(1, p["matches"])
    runs = p["runs"]
    b_avg = p["battingAvg"]
    sr = p["strikeRate"]
    wkts = p["wickets"]
    bw_avg = p["bowlingAvg"]
    econ = p["economy"]
    stumpings = p["stumpings"]
    catches = p["catches"]

    # Determine Role accurately per format
    bat_volume = runs / m
    bowl_volume = wkts / m
    is_wk = stumpings >= 3 or (stumpings >= 1 and m <= 25 and wkts <= 2)
    if is_wk:
        role = "WK"
    elif fmt == "T20I" and (
        (runs >= 500 and wkts >= 40 and bowl_volume >= 0.45 and bat_volume >= 12)
        or (bat_volume >= 14 and bowl_volume >= 0.60 and m >= 5)
    ):
        role = "AR"
    elif fmt == "ODI" and (
        (runs >= 750 and wkts >= 50 and bowl_volume >= 0.50 and bat_volume >= 14)
        or (bat_volume >= 16 and bowl_volume >= 0.65 and m >= 5)
    ):
        role = "AR"
    elif fmt == "TEST" and (
        (runs >= 900 and wkts >= 60 and bowl_volume >= 0.60 and bat_volume >= 18)
        or (bat_volume >= 18 and bowl_volume >= 0.75 and m >= 5)
    ):
        role = "AR"
    elif bowl_volume >= 0.7 and bat_volume < 24:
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
    # Uniformly computed from stats available for ALL countries (no country-specific column bias!)
    if fmt == "TEST":
        conf = min(1.0, math.log1p(m) / math.log1p(100))
        # Batting: average + career volume + longevity
        bat_avg_eff = min(b_avg, 66.0)
        if b_avg > 66.0:
            bat_avg_eff = 66.0 + min(14.0, (b_avg - 66.0) * 0.4)
        bat_skill = (bat_avg_eff / 54.0) * 56.0 + min(28.0, math.log1p(runs) * 2.85)

        bowl_skill = 0.0
        if wkts > 0 and bw_avg > 0:
            eff_avg = max(17.0, min(65.0, bw_avg))
            bowl_skill = ((48.0 - eff_avg) / 28.0) * 54.0 + min(30.0, math.log1p(wkts) * 4.4)
        field_bonus = min(5.0, (stumpings / m) * 10.0 + (catches / m) * 2.5)
        raw_base = 33.0
    elif fmt == "ODI":
        conf = min(1.0, math.log1p(m) / math.log1p(150))
        sr_eff = sr if sr > 0 else 80.0
        bat_skill = (
            (min(b_avg, 60.0) / 50.0) * 52.0
            + (min(max(sr_eff - 60.0, 0.0), 65.0) / 65.0) * 16.0
            + min(24.0, math.log1p(runs) * 2.45)
        )
        bowl_skill = 0.0
        if wkts > 0:
            eff_avg = max(17.0, min(60.0, bw_avg if bw_avg > 0 else 36.0))
            econ_eff = econ if econ > 0 else 5.1
            bowl_skill = (
                ((48.0 - eff_avg) / 28.0) * 48.0
                + max(0.0, (6.2 - econ_eff) * 4.5)
                + min(26.0, math.log1p(wkts) * 4.1)
            )
        field_bonus = min(5.0, (stumpings / m) * 11.0 + (catches / m) * 2.8)
        raw_base = 33.0
    else:  # T20I
        conf = min(1.0, math.log1p(m) / math.log1p(105))
        sr_eff = sr if sr > 0 else 120.0
        bat_skill = (
            (min(b_avg, 50.0) / 40.0) * 40.0
            + (min(max(sr_eff - 95.0, 0.0), 80.0) / 80.0) * 25.0
            + min(26.0, math.log1p(runs) * 3.0)
        )
        bowl_skill = 0.0
        if wkts > 0:
            eff_avg = max(13.0, min(50.0, bw_avg if bw_avg > 0 else 28.0))
            econ_eff = econ if econ > 0 else 7.6
            bowl_skill = (
                ((40.0 - eff_avg) / 24.0) * 42.0
                + max(0.0, (9.4 - econ_eff) * 5.2)
                + min(26.0, math.log1p(wkts) * 4.6)
            )
        field_bonus = min(5.0, (stumpings / m) * 12.0 + (catches / m) * 3.0)
        raw_base = 32.0

    if role == "AR":
        core_skill = max(bat_skill, bowl_skill) * 0.72 + min(bat_skill, bowl_skill) * 0.34
    elif role == "WK":
        wk_gloves = min(7.0, (stumpings / m) * 10.0 + min(3.0, stumpings * 0.04))
        core_skill = bat_skill * 0.96 + wk_gloves
    elif role == "BOWL":
        core_skill = bowl_skill * 0.98 + min(4.5, bat_skill * 0.08)
    else:
        core_skill = bat_skill * 0.98 + min(4.5, bowl_skill * 0.08)

    # Full Member strength calibration (no single-country bias)
    full_members = {
        "India", "Australia", "England", "South Africa", "New Zealand",
        "Pakistan", "West Indies", "Sri Lanka", "Bangladesh", "Zimbabwe", "Ireland", "Afghanistan"
    }
    is_full = p["country"] in full_members
    opp_factor = 1.0 if is_full else 0.76
    member_bonus = 6.5 if is_full else 0.0

    score = raw_base + (core_skill * 0.67 * opp_factor + field_bonus + member_bonus) * (0.28 + 0.72 * conf)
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


def span_years(span: str):
    yrs = [int(y) for y in re.findall(r"\d{4}", span or "")]
    if not yrs:
        return (0, 9999)
    return (min(yrs), max(yrs))


def match_cricsheet(wiki_row, cs_dict, cs_by_reg_id, cs_by_surname_country, people_by_norm):
    """Find matching Cricsheet record & people registry entry for a Wikipedia player."""
    nk = norm_key(wiki_row["name"])
    country = wiki_row["country"]
    sur, ini = surname_and_initial(wiki_row["name"])
    wy1, wy2 = span_years(wiki_row.get("span", ""))

    cricinfo_id = ""
    cricbuzz_id = ""
    reg_ids = []
    for cand_rec in people_by_norm.get(nk, []):
        if cand_rec.get("id"):
            reg_ids.append(cand_rec["id"])
        if not cricinfo_id and cand_rec.get("cricinfo"):
            cricinfo_id = cand_rec["cricinfo"]
        if not cricbuzz_id and cand_rec.get("cricbuzz"):
            cricbuzz_id = cand_rec["cricbuzz"]

    cs_match = None
    # 1. Exact Cricsheet registry identifier match (handles aliases like Wanindu Hasaranga -> PWH de Silva)
    for rid in reg_ids:
        rec = cs_by_reg_id.get(rid)
        if rec and rec["country"] == country:
            cs_match = rec
            break

    # 2. Exact full normalized name match
    if not cs_match:
        for cname, rec in cs_dict.items():
            if norm_key(cname) == nk and rec["country"] == country:
                cs_match = rec
                break

    # 3. Safe (surname, first_initial, country) match with year-span & match-count disambiguation
    if not cs_match and sur and ini and (sur, ini, country) in cs_by_surname_country:
        cands = cs_by_surname_country[(sur, ini, country)]
        overlapping = []
        for c in cands:
            cy1, cy2 = span_years(c.get("span", ""))
            if cy1 <= wy2 + 1 and cy2 >= wy1 - 1:
                overlapping.append(c)
        pool = overlapping if overlapping else cands
        def cand_dist(c):
            return (
                abs(c["matches"] - wiki_row["matches"]) * 10
                + abs(c["runs"] - wiki_row["runs"]) * 0.02
                + abs(c["wickets"] - wiki_row["wickets"]) * 0.5
            )
        cs_match = min(pool, key=cand_dist)

    return cs_match, cricinfo_id, cricbuzz_id


def build_format(fmt: str, cs_zip: str, wiki_suffix: str, people_by_unique, people_by_norm):
    cs_players = parse_cricsheet_zip(cs_zip, fmt)
    wiki_rows = parse_wiki_tables(wiki_suffix) if wiki_suffix else []

    # Index Cricsheet players by registry_id and strictly by (surname, initial, country)
    cs_by_reg_id = {}
    cs_idx = defaultdict(list)
    for cname, rec in cs_players.items():
        if rec.get("registry_id"):
            cs_by_reg_id[rec["registry_id"]] = rec
        sur, ini = surname_and_initial(cname)
        if sur and ini:
            cs_idx[(sur, ini, rec["country"])].append(rec)

    used_cs_names = set()
    final_players = []
    seen_name_country = set()

    # 1. Process Wikipedia Full Member entries first (great full names & historical spans)
    for wr in wiki_rows:
        key_nc = (norm_key(wr["name"]), wr["country"])
        if key_nc in seen_name_country:
            continue
        seen_name_country.add(key_nc)

        cs_match, ci_id, cb_id = match_cricsheet(wr, cs_players, cs_by_reg_id, cs_idx, people_by_norm)
        if cs_match:
            used_cs_names.add(cs_match["name"])
            if cs_match.get("registry_id") and cs_match["registry_id"] in people_by_unique:
                reg = people_by_unique[cs_match["registry_id"]]
                ci_id = ci_id or reg.get("cricinfo", "")
                cb_id = cb_id or reg.get("cricbuzz", "")
            # Enrich Strike Rate, Economy, and fill missing/newer career totals from Cricsheet
            if cs_match["strikeRate"] > 0:
                wr["strikeRate"] = cs_match["strikeRate"]
            if cs_match["economy"] > 0:
                wr["economy"] = cs_match["economy"]
            if fmt == "T20I" and cs_match["matches"] >= wr["matches"]:
                wr["matches"] = cs_match["matches"]
                wr["runs"] = max(wr["runs"], cs_match["runs"])
                wr["wickets"] = max(wr["wickets"], cs_match["wickets"])
                if cs_match["battingAvg"] > 0 and wr["battingAvg"] == 0:
                    wr["battingAvg"] = cs_match["battingAvg"]
                if cs_match["bowlingAvg"] > 0 and wr["bowlingAvg"] == 0:
                    wr["bowlingAvg"] = cs_match["bowlingAvg"]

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
