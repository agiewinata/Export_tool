# Muara

An all-in-one export platform for Indonesian exporters. It shows who buys your product and how much, world prices, the import rules and tariff for each country, businesses you can sell to and whether they can be trusted, every shipment on a live map, what you are owed and when, what your goods cost by the time they reach the buyer, ready-to-print documents, your suppliers, a board for your deals, and alerts on your phone.

Every screen works in English and Bahasa Indonesia. Tap **EN / ID** at the top to switch. Papers for buyers (invoices, packing lists) always print in English, because that is what foreign buyers and their customs need.

Starts with green coffee to Singapore and Malaysia. It also covers rice, mango, cocoa, pepper and coconut, and 15 markets across Asia, the Gulf, the US and Europe. You can add anything else you sell on the **Products** page: type what it is in English or Bahasa Indonesia, pick its HS code from the UN's list, and it gets its own page with where it sells, the rules, buyers, deals and suppliers.

## What is live and where it comes from

| Screen | Where the data comes from | Needs |
| --- | --- | --- |
| **Products** | Each product's own page. For products you add, the HS code comes from the UN's HS 2022 list (downloaded once a month). Demand, tariffs and buyers are live. The papers list is the general one every export needs, marked as not checked by hand, with links to INSW and ePing to confirm product-specific rules | Nothing |
| **Demand** | UN Comtrade, each country's official import figures (value, weight, suppliers), with a trend estimate for next year. Each big supplier's price per kg, so you can see where Indonesia's price sits. The busiest and quietest months, from three years of monthly figures | Nothing. A free key makes the first load faster |
| **World prices** | IMF benchmark prices for arabica, robusta, cocoa and rice, through FRED, monthly | Nothing. A free FRED key is optional |
| **Rules** | Import tariff live from the World Bank (WITS). Papers checklist written by hand from each agency's site, with links and a review date | Nothing |
| **Buyers** | OpenStreetMap: roasters, wholesalers, importers and shops with their published contact details. For Singapore, also every live company in the ACRA register whose main business is trading the product (by its SSIC activity code), with company number, address and start date | Nothing |
| **Buyer check** | US Treasury OFAC and UN Security Council sanctions lists (downloaded once a day and searched on your computer), Singapore's company register (ACRA on data.gov.sg), website age from RDAP domain records, and scam signs in the email address | Nothing |
| **Map and Tracking** | Terminal49 asks the shipping line for status, arrival date and vessel. Live ship positions come from Terminal49's Routing Data add-on | A Terminal49 key (paid) |
| **Payments** | Your own deposits and balances, with rupiah value from Frankfurter | Nothing |
| **Suppliers** | Your own list of farms and mills with grade, stock and price. Their price can fill your cost on Landed cost | Nothing |
| **Alerts** | Worked out every 30 minutes from your shipments, payments, prices and buyer checks. Shown in the app, and sent to Telegram or WhatsApp if you set them up | Telegram is free. WhatsApp is paid per message |
| **Landed cost** | Exchange rates from Frankfurter (European Central Bank), tariff from WITS, average import price from UN Comtrade | Nothing |
| **Documents** | Proforma invoice from a deal; commercial invoice, packing list and a certificate of origin worksheet (what to type into e-SKA) from a shipment | Nothing |
| **Deals** | Your own board, saved on your computer | Nothing |
| **Map tiles** | OpenFreeMap | Nothing |

### How Muara keeps the figures accurate

- **Official sources first.** Trade figures come from each country's own customs through UN Comtrade, tariffs from the World Bank, sanctions lists straight from the US Treasury and the UN, and company records from Singapore's own register.
- **Every figure shows where it came from and how old it is.** Each screen names its source, the year or month the figure is for, and when Muara last checked it.
- **Cross-checks where a second source exists.** The rupiah rate from the European Central Bank is compared with ExchangeRate-API, and the screen says how far apart they are. Each market's "bought from Indonesia" figure is compared with what Indonesia's own customs say they sold there, and the screen warns you when the two are far apart.
- **Estimates are marked.** The demand trend for next year carries an **Estimate** label and a range, and says it is a straight line from past years, not a promise.
- **Nothing is filled in when a source fails.** If a source can't be reached, the screen says so and shows the last good copy with its date, or nothing. The buyer check says "could not check", never "clear".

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

