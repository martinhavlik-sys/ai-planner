# Test štyroch rolí · ai-planner-test · 2026-12-14

**TEST URL:** https://ai-planner-cloudflare-test.martin-havlik.workers.dev
**Nasadená aplikácia:** commit `702115f` (vetva `codex/pilot-supabase-auth-cloud-crud`, Cloudflare verzia `c468ca36`), TEST režim iba na čítanie v UI.
**Databáza:** Supabase `ai-planner-test` (`yqleboakzkowfxsmynfy`). Ostrý projekt, `main` ani produkcia neboli menené.
**Zmeny DB:** `docs/sql/20261214_test_styri_roly.sql` (návrat: `…_rollback.sql`, overený v transakcii), syntetické údaje `…_seed.sql`.

## Účty (syntetické, bez pozvánok; heslá zadal majiteľ priamo do Supabase)

| Účet | E-mail | Rola v DB |
| --- | --- | --- |
| A · vlastník | planner-a-vlastnik@example.invalid | owner |
| B · samostatný tvorca | planner-b-tvorca@example.invalid | user |
| C · tímový prehľad | planner-c-tim@example.invalid | member |
| D · analytik | planner-d-analytik@example.invalid | analyst |

Samostatný priestor „TEST · štyri roly (syntetické)“; oddelenia HR (žltá), Broker (zelená), Produkt (modrá), Sportclinic (tyrkysová); entity Alfa a Beta.

## Výsledky

1. **SQL matica** (`…_matica.sql`, simulácia JWT pod rolou `authenticated`/`anon`, ROLLBACK): **42/42**.
2. **Skutočné HTTP API** (PostgREST, prihlásená relácia z TEST URL, token sa nevypisoval):
   - bez prihlásenia: úlohy, bloky, členstvá, report aj zápis → `401 permission denied` (5/5)
   - **A** 6/6 + perzistencia: nová úloha s blokom 16:00/30 min, presun bloku na iný deň/čas bez zmeny trvania, **po obnovení stránky zmena zostala**, zastaraná verzia neprepíše novšiu, trvalé zmazanie zablokované, súhrnný report; presun potom vrátený.
   - **B** 13/13: vidí iba svoje 2 úlohy (2 entity), úlohy A nenájde ani filtrom, hádanie ID pri úprave/presune cudzích úloh zablokované, podvrh autora, zmena roly a tímový report zablokované; vlastná úloha, blok a presun povolené.
   - **C** 9/9: vidí vlastnú + 1 zdieľanú; nezdieľané cudzie nevidí; cudziu zdieľanú nemôže upraviť, odzdieľať, presunúť ani zmazať; report zablokovaný; vlastnú upraví.
   - **D** 14/14: 0 riadkov úloh, blokov, väzieb, pridelení, klientov, pohľadu `reporting_tasks`; vyhľadanie poznámky 0; `report_summary` vracia iba oddelenie, farbu, počet úloh, plánované hodiny a počet dokončených; zápis, presun, zmena/pridelenie roly a report cudzieho priestoru zablokované.
3. **Kontrola integrity po teste:** 0 zakázaných zápisov v DB, zdieľanie A nezmenené, 1 owner, D stále analyst, ostatné priestory bez zmeny.

## Limity a otvorené body

- **UI je stále iba na čítanie.** Zápis a presun boli overené cez API v prihlásenej relácii, nie klikaním v aplikácii. Kalendár, drag & drop, formuláre, report a Liquid Glass vzhľad podľa `docs/CLAUDE-HANDOFF.md` treba ešte postaviť a nasadiť ako nový TEST build.
- Owner/admin čítajú a smú upravovať všetky úlohy priestoru (správanie zachované z baseline). Ak má mať A prístup k cudzím úlohám iba cez súhrn, je to samostatné rozhodnutie.
- Analytik naďalej vidí číselníky priestoru (názvy oddelení, entít, projektov) a profily členov vrátane e-mailov; nevidí nič z obsahu úloh.
- Pilotný zápisový kód (`app/cloud-task-write.ts`) počíta s nepoužitou „Z1 bránou“ (`create_request_id`); s touto migráciou nie je kompatibilný a v novom builde ho treba nahradiť.
- Neoverené: expirácia relácie, časové zóny, hromadný presun + undo, Google kalendár, iPhone Safari (spodná lišta, dlhé podržanie, tmavá téma).
- Plánované hodiny = súčet blokov kalendára; skutočne odpracovaný čas sa neeviduje.

