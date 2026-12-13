# Osobní AI asistenti · technický plán

## Základ a hranice

Súkromný Safari pilot ukladá údaje lokálne; nevie dať externému asistentovi autorizovaný prístup. Je to oddelené od hosteného Supabase TEST. Kontrola 13. 12. 2026: hostený TEST mal na `public.tasks` zapnuté RLS a pre `authenticated` SELECT, nie INSERT/UPDATE. Overenie živej verzie a zapisovacej brány A/B ostáva samostatným krokom. Existujúci `created_by_user_id` je údaj o vzniku úlohy, nie všeobecný dôkaz vlastníctva. Členstvo, tímová rola ani vytvorenie starej úlohy podľa importu sa nesmú automaticky zmeniť na povolenie pre AI.

## Rozhranie a autorizácia

- Rozhranie `/api/v1` je nezávislé od výrobcu. SSR/backend je dôveryhodným vstupom; MCP a prípadný OpenAPI adaptér sú tenké obálky tých istých príkazov. ChatGPT a Dot sú prví kandidáti; schopnosti konkrétneho klienta a režimu vrátane hlasu/connectorov overíme pred ich sľúbením. Copilot a Claude nemajú samostatný databázový model.
- Prihlásenie používateľa rozhoduje podľa overeného Supabase Auth UUID. Prvý účet sa pripojí až po overení a výslovnom súhlase; e-mail je kontaktný údaj, nie pravidlo v RLS. Každý používateľ pripojí svojho asistenta sám. Pre účely autorizácie sú Dot a ChatGPT dve samostatné pripojenia. Používateľ môže udeliť všetky štyri povolenia len pre vlastný priestor a vlastné dáta. Žiadny automatický tímový prístup.
- OAuth 2.1, authorization code + PKCE, presné presmerovanie, discovery, krátke access tokeny viazané na publikum zdroja, rotácia refresh tokenov. Aktívny grant overovať serverovo pri každom vykonaní príkazu aj opakovaní; odvolanie odstaví aj už vydaný access token a plánované reporty. Token MCP nikdy neposúvať ako univerzálny token downstream. Výber medzi brokerom a Supabase OAuth serverom závisí od podpory klientov a ochrany Data API.
- Štyri oddelené scopes: `tasks:read` (vyhľadávanie, filtre, kalendár, backlog, súhrn v aplikácii), `tasks:write` (vytvoriť, editovať, meniť termíny, stav, kategórie a bloky; vrátiť presun), `tasks:delete` (archivovať, prípadne obnoviť), `reports:export` (vytvoriť/sťahovať export; vyžaduje aj oprávnenie na zdrojové čítanie). Žiadne fyzické mazanie v prvej verzii. Pri hromadnej alebo deštruktívnej zmene server vytvorí krátko platný náhľad viazaný na používateľa, grant a verzie položiek; až explicitné potvrdenie ho vykoná. Tokeny, heslá, service-role ani PostgreSQL admin kľúč sa nedávajú AI.
- Asistentský token nesmie vedieť obísť pravidlá cez priamy Data API/GraphQL. Overiť oddelenie OAuth klienta od bežných first-party relácií. V DB použiť vyhradenú serverovú rolu bez `BYPASSRLS` a priameho širokého prístupu, alebo úzke SQL príkazy viazané na overenú identitu. Server drží len potrebné poverenia. Nové pravidlá musia na každom čítaní a mutácii spojiť overený grant, workspace, členstvo a výslovné stabilné vlastníctvo. Blok dedí vlastníka úlohy. Zdieľané a jednoznačne nepriradené historické údaje predvolene zamietnuť. Katalógové zobrazenia/exporty uplatnia rovnaké hranice.
- Nastavenia **AI asistenti**: Pripojiť, zobraziť a zmeniť rozsah, posledná aktivita, Odpojiť. Odpojenie iného účtu alebo nastavenie jeho grantu musí skončiť bez efektu.

## Príkazy a história

