# Muara

An all-in-one export platform for Indonesian exporters. It shows who buys your product and how much, world prices, the import rules and tariff for each country, businesses you can sell to and whether they can be trusted, every shipment on a live map, what you are owed and when, what your goods cost by the time they reach the buyer, ready-to-print documents, your suppliers, a board for your deals, and alerts on your phone.

Starts with green coffee to Singapore and Malaysia. It also covers rice, mango, cocoa, pepper and coconut, and 15 markets across Asia, the Gulf, the US and Europe.

## What is live and where it comes from

| Screen | Where the data comes from | Needs |
| --- | --- | --- |
| **Demand** | UN Comtrade, each country's official import figures (value, weight, suppliers), with a trend estimate for next year | Nothing. A free key makes the first load faster |
| **World prices** | IMF benchmark prices for arabica, robusta, cocoa and rice, through FRED, monthly | Nothing. A free FRED key is optional |
| **Rules** | Import tariff live from the World Bank (WITS). Papers checklist written by hand from each agency's site, with links and a review date | Nothing |
| **Buyers** | OpenStreetMap: roasters, wholesalers, importers and shops with their published contact details | Nothing |
| **Buyer check** | US Treasury OFAC and UN Security Council sanctions lists (downloaded once a day and searched on your computer), Singapore's company register (ACRA on data.gov.sg), website age from RDAP domain records, and scam signs in the email address | Nothing |
| **Map and Tracking** | Terminal49 asks the shipping line for status, arrival date and vessel. Live ship positions come from Terminal49's Routing Data add-on | A Terminal49 key (paid) |
| **Payments** | Your own deposits and balances, with rupiah value from Frankfurter | Nothing |
| **Suppliers** | Your own list of farms and mills with grade, stock and price. Their price can fill your cost on Landed cost | Nothing |
| **Alerts** | Worked out every 30 minutes from your shipments, payments, prices and buyer checks. Shown in the app, and sent to Telegram or WhatsApp if you set them up | Telegram is free. WhatsApp is paid per message |
| **Landed cost** | Exchange rates from Frankfurter (European Central Bank), tariff from WITS, average import price from UN Comtrade | Nothing |
| **Documents** | Proforma invoice from a deal; commercial invoice, packing list and a certificate of origin worksheet (what to type into e-SKA) from a shipment | Nothing |
| **Deals** | Your own board, saved on your computer | Nothing |
| **Map tiles** | OpenFreeMap | Nothing |

A few honest limits:

- Trade figures are yearly. Countries report once a year, so the newest year is usually last year or the year before. That is still the most complete source there is.
- The tariff shown is the standard rate. A certificate of origin (Form D inside ASEAN, for example) can make it lower, and the buyer's customs broker confirms the final rate.
- Rule changes: the app links to [ePing](https://epingalert.org), where you can sign up to get an email when a country plans new food or product rules.
- Buyers are businesses that list themselves on OpenStreetMap. It is not a customs list of importers, so check each one before you send samples.
- Without a Terminal49 key, ships on the map are placed from the dates you enter, and the map says so.
- World prices are monthly averages, not daily market prices. Daily futures prices need a paid data feed.
- The buyer check searches company registers for Singapore only, because it is the one with a free official API. For other countries it tells you to ask for the buyer's registration number. If a sanctions list can't be downloaded, the check says "could not check", never "clear".
- The certificate of origin worksheet is not a certificate. The Ministry of Trade issues the certificate through e-SKA.

## Run it on your computer

You need [Node.js](https://nodejs.org) version 22.13 or newer.

```bash
git clone https://github.com/agiewinata/Export_tool.git
cd Export_tool
npm install
npm run build
npm start
```

Then open http://localhost:8080.

Your data is kept in `server/data/muara.db`. Back up that file to keep your shipments, deals and ticks.

### Check that every source works

```bash
npm run check:sources
```

This makes one small real call to each source and prints whether it worked. The **Data sources** page in the app does the same with its **Check all now** button.

## Adding keys

Copy `.env.example` to `.env`, fill in what you have, and restart.

| Key | What it turns on | Cost |
| --- | --- | --- |
| `TERMINAL49_KEY` | Carrier tracking: status, arrival date, vessel, containers. Muara checks every 30 minutes | Paid. The free plan can start tracking but can't read it back. Reading needs a 7-day trial, pay-as-you-go or a yearly plan. See [terminal49.com](https://www.terminal49.com) |
| Terminal49 Routing Data | Live ship positions on the map | An add-on you ask Terminal49's sales team for. Without it Muara still tracks, and places the ship from the carrier's dates |
| `COMTRADE_KEY` | Faster first load on the Demand page | Free at [comtradedeveloper.un.org](https://comtradedeveloper.un.org) |
| `FRED_KEY` | Uses FRED's API for world prices instead of its public download | Free |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Alerts as Telegram messages. The Alerts page has the steps | Free |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`, `WHATSAPP_TEMPLATE` | Alerts on WhatsApp through Meta's WhatsApp Cloud API | Paid. Meta charges for each delivered message at its rate for Indonesia, and needs an approved message template |
| `APP_PASSWORD` | Asks for a password before anyone can open the app | Free. Set it before you put Muara online |

## Putting it online

The included `Dockerfile` builds everything into one container:

```bash
docker build -t muara .
docker run -p 8080:8080 -v muara-data:/data --env-file .env muara
```

Set `APP_PASSWORD` first, so only you can open it.

## For developers

```bash
npm run dev:server   # API on :8080, restarts on change
npm run dev:web      # web app on :5173, talks to the API
npm test             # server tests, run against recorded real responses
npm run typecheck
```

- `server/` is Fastify and TypeScript with Node's built-in SQLite. Each source has its own file in `server/src/sources/`, and its parser is tested against a response recorded from the real service in `server/test/fixtures/`.
- `web/` is React, Vite and MapLibre.
- Rules checklists are in `server/src/data/rules.ts`, with the date they were last checked.

Map data © OpenStreetMap contributors. Trade data © United Nations. Tariff data from the World Bank WITS and UNCTAD TRAINS.
