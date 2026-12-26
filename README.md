# Školský rebríček TypeGG

> Od 26. 12. 2026 nebeží. Rebríček bude súčasťou školskej appky OATA písanie. Z tohto kódu sa jej hodí prihlásenie školským
> Microsoftom bez tajomstva (`src/auth.ts`), overenie prezývky kódom na profile TypeGG (`src/typegg.ts`), meno uložené len
> ako HMAC a rebríček podľa tried a období (`src/board.ts`).

Rebríček hráčov [TypeGG](https://typegg.io) z jednej školy. Žiak dokáže, že je zo školy (školským Microsoft účtom,
alebo ako záloha správou na EduPage), zadá svoju prezývku z TypeGG a overí ju kódom, ktorý si na chvíľu dá do Display
name alebo do poľa Keyboard na svojom profile.
Rebríček potom ukazuje jeho CPM (WPM z TypeGG × 5), presnosť, počet pretekov a pp za týždeň, 30 dní alebo celkovo,
s filtrom podľa triedy. Turnaje sa hrajú priamo na TypeGG; táto stránka len ukazuje výsledky.

Bežal na https://dvoriste.xyz/typegg pre Obchodnú akadémiu sv. Tomáša Akvinského v Žiline.

## Čo si pamätá

- Z prihlásenia len HMAC z `sub`, ktorý Microsoft dáva tejto appke (iný pre každú appku). Žiadne meno, e-mail ani heslo.
- Prezývku a ID hráča na TypeGG, triedu, ktorú si žiak vybral, a jeho preteky z verejného API TypeGG.
- Odpojenie prezývky zmaže hráča aj jeho preteky.

## Záloha: kód správou na EduPage

Kto sa nevie prihlásiť Microsoftom, zvolí „Overiť cez EduPage“: ten istý kód dá na profil TypeGG a pošle ho správou
na EduPage používateľovi z `EDUPAGE_RECIPIENT`. `src/edupage-watch.ts` beží každú minútu na stroji, ktorý jeho
EduPage číta (tu asus cez [Weft](https://github.com/Gooder24/weft), príkaz `weft --json read EduPage`), nájde kódy
v správach od iných ľudí za posledný deň a pošle stránke na `POST /api/edupage` len kód a meno odosielateľa
(s `Authorization: Bearer $EDUPAGE_TOKEN`). Stránka si z mena nechá len HMAC; po Overiť je žiak prihlásený ako ten
odosielateľ a prezývku si spravuje rovnako ako po Microsofte. Keď sa neskôr prihlási Microsoftom a prezývku overí kódom
znova, prevedie sa na jeho Microsoft účet aj s pretekmi (`players.via` hovorí, ako vlastník dokázal školu; prezývky spred
neho sú `admin`, lebo Microsoft vtedy zapnutý nebol; prezývku od vlastníka s `microsoft` neprevezme nikto).

## Správa

Na stroji so stránkou, s premennými z jej súboru prostredia (`set -a; . ~/.config/skolsky-rebricek.env; set +a`, v ňom aj `PUBLIC_URL`, `BASE_PATH` a `DB`): `node src/admin.ts pripoj <prezývka> <trieda> <meno>` zapíše prezývku bez
krokov s kódom (napr. vlastníkovi stránky, ktorý si EduPage správu poslať nevie), `node src/admin.ts potvrd <kód> <meno>` uzná kód z cesty EduPage, ako keby správa prišla (žiak, ktorému EduPage
nedovolí písať človeku z inej triedy, povie kód inak), `node src/admin.ts vstup <meno>` vypíše odkaz na prihlásenie platný hodinu, `node src/admin.ts zoznam` vypíše hráčov.

## Prihlásenie bez tajomstva

Microsoft vráti prehliadač s `id_token` (`response_type=id_token`, `response_mode=form_post`). Server overí podpis
kľúčmi tenanta školy, vydavateľa, publikum, čas a nonce. Appka v Entra ID nepotrebuje client secret, takže nič
nevyprší a netreba ho meniť.

Registrácia v Entra ID tenanta školy (App registrations → New registration):

- Supported account types: Accounts in this organizational directory only
- Redirect URI: Web, `https://<adresa>/auth`
- Authentication: zapnúť ID tokens (used for implicit and hybrid flows)

## Spustenie

Node 24, bez závislostí za behu (`node:http`, `node:sqlite`).

```sh
npm install          # len typescript a @types/node na kontrolu
npm test             # overenie tokenu a celý postup proti falošnému TypeGG
npm run check        # tsc --noEmit
DEV_LOGIN=1 BASE_PATH=/typegg node src/server.ts   # u seba: /typegg/dev-login?as=meno prihlási bez Microsoftu
```

Premenné prostredia (`src/config.ts`):

| Premenná | Význam |
|---|---|
| `PUBLIC_URL` | verejná adresa, napr. `https://dvoriste.xyz/typegg`, na subdoméne školy `https://rebricek.oata.sk` |
| `BASE_PATH` | cesta, na ktorej stránka beží, napr. `/typegg`; na vlastnej (sub)doméne prázdna |
| `SECRET` | kľúč na HMAC (`openssl rand -hex 32`) |
| `MS_TENANT`, `MS_CLIENT_ID` | tenant školy a Application (client) ID registrácie |
| `EDUPAGE_TOKEN`, `EDUPAGE_RECIPIENT` | spoločný token so `src/edupage-watch.ts` (prázdny vypne EduPage cestu) a komu žiaci píšu |
| `SCHOOL_NAME`, `SCHOOL_URL`, `CLASSES` | názov a stránka školy (logo a pätička na ňu odkazujú) a triedy na výber (oddelené čiarkou) |
| `DB`, `PORT`, `HOST`, `REFRESH_MINUTES` | databáza, port, adresa, ako často ťahať TypeGG |

`DEV_LOGIN=1` je len na skúšanie u seba; s `https://` v `PUBLIC_URL` server nenaštartuje.

## Licencia

Kód je pod MIT. Logo OATA (`public/oata-logo.png`, ikony `public/oata-icon-*.png` zo stránky školy) a farby stránky patria škole, nie sú pod MIT. Písmo Outfit
(`public/outfit-*.woff2`) je pod SIL Open Font License, `public/OFL-Outfit.txt`.
