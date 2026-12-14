# Prehliadačové testy cloudového Plannera (lokálne)

Testujú `/planner/` proti podvrhnutému API (`mock.js`), ktoré napodobňuje RLS štyroch rolí,
vypršanie JWT, zlyhanú obnovu, výpadok siete po uložení, zlyhaný blok a súbežnú zmenu kolegu.
Nepoužívajú žiadne skutočné prihlasovacie údaje ani databázu.

Spustenie (potrebuje esbuild, react, react-dom, puppeteer a Chrome):

    node build.mjs                       # zostaví out/entry.js a out/entry.css
    python3 -m http.server 8765 --bind 127.0.0.1 &
    node interact.mjs                    # 22 interakcií (presun myšou aj dotykom, Späť, formuláre, roly)
    node robust.mjs                      # 14 kontrol spoľahlivosti (relácia, duplicity, konflikty, časové pásmo)

Cesty v `build.mjs` a `entry.tsx` predpokladajú pracovné prostredie, kde vznikli; pri inom umiestnení ich uprav.
