# AI Planner: odovzdanie dizajnu a vývoja

## Rozdelenie práce

Claude spravuje dizajn, implementáciu, QA a technické nasadenia. Dot pomáha používateľovi s organizáciou práce a neskôr so správou jeho úloh cez schválené API. Dot nemá preberať technické zmeny ani produkčné nasadenie. Toto je referenčný dokument, nie príkaz prepísať aktuálne rozpracovanú vetvu. Porovnaj ho s aktuálnym kódom a tieto požiadavky zapracuj do svojej vývojovej vetvy.

## Čo už bolo odsúhlasené a čo sa môže meniť

Majiteľovi sa páči smer reportu zo súkromného dizajnového prototypu. Nasledujúce pravidlá zachovávajú rozloženie a správanie, ktoré sme spolu prešli. Liquid Glass, farby, písmo, typ kariet, rohy, tieňovanie a vizuálny štýl sú v kompetencii Clauda. Nech sklo neuberá čitateľnosť; údaje a formuláre majú mať dostatočný kontrast. [Referenčný klikateľný prototyp](reference/planner-ux-preview.html) v tejto vetve je samostatný HTML súbor s vymyslenými dátami. Otvor ho lokálne v prehliadači; netreba inštaláciu ani klonovať konfiguráciu hostingu. Plocha, Report, svetlý/tmavý režim a formulár slúžia na vizuálne porovnanie; nie sú to produkčné komponenty ani overenie zápisu.

### Plocha a kalendár

- Pracovná plocha pri otvorení zobrazí používateľom predvolený Kalendár, Tabuľku alebo Kanban. Kalendár je prvá voliteľná možnosť, nie vynútený pohľad.
- Hore názov pracovnej plochy a vpravo menu pre správu vlastníka, export, prenos, import a testovacie nástroje. Lokálne/testovacie počítadlá nie sú trvalou súčasťou plochy. Testovacie funkcie nezobrazovať v produkcii.
- Nechať viditeľné vyhľadávanie úlohy, oddelenia alebo osoby; filtre oddelenia, entity a ďalšie zložitejšie filtre skryť po otvorenie tlačidla Filtre. Hlavná plocha patrí veľkému kalendáru; malý mesačný navigátor je voliteľný a vysunie sa len po kliknutí.
- Zachovať existujúce rozsahy (deň, 3 dni, 5 dní a ďalšie podporované pohľady). Mobil predvolene ukazuje jeden deň a jednoduchý výber susedného dňa; široký displej umožní pracovný týždeň. Nezrušiť rýchly návrat na dnešok.
- Klik/ťuk na voľný slot otvorí úlohu s dátumom a časom slotu. Tlačidlo + predvyplní najbližší nasledujúci polhodinový čas a predvolené 30-minútové trvanie. Čas zobrazovať plne, napr. 16:00 a 16:30.
- Myšou posúvať blok na iný čas alebo deň s vizuálnym cieľom, bez zmeny trvania; na dotyk podržať, bez zdvihnutia potiahnuť a pustiť. Vizuálny signál má fungovať vždy, haptika len tam, kde ju zariadenie podporuje. Krátke ťuknutie otvorí detail, obyčajný swipe má naďalej posúvať stránku. Fixné stretnutia neposúvať. Ponechať Späť po presune a presun cez detail ako alternatívu.
- Mobilná spodná lišta: **Plocha · Report · +**. Plocha otvorí zvolený predvolený pohľad. Nerobiť druhé tlačidlo Kalendár s tou istou funkciou. V detaile úlohy má byť akcia **Zobraziť v kalendári**, ktorá skočí na konkrétny blok. Použiť safe-area na iPhone.

### Nová úloha, detail a úprava

- Rýchly mobilný formulár: predmet, dátum, čas, trvanie, oddelenie. Názvy ako obyčajný text bez povinného hashtagu. Hashtagy z Google Kalendára sú podkladom pre externú filtráciu, nie vstupnou požiadavkou Plannera.
- V rozšírenom formulári: názov → odkazy na e-mail/Basecamp → oddelenie, entita, projekt → stav, priorita, prvý blok (začiatok/trvanie), ďalšie bloky → nepovinný termín dokončenia → poznámka. Pole osoba/zadávateľ v súčasnom formulári nezobrazovať; existujúce údaje ani koncepciu viacerých entít/klientov kvôli tomu nemaž. Kontrolný zoznam nech je dostupný v detaile/pri úprave. Rutinný log aktivít nezobrazovať v detaile, ale zachovať strojový audit na pozadí.
- Samostatné „Odstrániť prvý blok“ nie je nutné; bez dátumu má byť možná neplánovaná úloha, staré fixné bloky chrániť. Nezamieňať termín dokončenia a dátum pracovného bloku.
- V detaile aj pri úprave musí byť **Späť bez uloženia**. Bez zmeny návrat hneď, pri rozpracovanej zmene ponúknuť **Pokračovať v úprave / Zahodiť zmeny**. Používateľ nikdy nemá musieť úlohu umelo zmeniť, aby sa dostal späť.

