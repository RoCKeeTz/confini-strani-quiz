"""Crea uno zip di anteprima apribile con doppio clic (file://), senza toccare la produzione.

Uso: python -I tools/build_preview.py <cartella_progetto> <zip_di_uscita> [AAAA-MM-GG]

- Copia i file del sito in una cartella temporanea.
- Anticipa tutte le serie in modo che la serie #1 cada nella data indicata (default: oggi a Roma).
- Inserisce i dati (JSON e mappa) in anteprima-dati.js, così il browser non deve caricarli da file.
- Il progetto originale e la sua launchDate restano invariati.
"""
import datetime as dt
import json
import os
import shutil
import sys
import tempfile
from zoneinfo import ZoneInfo

FILES = ["index.html", "app.js", "config.js", "styles.css"]
DIRS = ["assets", "data", "i18n"]

README = """{name} - anteprima

Come aprirla: estrai lo zip e fai doppio clic su index.html (Chrome, Edge, Firefox o Safari).
Non serve internet né installare nulla.

Solo in questa anteprima la serie #1 è del {start} invece che del {launch},
così si può giocare subito. I progressi restano salvati nel browser.
"""


def main():
    src, out_zip = sys.argv[1], sys.argv[2]
    start = dt.date.fromisoformat(sys.argv[3]) if len(sys.argv) > 3 else dt.datetime.now(ZoneInfo("Europe/Rome")).date()
    tmp = tempfile.mkdtemp()
    dst = os.path.join(tmp, "anteprima")
    os.makedirs(dst)
    for f in FILES:
        shutil.copy2(os.path.join(src, f), dst)
    for d in DIRS:
        shutil.copytree(os.path.join(src, d), os.path.join(dst, d))

    days_path = os.path.join(dst, "data", "days.json")
    days = json.load(open(days_path, encoding="utf-8"))
    launch = dt.date.fromisoformat(days[0]["date"])
    shift = launch - start
    for day in days:
        day["date"] = (dt.date.fromisoformat(day["date"]) - shift).isoformat()
    json.dump(days, open(days_path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    cfg_path = os.path.join(dst, "config.js")
    cfg = open(cfg_path, encoding="utf-8").read()
    old = f'launchDate: "{launch.isoformat()}"'
    if old not in cfg:
        sys.exit(f"launchDate in config.js non coincide con la prima serie ({launch})")
    cfg = cfg.replace(old, f'launchDate: "{start.isoformat()}"')
    open(cfg_path, "w", encoding="utf-8").write(cfg)
    name = cfg.split('GAME_NAME: "', 1)[1].split('"', 1)[0]

    inline = {}
    for d in DIRS:
        for f in sorted(os.listdir(os.path.join(dst, d))):
            if f.endswith((".json", ".svg")):
                inline[f"{d}/{f}"] = open(os.path.join(dst, d, f), encoding="utf-8").read()
    js = (
        "/* Solo anteprima: permette di aprire index.html con doppio clic, senza server. */\n"
        "(function () {\n  var F = " + json.dumps(inline, ensure_ascii=False) + ";\n"
        "  var orig = window.fetch;\n"
        "  window.fetch = function (u, o) {\n"
        "    var k = String(u).replace(/^\\.?\\//, '').split('?')[0];\n"
        "    if (Object.prototype.hasOwnProperty.call(F, k)) {\n"
        "      var type = k.slice(-4) === '.svg' ? 'image/svg+xml' : 'application/json';\n"
        "      return Promise.resolve(new Response(F[k], { status: 200, headers: { 'Content-Type': type } }));\n"
        "    }\n"
        "    return orig ? orig.apply(this, arguments) : Promise.reject(new Error('fetch non disponibile'));\n"
        "  };\n})();\n"
    )
    open(os.path.join(dst, "anteprima-dati.js"), "w", encoding="utf-8").write(js)

    idx_path = os.path.join(dst, "index.html")
    idx = open(idx_path, encoding="utf-8").read()
    tag = '<script src="config.js"></script>'
    if tag not in idx:
        sys.exit("index.html: tag di config.js non trovato")
    idx = idx.replace(tag, tag + '\n  <script src="anteprima-dati.js"></script>', 1)
    open(idx_path, "w", encoding="utf-8").write(idx)

    fmt = lambda d: d.strftime("%d/%m/%Y")
    open(os.path.join(dst, "LEGGIMI.txt"), "w", encoding="utf-8").write(
        README.format(name=name, start=fmt(start), launch=fmt(launch)))

    base = out_zip[:-4] if out_zip.lower().endswith(".zip") else out_zip
    shutil.make_archive(base, "zip", tmp, "anteprima")
    shutil.rmtree(tmp)
    print(f"{base}.zip · serie #1 = {start} · {len(days)} serie fino al {days[-1]['date']}")


if __name__ == "__main__":
    main()