| Oblasť | Kontrakt |
| --- | --- |
| Úlohy a kalendár | GET zoznam s obdobím, filtrami a cursorom; POST úloha, PATCH s očakávanou verziou, POST archivácia. Samostatné príkazy pre časové bloky; fixné bloky sa nepresúvajú. |
| Hromadné akcie | Náhľad → potvrdenie → výsledok; presne určené ID/verzie, stabilné poradie zámkov, limit a jedna transakcia. Bez čiastočných zmien pri konflikte alebo nedostatočnom scope. |
| Opakovanie požiadavky | Jedinečný kľúč v rámci pripojenia, uložený odtlačok normalizovaného príkazu a výsledok. Rovnaký vstup vráti výsledok. Iný vstup pod rovnakým kľúčom je konflikt. Rezervácia kľúča, zápis a audit v jednej transakcii. |
| Späť | Kompenzačná udalosť, nie prepis histórie. Ak medzitým niekto zmenil čo i len jeden dotknutý blok, nič sa nepohne, kým používateľ nepotvrdí nový postup. |
| Audit | Append-only udalosti pre aplikáciu aj AI; vznik, úprava, presun, dokončenie, zrušenie, undo. Stabilné ID udalosti, čas UTC, používateľ, typ aktéra a klient/pripojenie, identifikátor operácie, pred/po iba pre zmenené polia. Auditu neukladať tokeny. AI nemá UPDATE/DELETE auditných riadkov. Oprávnenia, retencia a prípadná redakcia oddelené. |
| Reporting | Obdobia v používateľovej zóne, hranica od vrátane/do bez konca; nová/dokončená/presunutá úloha podľa dátumu udalosti, oddeliť počet udalostí od počtu unikátnych úloh; plánované minúty z blokov, skutočné z evidencie času, chýbajúci skutočný čas nie je nula. Pred nasadením nového auditu nepredstierať úplnú históriu; staré podklady označiť ako neúplné. |
| Export | XLSX, CSV, PDF po filtrovaní a kontrole scope; súkromné krátko platné odkazy, ochrana proti vykonaniu vzorca z textu v CSV/XLSX. Pravidelné reporty až po nastavení kadencie, príjemcu a autorizácie, odvolanie ihneď preruší nové výstupy. |

## Dodávky a kritériá

1. **A0, v tomto pracovnom kroku:** zmapovať hostený stav bez zápisu, vytvoriť plán a jadro príkazov hromadného presunu/undo s oddeleným kontraktom nad transakčným úložiskom. Lokálny harness testuje účty A/B, odvolanie, konflikty/retry a audit. Zatiaľ nejde o verejné API, živý OAuth ani databázové testy zápisu.
2. **A1, iba ai-planner-test:** prideliť dve syntetické izolované identity/priestory bez existujúcich dát; otestovať ich živé prihlasovanie, read-only snapshot, vratnú schémovú zmenu a počty. Oddeliť granty, vlastníctvo, transakčný príkaz a append-only audit. Overiť zamietnutie pri priamom Data API aj cez API/MCP, aj pre dva účty v rovnakom workspace. Overiť opakovanie, súbežné odvolanie, rollback, undo a zachovanie pôvodných riadkov.
3. **A2, iba TEST:** REST/OpenAPI, potom MCP, nastavenia pripojenia/odvolania a testované krátke tokeny. Začať čítaním, potom povoliť vytváranie a presun v syntetických priestoroch. Dopĺňať CRUD, katalóg, testy obnovy a potvrdenia náhľadu. Overiť zvlášť, ktoré funkcie sú dostupné z ChatGPT/Dot hlasom v reálnom účte.
4. **A3, iba TEST:** reporty/exporty, skutočný čas, audit zmien aj z webovej aplikácie, plánované doručovanie. Výpočty otestovať na časových pásmach a prechode na letný čas, opakovaných presunoch, chýbajúcom skutočnom čase a odvolaní medzi vytvorením a stiahnutím.
5. **Produkcia až po samostatnom schválení:** žiadny automatický prechod, import existujúcich úloh, granty či zmena nastavení. Najprv obnoviteľná záloha, overené mapovanie, migračný plán a rollback.