### Report a vzhľad

- Od–do, voliteľné filtre, prepínač Len dokončené. Najprv obdobie a celkové hodiny. Rozpis ako agenda: oddelenie (farebná značka), pod ním jednotlivé úlohy, predmet vľavo a hodiny vpravo. Detail až po kliknutí. Zobraziť súčet za oddelenie aj celkom; koláčový/prstencový graf pod rozpisom na mobile, vedľa neho môže byť na desktope. Priorita nie je povinná v zozname.
- Plánované hodiny neoznačovať ako odpracované. Ak sa čas eviduje, pridať skutočne odpracované zvlášť; chýbajúci skutočný čas nie je nula.
- Farby viazať na oddelenia/entity, nie na hashtag v predmete. HR žltá, Broker zelená, Produkt modrá, Sportclinic samostatná tyrkysová/modrá. Zachovať odlíšenie aj v tmavom režime. Témy Svetlá / Tmavá / Podľa systému naprieč stránkami.

## Akceptačné scenáre pre štyri testovacie účty

Ide o minimálnu testovaciu maticu, nie o povolenie rozšíriť existujúce role. Použi syntetické dáta a oddelené profily prehliadača. Každý účet over aj cez API/RLS, nie len skrytím tlačidla.

| Účet | Čo má vedieť | Čo musí zostať zakázané |
| --- | --- | --- |
| A · vlastník testovacieho priestoru | Vlastné úlohy, kalendár, nastavenia pracovného priestoru a členov, report podľa udeleného rozsahu. | Žiadny automatický prístup do iných priestorov. Dot/ChatGPT sa neprihlasujú ako vlastník priestoru a nededia tímové práva. |
| B · samostatný tvorca | Vytvárať, presúvať, upravovať vlastné úlohy a zvoliť rôznych zákazníkov/entity. Otestovať aspoň dve rôzne entity a odlišné nastavenie predvoleného pohľadu od A. | Nevidí súkromné úlohy A ani ďalších tvorcov; nemení tímové práva. |
| C · tímový prehľad | Čítať explicitne zdieľané tímové položky a spravovať svoje. Vlastné zadania môže mať rozlíšené podľa klienta/entity. | Nevidí nezdieľané položky; nemôže meniť cudzie zdieľané položky. |
| D · analytik | Vidí iba povolené súhrny počtov a hodín za obdobie/oddelenie. | Nemá prístup k názvom, poznámkam, odkazom, detailom ani surovým exportom úloh; nemá zapisovať, prideľovať či meniť roly. |

Minimálne QA: A uloží a presunie blok, obnoví stránku a vidí zmenu; B nevidí ani nezmení A cez UI alebo priamy dotaz. C vidí len povolený výber; D vidí len súhrn. Skontrolovať odhlásenie, expiráciu, odmietnutie zápisu, časové zóny, duplicitu a vrátenie hromadného presunu bez prepísania novších úprav. Na iPhone Safari overiť spodnú lištu, čas slotu, dlhé podržanie, návrat bez uloženia aj prepnutie tmavej témy.

## Kód, prostredia a nasadenie

- dot/ai-assistants-test: základ integračného plánu a prototyp bezpečných presunov, oddelené povolenia, audit a testy. Čítaj [AI-ASSISTANTS.md](AI-ASSISTANTS.md) a [ROADMAP.md](ROADMAP.md). Žiadny externý asistent ešte nie je autorizovaný. Žiadny service-role kľúč pre asistenta; samostatný odvolateľný grant iba na vlastné záznamy, export a zmazanie zvlášť. Na hromadné/deštruktívne zmeny náhľad a potvrdenie, atomický zápis a audit.
- ai-planner-test: existuje izolovaná prázdna schéma s RLS; syntetický SQL test izolácie, presunu, undo a odvolania prešiel a testovacie riadky boli vrátené späť. To nie je živý test prihlásenia/zápisu cez web a nerobí zo Safari náhľadu cloudový Planner. Aplikačnú konektivitu musí overiť Claude samostatne.
- Pre Google najprv samostatný AI Planner – TEST kalendár: vytvoriť blok, presunúť z Plannera do Google a z Google späť; párovať udalosti, chrániť pred duplikátmi a pri súbežnej úprave zobraziť konflikt, nie ticho prepísať záznam. Hlavný Google kalendár nepripájať pri prvom teste.
- Najprv samostatná, funkčná **TEST URL** s testovacou databázou a štyrmi účtami, nie verejná stránka so skutočnými úlohami. Poslať majiteľovi URL, presný commit, úlohy štyroch účtov, výsledky a limity. Produkčný deploy až po teste a podľa samostatného pokynu majiteľa; zachovať zálohu a návrat na poslednú dobrú verziu.
- GitHub je verejný: nedávať sem heslá, tokeny, osobné údaje členov, expirovateľné prístupy, reálne úlohy ani export. Prevádzkové tajomstvá zabezpečiť cez správcu prístupov testovacieho hostingu. Dot týmto handoffom nemení hlavný branch, existujúce databázové záznamy ani produkciu.
