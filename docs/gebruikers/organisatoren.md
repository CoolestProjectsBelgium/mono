# Handleiding voor organisatoren

Voor organisatoren en vrijwilligers met een account op het beheerpaneel: https://admin.coolestprojects.be. Het beheerpaneel is in het Engels; menu's en knoppen staan hieronder met hun Engelse naam.

## Rollen

| Rol | Wat je kan |
|-----|------------|
| `super_admin` | Alles, voor alle evenementen: evenementen en accounts aanmaken, wijzigen en verwijderen. |
| `admin` | Alles binnen het evenement dat je bij het inloggen kiest. Je ziet het evenement zelf alleen ter info en past enkel je eigen account aan. |
| `jury` | Logt niet in op het beheerpaneel, alleen op de jury-app (zie [Juryleden](jury.md)). |

## Inloggen

Vul je gebruikersnaam en wachtwoord in en kies het evenement waarmee je wil werken. Alles wat je daarna ziet, hoort bij dat evenement. Om van evenement te wisselen log je uit en opnieuw in.

Elke wijziging (aanmaken, bewerken, verwijderen, inloggen als deelnemer) wordt bewaard in het logboek onder **System → Log**.

## Het dashboard

Het dashboard toont de cijfers van het evenement (inschrijvingen, wachtlijst, gebruikte en ongebruikte tokens, projecten, verdeling per taal en geslacht, t-shirtmaten) en een **tijdlijn** met vijf fasen. Bij elke fase staan links naar de schermen die je dan nodig hebt. De rest van deze handleiding volgt die fasen.

![Het dashboard met de tijdlijn van het evenement](img/organisatoren-dashboard.png)

## Uitgebreide handleidingen

| Taak | Handleiding |
|------|-------------|
| De jurystemming leiden op de evenementdag | [Stemming beheren](stemming.md) |
| De projectfoto's nakijken en kiezen | [Foto's bevestigen](fotos.md) |
| De schermen in de zaal en hun dia's | [Presentatieschermen beheren](presentatie.md) |

## 1. Evenement voorbereiden

- **System → Events** (`super_admin`): maak het evenement aan met de belangrijke data: inschrijvingen open en dicht, projectdeadline, evenementdag, begin en einde van de stemming, maximum aantal projecten, leeftijdsgrenzen en de maximale bestandsgrootte van foto's.
- **Event Setup**: de t-shirtmaten en -groepen.
- **Registration → Questions**: de algemene vragen en verplichte toestemmingen op het inschrijvingsformulier, met hun vertalingen onder **Translations**.
- **Registration → Affiliations**: de lijst met CoderDojo's waaruit deelnemers kiezen.
- **Voting Awards → Vote Categories**: de jurycategorieën en hun maximumscore.
- **Email Templates** (onder *Pages*): de teksten van de mails aan deelnemers, per taal. Je kan een mail bewerken en vooraf bekijken met de gegevens van een echte deelnemer.
- **System → Accounts** (`super_admin`): accounts voor organisatoren en juryleden.

## 2. Inschrijvingen opvolgen

- **Registration → Registrations**: inschrijvingen die nog niet bevestigd zijn, en de wachtlijst. Wie na 7 dagen niet bevestigd heeft, kan een herinnering krijgen.
- **Projects Participants → Projects / Users**: de projecten en deelnemers. Een verwijderd project blijft bewaard met een verwijderdatum.

### Iemand helpen: inloggen als deelnemer

Open de deelnemer onder **Users** en kies **Log in as user**. Klik op **Create login link**. Je krijgt de link *Open the registration app as …*, die 5 minuten geldig is en één keer werkt. Open hem bij voorkeur in een privévenster (rechtsklik), zodat hij los staat van je eigen sessie.

![Een loginlink voor een deelnemer in het beheerpaneel](img/organisatoren-inloggen-als.png)

Je ziet de inschrijvingssite nu zoals de deelnemer, met een gele balk die toont dat je via de admin bent ingelogd. Alles wat je wijzigt, wordt bewaard alsof de deelnemer het deed, en de actie wordt in het logboek gezet. Klik op **Uitloggen** in de gele balk als je klaar bent.

### Iemand inschrijven als beheerder

Ben je ingelogd op het beheerpaneel en open je de inschrijvingssite in dezelfde browser, dan zie je een blauwe balk: *Je bent ingelogd als beheerder*. Een inschrijving die je zo doet, wordt meteen geactiveerd: er is geen bevestigingsmail nodig en de wachtlijst wordt overgeslagen. De deelnemer krijgt een welkomstmail met een loginlink. Met **Nog een deelnemer inschrijven** schrijf je meteen de volgende in.

