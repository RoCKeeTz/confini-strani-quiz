"""Genera assets/world.svg da Natural Earth 1:50m (admin-0 countries), proiezione Robinson."""
import json, math, sys, os

NE_PATH, COUNTRIES_PATH, OUT_PATH = sys.argv[1], sys.argv[2], sys.argv[3]

# Territori senza codice di gioco: a chi appartengono (criterio sovranità, territori d'oltremare inclusi)
SOVEREIGN_FIX = {
    "Somaliland": "SO",          # parte della Somalia per l'ONU
    "Northern Cyprus": "CY",     # parte di Cipro per l'ONU
}
# Aree contese o senza sovrano riconosciuto da tutti: terra non selezionabile
NEVER_SELECTABLE = {"TW", "XK", "PS", "EH", "AQ", "CK", "NU"}  # Cook e Niue: libera associazione con la NZ
NEVER_SELECTABLE_ADMIN = {"Siachen Glacier", "Antarctica"}
SOV_NAME_TO_ISO = {}  # riempito dai dati: SOVEREIGNT -> ISO del paese sovrano

LAT_MIN, LAT_MAX = -60.0, 84.0
WIDTH = 1000.0

# Robinson (1963): tabella di Snyder, interpolazione lineare ogni 5 gradi
ROB_X = [1.0000, 0.9986, 0.9954, 0.9900, 0.9822, 0.9730, 0.9600, 0.9427, 0.9216, 0.8962,
         0.8679, 0.8350, 0.7986, 0.7597, 0.7186, 0.6732, 0.6213, 0.5722, 0.5322]
ROB_Y = [0.0000, 0.0620, 0.1240, 0.1860, 0.2480, 0.3100, 0.3720, 0.4340, 0.4958, 0.5571,
         0.6176, 0.6769, 0.7346, 0.7903, 0.8435, 0.8936, 0.9394, 0.9761, 1.0000]

def robinson(lon, lat):
    a = min(abs(lat), 90.0) / 5.0
    i = min(int(a), 17)
    f = a - i
    px = ROB_X[i] + (ROB_X[i + 1] - ROB_X[i]) * f
    py = ROB_Y[i] + (ROB_Y[i + 1] - ROB_Y[i]) * f
    x = 0.8487 * px * math.radians(lon)
    y = 1.3523 * py * (1 if lat >= 0 else -1)
    return x, y

X_MAX = robinson(180, 0)[0]
Y_TOP = robinson(0, LAT_MAX)[1]
Y_BOT = robinson(0, LAT_MIN)[1]
SCALE = WIDTH / (2 * X_MAX)
HEIGHT = round((Y_TOP - Y_BOT) * SCALE)

def proj(lon, lat):
    lat = max(LAT_MIN, min(LAT_MAX, lat))
    x, y = robinson(lon, lat)
    return (x + X_MAX) * SCALE, (Y_TOP - y) * SCALE

def dp(points, tol):
    """Douglas-Peucker su anello chiuso: lo divide nel punto più lontano dal primo."""
    if len(points) > 3 and points[0] == points[-1]:
        pts = points[:-1]
        x0, y0 = pts[0]
        far = max(range(len(pts)), key=lambda i: (pts[i][0] - x0) ** 2 + (pts[i][1] - y0) ** 2)
        a = dp_open(pts[: far + 1], tol)
        b = dp_open(pts[far:] + [pts[0]], tol)
        return a[:-1] + b
    return dp_open(points, tol)

