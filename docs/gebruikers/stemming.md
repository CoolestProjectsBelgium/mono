# Stemming beheren

Voor de organisator die op de evenementdag de jurystemming leidt. Alles gebeurt in het beheerpaneel op de pagina **Voting Overview** (onder *Pages*). Hoe de juryleden zelf stemmen, staat in [Juryleden](jury.md). Het algemene beheer staat in [Organisatoren](organisatoren.md).

## Vooraf klaarzetten

Controleer dit vóór de evenementdag:

- **Jurycategorieën** — onder **Voting Awards → Vote Categories**, met per categorie de minimum- en maximumscore en of ze optioneel is (*optional*). Een categorie kan ook door het publiek beslist worden (*public*); die verschijnt dan niet bij de jury.
- **Juryaccounts** — onder **System → Accounts**, met type `jury`. Geef elk jurylid een eigen login.
- **Tafels** — alleen projecten met een tafel komen in de jury-app terecht. Wijs ze toe op **Tables**.
- **Presentatietaal** — de jury kiest talen; een project komt alleen bij juryleden die zijn taal kozen.

## De pagina Voting Overview

Bovenaan staat **Voting control**:

![Voting control en Broadcast message](img/stemming-bediening.png)

- De bol toont of de stemming open is (*Voting open*, groen) of gesloten (*Voting closed*, rood).
- **Time remaining** telt af tot het einde. Minder dan 5 minuten wordt rood.
- Daaronder staan de knoppen om te starten, te stoppen en tijd toe te voegen.

De pagina ververst zichzelf elke 15 seconden. Lukt dat een keer niet, dan zie je een rode balk *The latest refresh failed* en blijven de laatst opgehaalde cijfers staan.

## De stemming starten

1. Vul bij **Duration (minutes)** in hoe lang de stemming duurt.
2. Klik op **Start / restart voting**.
3. Je krijgt de vraag **Restart voting?**:
   - **Keep results and restart** — bestaande stemmen en prijzen blijven bewaard. Kies dit bij de eerste start en na een technische onderbreking.
   - **Delete results and restart** — alle stemmen en prijstoekenningen van dit evenement worden definitief gewist. Gebruik dit alleen om opnieuw van nul te beginnen, bijvoorbeeld na een proefronde.
   - **Cancel** — er gebeurt niets.

![De vraag Restart voting?](img/stemming-herstarten.png)

De juryleden zien de aftelling meteen in hun app; ze hoeven niets te herladen.

## Tijdens de stemming

- **Tijd toevoegen** — met **+5 min**, **+15 min**, of een eigen aantal minuten en **Add minutes**. De stemming blijft open; de aftelling bij de juryleden past zich meteen aan.
- **Bericht sturen** — typ een tekst bij **Broadcast message** en klik op **Send message**. Het bericht verschijnt als banner bovenaan de jury-app, bijvoorbeeld "Nog 10 minuten" of "Tafel 12 is er niet, sla dat project over".
- **Voortgang volgen** — de cijfers tonen het aantal stemmen, projecten, projecten met en zonder stemmen. **Votes remaining** toont hoeveel stemmen er nog verwacht worden en **Votes by project and category** hoeveel stemmen elk project per categorie kreeg. Projecten zonder stemmen kan je aan de juryleden doorgeven met een bericht.

![Cijfers en grafieken tijdens de stemming](img/stemming-cijfers.png)

## De stemming stoppen

Klik op **Stop voting**. Doe dit pas als alle juryleden klaar zijn: na het stoppen kunnen ze geen punten meer versturen.

Bij het stoppen maakt het systeem voor elk project een prijsrij aan (**Award**). De beste projecten per categorie krijgen die categorie; de andere projecten krijgen een lege rij, waar je later een aanmoedigende tekst voor het certificaat in kan zetten.

### Stemming onderbroken door een technisch probleem

Stop de stemming, los het probleem op en start opnieuw met **Keep results and restart**. Alle stemmen die al binnen waren, blijven meetellen.

## Resultaten en prijzen

Na het stoppen verschijnen onderaan de resultaten:

![Calculated results en Assign awards](img/stemming-resultaten.png)

- **Calculated results** — per project en categorie de **Adjusted score** (de gecorrigeerde score in procent, met de spreiding van de scores als balk), de **Median**, de **Participation** (hoeveel juryleden stemden) en **Outliers** (scores die sterk afwijken van de andere).
- **Winner by category** — wie welke categorie won. Dit past zich meteen aan als je prijzen verschuift.
- **Assign awards** — per project een keuzelijst met de categorie die het krijgt. In de lijst staan alle categorieën met de rangschikking van het project erin, plus **No award**. Een categorie die al aan een ander project hangt, staat er niet in: elk project krijgt hoogstens één prijs en elke categorie gaat naar één project.

Zie je bij **Assign awards** alleen de knop **Generate awards**, dan zijn er nog geen prijsrijen (bijvoorbeeld omdat de stemming op het einde van haar tijd vanzelf sloot). Klik erop om ze aan te maken.

Daarna:

- Voeg per project een aanmoedigende juryzin toe onder **Voting Awards → Awards**.
- Maak en druk de certificaten af op **Certificates** (zie *Resultaten en afronding* in [Organisatoren](organisatoren.md)).
