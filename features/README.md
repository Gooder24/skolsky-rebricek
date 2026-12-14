# Funkcie

Čo žiak robí a čo vidí. `features/run.sh` spustí všetky kontroly (CI aj pred pushom).

1. **Rebríček:** na https://dvoriste.xyz/typegg vidí overených hráčov školy s najlepším a priemerným CPM
   (WPM × 5), presnosťou, počtom pretekov a pp; prepína Tento týždeň / Posledných 30 dní / Celkovo, filtruje triedu
   a mení zoradenie. Kontrola: `test/flow.test.ts` („the board counts the period and filters the class“).
2. **Prihlásenie len školským účtom:** cudzí tenant, iná appka, starý alebo podvrhnutý token neprejde.
   Kontrola: `test/auth.test.ts`.
3. **Overenie prezývky:** po zadaní prezývky dostane kód OATA-XXXX; kým ho nemá na profile TypeGG (Display name alebo
   Keyboard), overenie neprejde; potom je v rebríčku. Cudziu overenú prezývku si nevezme. Kontrola: `test/flow.test.ts`.
4. **Záloha cez EduPage:** bez Microsoftu zvolí „Overiť cez EduPage“, dostane kód, dá ho na profil TypeGG a pošle ho
   správou na EduPage Karolovi Ľuptákovi; stránka ukáže, že správa prišla, a po Overiť je v rebríčku a prihlásený.
   Bez správy alebo bez kódu na profile neprejde, kód k Microsoft overeniu sa správou nepriradí, cudzí token
   neprejde. Kto správu poslať nemôže (EduPage nepustí k človeku z inej triedy), povie kód Karolovi inak a ten ho uzná
   cez `admin.ts potvrd`. Keď sa neskôr prihlási školským Microsoft účtom a prezývku overí kódom znova, prevedie sa
   na jeho Microsoft účet aj s pretekmi; prezývku overenú iným Microsoft účtom si nikto nevezme. Kontroly: `test/flow.test.ts` („the EduPage way…“, „a code reported for a Microsoft-signed
   name…“, „a code the owner confirms by hand…“, „a name proven by EduPage moves…“),
   `test/watch.test.ts` (ktoré správy sa počítajú).
5. **Odpojenie:** prezývka zmizne z rebríčka aj s pretekmi. Kontrola: `test/flow.test.ts`.
6. **Verejná stránka žije:** `features/run.sh --live` skontroluje, že https://dvoriste.xyz/typegg/ odpovedá 200.
