# ncoreflix

Magyar nyelvű, helyben futó HD filmkatalógus az nCore-hoz. Használható macOS-es Electron-alkalmazásként vagy böngészőből. A helyi SQLite-adatbázis gyorsítja a böngészést, és megőrzi a kedvenceket.

- Éves katalógus poszterekkel, kereséssel, valamint nyelv- és felbontásszűrővel.
- A filmek IMDb-azonosító szerint összevont kiadásai és közvetlen `.torrent`-letöltés.
- Rotten Tomatoes kritikusi értékelés és beágyazott YouTube-előzetes, ha az MDBList szolgáltat hozzá adatot.
- **Hamarosan** fül a bejelentett filmekkel, kedvencekkel és alkalmazáson belüli értesítésekkel.

## Gyors indítás

A projekt futtatásához forrásból **Node.js 22.12 vagy újabb** szükséges. A demó nCore-fiók és API-kulcs nélkül is kipróbálható.

### Asztali alkalmazás macOS-en

Ha már van macOS-es ZIP-csomagod, csomagold ki, és nyisd meg a `ncoreflix.app` fájlt. Az első indításkor megadhatod a kapcsolati adatokat, választhatod az **Importálás .env fájlból** lehetőséget, vagy elindíthatod a demót.

Forrásból a következő parancsokkal indíthatod el az asztali appot.

```sh
npm ci
npm run desktop
```

A macOS-es csomag elkészítéséhez futtasd az alábbi parancsot.

```sh
npm run package:mac
```

A csomag a buildet futtató Mac architektúrájához készül. Az alkalmazás és a ZIP a `dist/` könyvtárba kerül. A helyi build ad hoc aláírású, Apple-notarizálás nélkül.

Az asztali app a kapcsolati értékeket az operációs rendszer titkosított tárolójával védi. Mentés után azonnal alkalmazza a változásokat. A mezők később a **Beállítások** menüben vagy a **⌘ + ,** billentyűparanccsal szerkeszthetők. Az app szabad helyi portot választ.

Ha a webes változatból költözöl át, mentés előtt az **SQLite-katalógus importálása** gombbal válaszd ki a projekt `data/catalog.sqlite` fájlját. Az asztali alkalmazás saját másolatot készít a felhasználói adatkönyvtárába, így a katalógus és a kedvencek együtt átvehetők.

### Webes alkalmazás

```sh
npm ci
npm start
```

Nyisd meg a [helyi katalógust](http://127.0.0.1:3000). Élő használathoz másold az [.env.example](.env.example) fájlt a projekt gyökerébe `.env` néven, töltsd ki a szükséges értékeket, majd indítsd újra a szervert. A webes változat portja a `PORT` mezővel állítható.

## Kapcsolati adatok

| Mező | Mire való |
| --- | --- |
| `NCORE_COOKIE` | Egy bejelentkezett nCore-kérés teljes `Cookie` fejléce. |
| `NCORE_USER`, `NCORE_PASS` | A `nick` és `pass` sütik külön mezőben, ha ezek elegendők a munkamenethez. A teljes `NCORE_COOKIE` elsőbbséget élvez. |
| `MDBLIST_API_KEY` | Opcionális. Rotten Tomatoes-pontszámok, előzetesek és a **Hamarosan** filmjei. [MDBList API-kulcs](https://mdblist.com/preferences/) |
| `TMDB_READ_TOKEN` | Opcionális. Magyar filmcímekhez, poszterekhez és háttérképekhez használt **API Read Access Token**. [TMDB API-beállítások](https://www.themoviedb.org/settings/api) |

Az nCore-sütihez a saját fiókoddal jelentkezz be, majd a böngésző fejlesztői eszközeinek **Hálózat** paneljén keresd meg a `torrents.php` kérést. A kérés `Cookie` fejlécének értékét másold az asztali mezőbe vagy a webes `.env` fájlban a `NCORE_COOKIE` idézőjelei közé. Lejárt munkamenetnél ugyanitt frissítheted.

A webes változat `.env` fájlja és SQLite-adatbázisa helyi fájl. A repóban az üres [beállításminta](.env.example) található.

## A katalógus használata

- Induláskor a **2026-os év** nyílik meg. A mentett adatok azonnal megjelennek. Egy új év az első kiválasztásakor töltődik be, oldalanként.
- A **Frissítés** gomb a kiválasztott év legújabb nCore-kiadásaitól halad az utolsó sikeres szinkronig. A keresés és a szűrés a kiválasztott év helyi adatait használja.
- Az app IMDb-azonosító alapján vonja össze a kiadásokat. Ha egy kiadáshoz nincs IMDb-azonosító, a kiadás nevéből kinyert címet és évet használja. Az adatlap **Letöltés** gombja közvetlenül a kiválasztott `.torrent` fájlt menti.
- Az **RT** jelvény a Rotten Tomatoes kritikusi Tomatometer-pontszáma. Az adatlapon az értékelés a film Rotten Tomatoes-oldalára vezet, az **Előzetes** gomb pedig megnyitja a beágyazott lejátszót, ha a szolgáltató küldött hozzá adatot.
- A **Hamarosan** fülön a csillag a **Kedvenceim** közé menti a filmet. Ha egy sikeres nCore-szinkron megtalálja a szinkronizált évben, az app értesítést jelez. A **Kiadások** gomb megnyitja az adatlapot és olvasottnak jelöli az értesítést.

A mentett katalógus és kedvencek hálózat nélkül is böngészhetők. A szinkronizálás, a filmképek, az előzetesek és a torrentfájlok eléréséhez internetkapcsolat kell.

## Tesztek

```sh
npm test
```

A tesztek a helyi adatbázist, az éves szinkronizálást és a kedvencekről szóló értesítéseket ellenőrzik. API-kulcsok nélkül futnak.

## Források és licencek

A projekt licencmezője jelenleg `UNLICENSED`. Az alábbi összetevők és források saját feltételekkel rendelkeznek.

- Az nCore-adapter az MIT-licences [nCore-scraper](https://github.com/nfjodor/nCore-scraper) adaptációja. [A scraper licence](server/LICENSE-ncore-scraper)
- A bejelentett filmek, Rotten Tomatoes-pontszámok és előzeteslinkek forrása az [MDBList API](https://api.mdblist.com/docs/).
- A demó képei és az opcionális filmadatok a [The Movie Database](https://www.themoviedb.org/) adatbázisból származnak. A TMDB-logó Travis Bell munkája. A [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Tmdb.new.logo.svg) PNG-előnézete a [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) licenc alatt érhető el.
- A két betűtípus licence a forrásfájlok mellett található. [DM Sans](public/fonts/OFL-DM-Sans.txt) · [Playfair Display](public/fonts/OFL-Playfair-Display.txt)

> This product uses the TMDB API but is not endorsed or certified by TMDB.
