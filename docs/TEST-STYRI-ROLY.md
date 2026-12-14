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