Then open http://localhost:8080. To open it from your phone on the same Wi-Fi, set `APP_PASSWORD` in a `.env` file first (copy `.env.example`), then use this computer's address with `:8080`.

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
| `DATA_GOV_SG_KEY` | Higher limit for the Singapore company register in the buyer check. Without it data.gov.sg slows Muara down when it asks a lot | Free at [guide.data.gov.sg](https://guide.data.gov.sg) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Alerts as Telegram messages. The Alerts page has the steps | Free |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TO`, `WHATSAPP_TEMPLATE` | Alerts on WhatsApp through Meta's WhatsApp Cloud API | Paid. Meta charges for each delivered message at its rate for Indonesia, and needs an approved message template |
| `APP_PASSWORD` | Asks for a password before anyone can open the app. At least 10 characters | Free. Needed before Muara can be reached from other devices |
| `HOST`, `ALLOWED_HOSTS`, `TLS_CERT`, `TLS_KEY`, `TRUST_PROXY` | Where Muara listens, which site names it answers to, and HTTPS. See [SECURITY.md](SECURITY.md) | Free |

## Putting it online

Muara needs a computer that stays on, so its alerts and tracking keep running, and a place that keeps its data file. Three ways, all free:

**1. A computer at home that stays on (best for real use).** An old laptop or a home server is enough. Install [Docker](https://docs.docker.com/get-docker/), then:

```bash
git clone https://github.com/agiewinata/Export_tool.git
cd Export_tool
cp .env.example .env          # set APP_PASSWORD in this file first
docker build -t muara .
docker run -d --restart unless-stopped -p 8080:8080 -v muara-data:/data --env-file .env --name muara muara
```

Open `http://<that computer's address>:8080` from your phone on the same Wi-Fi. Your data lives in the `muara-data` volume and survives restarts and updates. To update later: `git pull`, then run the `docker build` and `docker run` lines again after `docker rm -f muara`.

**2. GitHub Codespaces (good for trying it from any browser).** On the repository page, press **Code**, then **Codespaces**, then **Create codespace on main**. It installs and builds by itself. When it's ready, run `npm start` in the terminal and open the **Ports** tab, port 8080. GitHub gives personal accounts a free monthly allowance. A codespace stops when you leave it, so alerts only run while it is open, and when the allowance is used up it waits for the next month unless you add a payment method.

**3. A free cloud host such as Render.** It works, but free plans there sleep after 15 minutes without visitors and wipe files on every restart, so your shipments, deals and alerts would be lost. Only use one if you later move to a paid plan with a disk.

Whichever you pick, set `APP_PASSWORD` before anyone else can reach the address. Without it, Muara only listens on the computer it runs on, and the Docker version refuses to start. If you give it a site name such as `muara.example.com`, add that name to `ALLOWED_HOSTS`, and add HTTPS so the password can't be read on shared Wi-Fi. [SECURITY.md](SECURITY.md) explains how, and lists what the security test found and fixed.

### Checking the live sources on GitHub

Every push to `main`, and every morning, GitHub runs **Live check** (in the **Actions** tab). It starts Muara on GitHub's servers and asks every live screen for real data: exchange rates and their cross-check, tariffs, buyers, world prices, the buyer check against the real sanctions lists and register, demand for all 15 markets, and the Bahasa Indonesia answers. Each run lists what worked and what didn't.

## For developers

```bash
npm run dev:server   # API on :8080, restarts on change
npm run dev:web      # web app on :5173, talks to the API
npm test             # server tests, run against recorded real responses
npm run typecheck
npm run check:i18n   # lists screen text with no Bahasa Indonesia yet
npm run check:live   # real calls to every source (needs internet)
```

- `server/` is Fastify and TypeScript with Node's built-in SQLite. Each source has its own file in `server/src/sources/`, and its parser is tested against a response recorded from the real service in `server/test/fixtures/`.
- `web/` is React, Vite and MapLibre.
- Rules checklists are in `server/src/data/rules.ts`, with the date they were last checked.

Map data © OpenStreetMap contributors. Trade data © United Nations. Tariff data from the World Bank WITS and UNCTAD TRAINS.