![De blauwe balk van de beheerdersmodus op de inschrijvingssite](img/organisatoren-beheerdersmodus.png)

Gebruik dit alleen voor wie zelf niet kan inschrijven, en log uit op het beheerpaneel voor je de inschrijvingssite als gewone deelnemer test.

## 3. Evenementdag voorbereiden

- **Picture Selector**: kies per project de foto die in de eventgids en op de schermen komt. Een gekozen foto kan de deelnemer niet meer verwijderen. Zie [Foto's bevestigen](fotos.md).
- **Projects Participants → Attachments**: foto's bekijken of zelf een foto toevoegen. Met **Create new** kies je een project en een bestand, en vink je aan of de foto *Confirmed* (gekozen) of *Internal* (alleen intern) is.
- **Venue Seating → Tables**: de tafels van de zaal.
- **Tables** onder *Pages* (*Table assignments*): kies per project een tafel. Groepeer op type, organisatie of taal om projecten die bij elkaar passen naast elkaar te zetten. Alleen projecten met een tafel verschijnen in de eventgids en de jury-app.
- **Floorplans**: laad het grondplan op als SVG (export uit Visio, met tafels als `table_XX`). Kies **Use for this event** om het in de eventgids te tonen.
- **Presentation Assets** en **Presentation** onder *Pages*: logo's en afbeeldingen voor de schermen in de zaal, en de dia's zelf, met een voorbeeld. Een dia kan een QR-code tonen die naar het project in de eventgids leidt. Zie [Presentatieschermen beheren](presentatie.md).
- **Presentation → Presentation Checkins**: de schermen (Raspberry Pi's) die zich melden. *Stale* betekent dat een scherm meer dan 15 minuten niets van zich liet horen; **Delete stale Pis** ruimt die op. De technische installatie staat in [presentation.md](../apps/presentation.md).

![Picture Selector: per project de foto kiezen](img/organisatoren-fotos.png)

![Tables: tafels toewijzen aan projecten](img/organisatoren-tafels.png)

## 4. Evenementdag: de stemming

Op **Voting Overview** (stap voor stap in [Stemming beheren](stemming.md)):

- Start de stemming voor een bepaalde duur. De juryleden zien de aftelling meteen.
- Verleng een lopende stemming met +5, +15 of een eigen aantal minuten.
- Stuur een bericht naar alle juryleden; het verschijnt als banner in de jury-app.
- Volg de stemmen per project en categorie, en hoeveel stemmen er nog nodig zijn. De pagina ververst elke 15 seconden.
- Stop de stemming. Moet je na een technisch probleem herstarten, dan kies je of de bestaande stemmen en prijzen bewaard blijven.

![Voting Overview: de stemming starten, verlengen en volgen](img/organisatoren-stemming.png)

## 5. Resultaten en afronding

- Bij het sluiten van de stemming maakt het systeem per project een **Award** aan. De winnaars per categorie worden voorgesteld; op **Voting Overview** kan je per project een andere categorie of *No award* kiezen. Een categorie kan maar één project krijgen.
- **Voting Awards → Awards**: voeg per project een aanmoedigende tekst van de jury toe; die komt op het certificaat.
- **Certificates**:
  1. **Template** — de tekst van het certificaat per taal, met velden zoals de naam van de deelnemer en het project.
  2. **Assets** — logo's, zegels en handtekeningen.
  3. **Per-project text** — de tekst per project, overgenomen uit de award. Pas aan of zet terug met **Reset**.
  4. **Preview en Print** — bekijk een certificaat en druk af per deelnemer, per project, per taal of alles samen met **Print all**.

  Afdrukken naar PDF doe je in Chrome of Edge met **Afdrukken → Opslaan als PDF**: papier A4 liggend, marges *Geen*, schaal 100 % en *Achtergrondafbeeldingen* aan.

  ![De pagina Certificates](img/organisatoren-certificaten.png)
- **Archiving**: het projectarchief van het evenement, met het aantal projecten dat in de eventgids staat.
- **Reporting**: exporteer de volledige lijst van projecten en deelnemers (`view_Export_all`) of een overzicht per deelnemer.

## Goed om te weten

- Werk altijd in het juiste evenement: kijk bij het inloggen welk evenement je kiest.
- Pas de mailteksten bij voorkeur aan via **Email Templates**, niet via de ruwe tabel.
- Een deelnemer kan zelf zijn e-mailadres niet wijzigen; dat doe je, indien nodig, in **Users**.
