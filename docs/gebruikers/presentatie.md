# Presentatieschermen beheren

Voor organisatoren die de schermen in de zaal verzorgen. De schermen zijn Raspberry Pi's die een diavoorstelling tonen. De dia's beheer je in het beheerpaneel; de Pi's halen ze vanzelf op. De technische installatie van de Pi's staat in [presentation.md](../apps/presentation.md). Het algemene beheer staat in [Organisatoren](organisatoren.md).

## Hoe het werkt

- De voorstelling bestaat uit **dia's** van het evenement waarmee je ingelogd bent, in de volgorde die je instelt.
- Een dia kan een vaste tekst zijn (welkom, sponsors, grondplan) of gevuld worden met de projecten: één overzichtsdia met alle projecten, of één dia per project.
- Alleen projecten **met een tafel** komen op de dia's. Een projectdia toont de **bevestigde foto** van het project (zie [Foto's bevestigen](fotos.md)).
- Elke Pi kijkt regelmatig of er iets veranderd is en haalt alleen gewijzigde dia's op. Een wijziging staat dus na enkele minuten op de schermen, zonder dat je aan de Pi's hoeft te komen.
- Valt het netwerk weg, dan blijft een Pi de laatst opgehaalde dia's tonen.

## Het voorbeeld bekijken

Ga naar **Presentation** (onder *Pages*). Bovenaan staat **Deck carousel**: de voorstelling zoals de schermen ze tonen.

![Presentation preview met de Deck carousel](img/presentatie-voorbeeld.png)

- **Previous**, **Next** en **Pause**/**Play** bladeren door de dia's; rechts staat welke dia je ziet (bijvoorbeeld *1 / 8*).
- **Refresh deck** haalt de voorstelling opnieuw op na een wijziging.
- **Edit this slide** opent de huidige dia onderaan in **Quick-edit a slide template**.

### Snel een dia aanpassen

In **Quick-edit a slide template** kies je een dia, pas je het sjabloon (**Template (Handlebars + HTML)**) aan en klik je op **Preview** om het resultaat te zien. Bij een dia per project kies je bij **Preview with project** welk project je wil zien. Klik op **Save** om te bewaren.

## Dia's beheren

De dia's zelf staan onder **Presentation → Presentation Slides**. Met **Create new** maak je een nieuwe; via een bestaande dia kies je **Edit**.

![Een dia bewerken](img/presentatie-dia-bewerken.png)

| Veld | Betekenis |
|------|-----------|
| **Title** | Naam van de dia, alleen voor jezelf |
| **Order** | Plaats in de voorstelling (laag eerst) |
| **Time** | Hoe lang de dia blijft staan, in seconden |
| **Data source** | `none` voor een vaste dia, `projects` voor een dia met projecten |
| **Cardinality** | Bij `projects`: `single` voor één overzichtsdia, `perRecord` voor één dia per project |
| **imagePath** (achtergrondafbeelding) | Optioneel: een afbeelding uit **Presentation Assets** als achtergrond of als volledige dia |
| **Body** | Het sjabloon van de dia in HTML, ontworpen voor 1920 × 1080 pixels |

Voor grotere wijzigingen aan de HTML is er de knop **Edit HTML**: die opent de dia in de voorbeeldpagina, zodat je meteen het resultaat ziet.

### Wat kan je in een dia gebruiken?

In de **Body** kan je gegevens invoegen met dubbele accolades:

| Invoegen | Wat je krijgt |
|----------|---------------|
| `{{event.eventTitle}}` | De naam van het evenement |
| `{{record.name}}`, `{{record.tableNumber}}` | Naam en tafel van het project (dia per project) |
| `{{#each records}} … {{/each}}` | Alle projecten (overzichtsdia) |
| `{{lookup assets 'logo.png'}}` | Een afbeelding uit **Presentation Assets** |
| `{{qrcode record.eventguideUrl size=260}}` | Een QR-code naar het project in de eventgids |
| `{{qrcode eventguide.mapUrl}}` | Een QR-code naar het grondplan |

Bezoekers die een QR-code scannen, komen meteen bij dat project in de eventgids terecht (zie [Bezoekers](bezoekers.md)). Kijk een nieuwe dia altijd na in het voorbeeld voor je ze op de schermen laat komen.

## Logo's en afbeeldingen

Op **Presentation Assets** (onder *Pages*) laad je logo's, sponsorbeelden en andere afbeeldingen op die je in dia's gebruikt (PNG, JPG, WebP, GIF of SVG). Je ziet per bestand een miniatuur; klik erop om de afbeelding groot te zien. Een bestand dat je vervangt of verwijdert, verandert alle dia's die het gebruiken.

![Presentation Assets](img/presentatie-assets.png)

## Welke schermen zijn online?

Onder **Presentation → Presentation Checkins** meldt elke Pi zich bij elke synchronisatie.

![Presentation check-ins](img/presentatie-checkins.png)

- **Pi name** — de naam van het toestel.
- **Status** — *Online*, of *Stale* als de Pi zich meer dan 15 minuten niet meer meldde.
- **Delete stale Pis** — ruimt alle *Stale* rijen in één keer op. Een Pi die later terugkomt, meldt zich gewoon opnieuw.

Een Pi die op de testomgeving is aangesloten, verschijnt alleen in het beheerpaneel van de testomgeving, en omgekeerd.

## Problemen in de zaal

| Op het scherm | Wat te doen |
|---------------|-------------|
| Turquoise scherm *Waiting for slides…* | De Pi heeft nog geen dia's. De tabel op het scherm toont wat er misloopt (meestal netwerk of login). |
| Oude dia's | De Pi bereikt de server niet en toont de laatst opgehaalde dia's. Ze worden vanzelf bijgewerkt zodra de verbinding terug is. |
| Zwart scherm of tekstscherm | Herstart de Pi (stekker uit en terug in). |
| Ander wifi-netwerk nodig | Zet de Pi uit, pas `display-settings.txt` op de SD-kaart aan (`WIFI_SSID`, `WIFI_PASSWORD`) en start opnieuw. |

Voor alles wat verder gaat, zoals inloggen op de Pi en de sync-logboeken lezen, zie de technische handleiding in [presentation.md](../apps/presentation.md#diagnosing-a-display-during-the-event).