Oficiálne podklady: [MCP Authorization](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization), [Supabase OAuth 2.1 server](https://supabase.com/docs/guides/auth/oauth-server), [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Záznam overenia · 13. 12. 2026

- `node --test tests/assistant-policy.test.mjs`: 8/8. Kompletná lokálna sada: 130 úspešných, 34 preskočených, 0 neúspešných.
- `docs/sql/ai-assistant-isolation.probe.sql` prešiel na **hostenom ai-planner-test** v jednej transakcii. Dve syntetické identity so simulovanými JWT claims: izolácia A/B, presun a vrátenie dvoch blokov, odoprenie čítania aj zápisu po odvolaní. Výsledok `test_objects_rolled_back = true`. Žiadne pretrvávajúce objekty, zmeny schémy, účtov ani dáta v existujúcich tabuľkách.
- SQL je dôkaz izolácie na skúšobných tabuľkách, nie migrácia či test cez skutočný OAuth. Lokálny modul čaká na produkčne použiteľný transakčný adaptér a API endpoint. Neexistuje odkaz, na ktorom by používateľ už mohol autorizovať asistenta.

## A1a · transakčný adaptér a testovací HTTP kontrakt

- `app/assistant-postgres.mjs`: používa testovaciu DB rolu bez prihlásenia a bez obídenia RLS; príkazy viaže na identitu pripravenú serverom. Zámok pripojenia serializuje odvolanie a presun. Zápis, rezervácia kľúča a audit sa potvrdia naraz alebo sa celé vrátia. Aplikačná rola nemôže audit čítať, meniť ani zmazať. Prvý serverový adaptér nesmie na túto rolu prepínať cez všeobecné administrátorské pripojenie.
- `app/assistant-test-http.mjs`: dva testovacie príkazy presunu/undo s povinným bearer overovačom, kľúčom opakovania, limitom tela a súkromnou odpoveďou. Testovací handler nie je registrovaný ako verejná cesta. Jeho overovač zatiaľ používa syntetické identity v testoch, nie OAuth. Pred zapnutím treba pridať skutočné overenie issuera, publika, expirácie a klienta, jednorazový potvrdený náhľad pre hromadnú akciu a overiť štart procesu iba v TEST konfigurácii.
- Lokálny Postgres (PGlite) overil HTTP → politika → SQL/RLS na dvoch účtoch v rovnakom priestore: izoláciu, vrátenie neúplnej transakcie, opakovanie, históriu, odvolanie aj zamietnutie priameho prístupu bežným API účtom. Kompletná sada 131 PASS, 34 SKIP, 0 FAIL. PostgreSQL súbežné odvolanie s dvomi skutočnými pripojeniami ostáva povinné pred nasadením.
- Nový hostený transakčný test: konektor odmietol testovací skript s `INVALID_ARGUMENT`. Následná čítacia kontrola potvrdila, že schéma ani rola nevznikli a `public.tasks` ostala bez zapisovacieho oprávnenia. Prešlý menší hostený test A0 ostáva v platnosti; nie je to dôkaz nasadenia adaptéra A1a.

## A1b · oddeliť prihlásenie do aplikácie od prístupu asistenta

- Čítacia kontrola hosteného TEST-u našla 3 politiky pre `tasks`, `profiles` a `workspace_members`, žiadna explicitne neodlišuje `client_id`. Dva overené pomocné predikáty `can_read_task` a `is_workspace_member` takú kontrolu takisto neobsahujú. Toto nie je kompletný audit ani dôkaz zneužiteľnosti, ale nepoužívame túto cestu na delegovaný prístup.
- Existujúca relácia Supabase je na prihlásenie používateľa. Prístup asistenta je iný, krátkodobý, viazaný na Planner API, registrovaného klienta a jeden konkrétny odvolateľný grant. Do úložiska patrí iba odtlačok tokenu; token sa neposiela do Supabase Data API. API ešte vždy overuje aktuálny grant pred presunom. Viď [oddelenie OAuth klienta a používateľskej relácie v Supabase](https://supabase.com/docs/guides/auth/oauth-server/token-security).
- Lokálny prototyp vytvorí a overí skúšobné prihlasovacie povolenie; OAuth autorizácia a trvalé úložisko tokenov sa tým nezapínajú. HTTP → SQL test používa toto skúšobné povolenie. Samostatne overený nesprávny adresát, cudzí klient, expirácia, odvolanie a zamietnutie bežného Supabase JWT. Sada: 133 PASS, 34 SKIP, 0 FAIL. Hostené rozhranie a živé prihlásenie zostávajú otvorené.


## A1c · uloženie kódu a izolovaný hostený základ

- Kód a plán sú v testovacej vetve `dot/ai-assistants-test`; cesta aplikácie nie je aktivovaná a schéma nevstupuje do automatického produkčného deployu.
- Migrácia `planner_ai_assistant_isolated_test_foundation` je aplikovaná **len** v `ai-planner-test`. Zodpovedá `docs/sql/ai-assistant-tx-test.sql` s vytvorením testovacej roly NOLOGIN/NOBYPASSRLS pred schémou. Existujúce tabuľky a účty nie sú súčasťou migrácie. Overené: 4 tabuľky s RLS, prázdna schéma, bežní ani anonymní používatelia k nej nemajú prístup, pôvodné úlohy nedostali právo UPDATE. Aplikačný server zatiaľ nemá testovacie pripojenie.
- Hostený test na syntetických údajoch prešiel: izolácia A/B, transakčný rollback, hromadný presun a vrátenie, ochrana výsledku opakovania, append-only audit aj odvolanie. Testovací operátor dočasne použil vyhradenú rolu v rámci jednej transakcie; rollback overene odstránil oprávnenie aj všetky skúšobné riadky. Aplikačné prihlásenie a reálne serverové pripojenie zatiaľ overené nie sú.
- Súkromný používateľský web je samostatný pilot bez pripojenia k novému zápisu. Živé nasadenie ani Vercel sa týmto committom nemenia.