def dp_open(points, tol):
    """Douglas-Peucker iterativo su linea aperta."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]; bx, by = points[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy) or 1e-12
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = points[i]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / norm
            if d > best:
                best, idx = d, i
        if best > tol and idx > 0:
            keep[idx] = True
            stack.append((a, idx)); stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]

def ring_area(pts):
    s = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]; x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return abs(s) / 2

def polygons(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    return geom["coordinates"]

def ring_to_path(pts):
    # coordinate assolute arrotondate a 0,1 unità; poi relative per risparmiare spazio
    q = [(round(x * 10), round(y * 10)) for x, y in pts]
    out = []
    for p in q:
        if not out or p != out[-1]:
            out.append(p)
    if len(out) > 1 and out[0] == out[-1]:
        out.pop()
    if len(out) < 3:
        return None
    parts = [f"M{out[0][0]/10:g} {out[0][1]/10:g}"]
    rel = []
    for (x0, y0), (x1, y1) in zip(out, out[1:]):
        rel.append(f"{(x1-x0)/10:g} {(y1-y0)/10:g}".replace(" -", "-"))
    parts.append("l" + " ".join(rel))
    return "".join(parts) + "z"

def build(features, tol, min_area):
    groups = {}  # chiave -> lista di anelli proiettati
    for f in features:
        groups.setdefault(f["_key"], []).extend(f["_rings"])
    paths = {}
    bboxes = {}
    for key, rings in groups.items():
        simp = []
        for r in rings:
            s = dp(r, tol)
            if len(s) >= 4:
                simp.append((ring_area(s), s))
        if not simp:  # paese minuscolo: tieni almeno l'anello più grande, senza semplificare
            simp = [max(((ring_area(r), r) for r in rings), key=lambda t: t[0])]
        largest = max(a for a, _ in simp)
        kept = [r for a, r in simp if a >= min_area or a == largest]
        d = "".join(filter(None, (ring_to_path(r) for r in kept)))
        paths[key] = d
        xs = [x for r in rings for x, _ in r]; ys = [y for r in rings for _, y in r]
        bboxes[key] = (min(xs), min(ys), max(xs), max(ys), rings)
    return paths, bboxes

def main():
    ne = json.load(open(NE_PATH, encoding="utf-8"))["features"]
    countries = json.load(open(COUNTRIES_PATH, encoding="utf-8"))
    game = {c["iso2"]: c for c in countries}
    for f in ne:
        p = f["properties"]
        if p["ISO_A2_EH"] in game and p["ADMIN"] == p["SOVEREIGNT"]:
            SOV_NAME_TO_ISO[p["SOVEREIGNT"]] = p["ISO_A2_EH"]
    assignment = {}
    for f in ne:
        p = f["properties"]
        admin, iso, sov = p["ADMIN"], p["ISO_A2_EH"], p["SOVEREIGNT"]
        if admin in NEVER_SELECTABLE_ADMIN or iso in NEVER_SELECTABLE:
            key = "other"
        elif admin in SOVEREIGN_FIX:
            key = SOVEREIGN_FIX[admin]
        elif iso in game:
            key = iso
        elif sov in SOV_NAME_TO_ISO:
            key = SOV_NAME_TO_ISO[sov]
        else:
            key = "other"
        if admin == "Antarctica":
            continue
        assignment[admin] = key
        rings = []
        for poly in polygons(f["geometry"]):
            for ring in poly[:1] + poly[1:]:  # contorno esterno e buchi
                rings.append([proj(lon, lat) for lon, lat in ring])
        f["_key"], f["_rings"] = key, rings
    feats = [f for f in ne if "_key" in f]

    for tol, min_area in [(0.12, 0.05), (0.18, 0.08), (0.25, 0.12), (0.35, 0.2)]:
        paths, bboxes = build(feats, tol, min_area)
        svg = render(paths, bboxes, game)
        size = len(svg.encode("utf-8"))
        print(f"tolleranza {tol}: {size/1024:.0f} KB")
        if size <= 480 * 1024:
            break
    open(OUT_PATH, "w", encoding="utf-8").write(svg)
    missing = sorted(set(game) - set(k for k in paths if k != "other"))
    print("paesi senza sagoma:", missing)
    print("territori assegnati al sovrano:", sorted(a for a, k in assignment.items()
          if k not in ("other",) and a not in [game[k]["names"]["en"] for k in game] and k in game)[:80])
    print("terre non selezionabili:", sorted(a for a, k in assignment.items() if k == "other"))
    print("viewBox: 0 0", int(WIDTH), HEIGHT)

def render(paths, bboxes, game):
    MARKER_MAX = 9.0  # paesi con ingombro < 9 unità (~0,9% della larghezza) ricevono un marcatore
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {int(WIDTH)} {HEIGHT}" id="worldmap">',
           "<!-- Confini: Natural Earth 1:50m admin-0 (pubblico dominio), proiezione Robinson. -->"]
    # contorno del mondo (oceano) e reticolato, solo decorativi
    edge = [proj(-180, la) for la in range(int(LAT_MIN), int(LAT_MAX) + 1)]
    edge += [proj(180, la) for la in range(int(LAT_MAX), int(LAT_MIN) - 1, -1)]
    out.append('<path id="sphere" class="sphere" pointer-events="none" d="M' + "L".join(f"{x:.1f} {y:.1f}" for x, y in edge) + 'Z"/>')
    grat = []
    for lo in range(-150, 181, 30):
        grat.append("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in (proj(lo, la) for la in range(-60, 85, 4))))
    for la in range(-60, 85, 30):
        grat.append("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in (proj(lo, la) for lo in range(-180, 181, 6))))
    out.append('<path id="graticule" class="graticule" pointer-events="none" fill="none" d="' + "".join(grat) + '"/>')
    out.append('<g id="land-other">')
    if "other" in paths:
        out.append(f'<path class="land" fill-rule="evenodd" d="{paths["other"]}"/>')
    out.append("</g>")
    out.append('<g id="countries">')
    for iso in sorted(k for k in paths if k != "other"):
        out.append(f'<path class="country" fill-rule="evenodd" data-iso="{iso}" data-cont="{game[iso]["continent"]}" d="{paths[iso]}"/>')
    out.append("</g>")
    out.append('<g id="markers">')
    for iso in sorted(k for k in paths if k != "other"):
        x0, y0, x1, y1, rings = bboxes[iso]
        # ingombro della parte principale (anello più grande), non dell'intero arcipelago
        big = max(rings, key=ring_area)
        bx = [x for x, _ in big]; by = [y for _, y in big]
        w, h = max(bx) - min(bx), max(by) - min(by)
        # marcatore solo se il paese resta intoccabile anche allo zoom massimo (~8 px per unità):
        # dimensione media sotto 4,5 unità (paesi minuscoli o molto sottili come il Gambia)
        if math.sqrt(max(w, 0.01) * max(h, 0.01)) < 4.5 or min(w, h) < 3.0:
            cx, cy = (min(bx) + max(bx)) / 2, (min(by) + max(by)) / 2
            out.append(f'<circle class="marker" data-iso="{iso}" data-cont="{game[iso]["continent"]}" cx="{cx:.1f}" cy="{cy:.1f}" r="4"/>')
    out.append("</g>")
    # riquadri dei continenti (lon/lat) per le scelte rapide, nascosti
    REGIONS = {"EU": (-25, 45, 34, 71.5), "AF": (-26, 60, -36, 38), "AS": (25, 150, -11, 56),
               "NA": (-170, -52, 5, 75), "SA": (-92, -30, -57, 14), "OC": (110, 180, -48, 20)}
    out.insert(-0, "")
    out.append('<g id="regions" display="none">')
    for code, (lo1, lo2, la1, la2) in REGIONS.items():
        pts = [proj(lo, la) for lo in (lo1, (lo1 + lo2) / 2, lo2) for la in (la1, (la1 + la2) / 2, la2)]
        xs = [x for x, _ in pts]; ys = [y for _, y in pts]
        out.append(f'<rect data-region="{code}" x="{min(xs):.1f}" y="{min(ys):.1f}" width="{max(xs)-min(xs):.1f}" height="{max(ys)-min(ys):.1f}"/>')
    out.append("</g>")
    out.append("</svg>")
    return "\n".join(out) + "\n"

if __name__ == "__main__":
    main()
