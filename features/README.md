# Funkcie

Čo žiak robí a čo vidí. `features/run.sh` spustí všetky kontroly (CI aj pred pushom).

1. **Rebríček:** na https://dvoriste.xyz/typegg vidí overených hráčov školy s najlepším a priemerným CPM
   (WPM × 5), presnosťou, počtom pretekov a pp; prepína Tento týždeň / Posledných 30 dní / Celkovo, filtruje triedu
   a mení zoradenie. Kontrola: `test/flow.test.ts` („the board counts the period and filters the class“).
2. **Prihlásenie len školským účtom:** cudzí tenant, iná appka, starý alebo podvrhnutý token neprejde.
   Kontrola: `test/auth.test.ts`.
3. **Overenie prezývky:** po zadaní prezývky dostane kód OATA-XXXX; kým ho nemá na profile TypeGG (Display name alebo
   Keyboard), overenie neprejde; potom je v rebríčku. Cudziu overenú prezývku si nevezme. Kontrola: `test/flow.test.ts`.
4. **Odpojenie:** prezývka zmizne z rebríčka aj s pretekmi. Kontrola: `test/flow.test.ts`.
5. **Verejná stránka žije:** `features/run.sh --live` skontroluje, že https://dvoriste.xyz/typegg/ odpovedá 200.