## Cloudový Planner v UI (2026-12-14, popoludnie)

**TEST URL:** https://ai-planner-claude-test.martin-havlik.workers.dev/planner/
Samostatný Cloudflare worker `ai-planner-claude-test`, produkčná vetva `claude/test-styri-roly`; build príkaz povoľuje iba túto vetvu,
deploy ide výslovne `--name ai-planner-claude-test`. Pôvodný worker `ai-planner-cloudflare-test` a pilotná vetva nezmenené.
Kontroly: GitHub Actions `Claude branch checks` (testy, typecheck, build) + Workers Builds.

Klikací test v živej aplikácii nad `ai-planner-test`:
- **A**: presun bloku myšou (iný deň/čas, trvanie bez zmeny, toast so Späť), po obnovení stránky zmena zostala; klik do voľného slotu
  predvyplnil dátum/čas/30 min a uložil úlohu; „Späť bez uloženia“ ponúkol Pokračovať v úprave / Zahodiť zmeny a nič nezapísal; Report 8 h / 8 úloh s agendou a grafom.
- **B**: iba vlastné 3 úlohy, 2 entity; vlastný predvolený pohľad (Tabuľka) po obnovení; presun vlastného bloku a Späť; report iba vlastný rozsah (3 h).
- **C**: vlastná + zdieľaná úloha (označená iba na čítanie); zdieľaný blok sa nedá potiahnuť (žiadna požiadavka); detail bez Upraviť.
- **D**: iba Report so súhrnmi po oddeleniach (8 h), žiadna Plocha, +, bloky ani názvy úloh.
- Odhlásenie vráti prihlasovací formulár.

Lokálne (headless Chrome, podvrhnuté API): 22/22 interakcií vrátane dotyku (dlhé podržanie + ťahanie presunie, obyčajný swipe nie).
Oprava po teste: ťahanie myšou začne až po pohybe > 8 px a podržaní > 150 ms (náhodný pohyb pri kliknutí blok neposunie).

Zatiaľ neoverené: iPhone Safari na skutočnom zariadení, expirácia relácie po hodine, hromadný presun, fixné stretnutia (v DB nie je príznak),
odkazy na e-mail/Basecamp v úlohe (v DB nie je stĺpec), správa členov a rolí v UI.

## Bod 1 · spoľahlivosť (2026-12-14, commit 30c24e5)

Lokálne (podvrhnuté API, `tests/browser/robust.mjs`): 14/14; pôvodné interakcie 22/22; logika 10/10 v pásmach UTC−11 až UTC+14.

| Oblasť | Správanie | Overené naživo |
| --- | --- | --- |
| Relácia | obnova tokenu priebežne, po návrate do karty a po 401 (jeden bezpečný opakovaný pokus); výpadok siete reláciu neruší; zamietnutá obnova odhlási so správou | áno – stránka s vypršaným tokenom sa obnovila (platnosť 60 min) a načítala údaje |
| Duplicity | jedno uloženie naraz; po výpadku siete overí, či úloha už vznikla; úloha bez bloku sa nevytvorí druhýkrát, ďalšie uloženie doplní blok | lokálne |
| Súbežná úprava | konflikt namiesto prepísania; formulár ukáže, čo zmenil kolega, a doplní iba moje zmenené polia; voľba „Zahodiť moje a načítať aktuálnu“ | áno – kolega zmenil stav, A poznámku; v DB oboje, verzia 3 |
| Časové pásmo | dnešok, čiara aktuálneho času a + podľa Europe/Bratislava; prechody na letný/zimný čas | lokálne (zariadenie v UTC+14) |

Opravené chyby nájdené testami: odhlásenie pri výpadku siete počas obnovy; „Uložiť moje zmeny“ vracalo zmeny kolegu; po výpadku siete sa stratil čas bloku vo formulári.
Bez zmeny DB. Trvalá ochrana proti duplicitám na úrovni databázy (unikátny kľúč požiadavky) príde s bodom 2.
