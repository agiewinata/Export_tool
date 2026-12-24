# Muara security report

**Date:** 24 December 2026
**What was tested:** Muara itself, the server and the web app in this repository, running on a test computer with an empty database.
**What was not tested:** the outside services Muara gets its data from (UN Comtrade, World Bank, OpenStreetMap, Terminal49, ACRA and the rest). Those belong to other people, so no attacks were sent to them. During the test, Muara's connection to them was switched off.

## The short version

I attacked a copy of Muara the way someone who wants your data, or wants to cause damage, would. I found **10 weak spots** and **2 add-on libraries with known security problems**. All of them are fixed, and each fix has an automatic test that repeats the attack, so a later change can't quietly open the hole again.

One thing only you can finish: **HTTPS**. Muara can now use HTTPS, but it needs a certificate, which comes from wherever you put it online. The section "What is left for you" explains it.

## How bad each problem was

- **Serious:** someone could get into your data, change it, or cost you money.
- **Medium:** an attack needs extra luck or a second mistake, or it only wastes your time and disk.
- **Low:** an extra layer of protection was missing.

## What I found and what changed

### 1. Anyone could guess the password as fast as they liked (serious)

**The attack:** I sent 200 wrong passwords, one after another. All 200 were checked, with no slowdown. A guessing program could try thousands of common passwords an hour.

**The fix:** after 10 wrong passwords from one address in 15 minutes, Muara stops checking passwords from that address for 15 minutes, even the right one. The password is also compared in a way that takes the same time whatever is typed, so its length can't be worked out by timing. Muara now refuses to start with a password shorter than 10 characters.

**Proof:** `server/test/security.test.ts` ("locks out an address after 10 wrong guesses"). In the repeat attack, 190 of the 200 guesses were refused.

### 2. A web page could reach a Muara running on your own computer (serious)

**The attack:** this is called DNS rebinding. A page on a bad website makes your browser talk to `127.0.0.1:8080` under the bad site's own name. Without a password, it could read your shipments, deals and buyers, and change them. I sent requests with a made-up site name, and Muara answered them all.

**The fix:** Muara now only answers to `localhost`, IP addresses, and names you list in `ALLOWED_HOSTS`. Anything else gets "this address is not one Muara answers to". Without a password, Muara also listens only on your own computer now, not your whole Wi-Fi.

**Proof:** "only answers to localhost and IP addresses" in the tests. In the repeat attack, the made-up name got refused (421) and the real address still worked.

### 3. Other websites could send changes to Muara (medium)

**The attack:** this is called cross-site request forgery. While you are signed in to Muara, a page on another website quietly sends "delete this deal" or "add this shipment" to it. Your browser stops most of these, but not all of them.

**The fix:** every change (adding, editing, deleting) is now refused unless it comes from Muara's own pages.

**Proof:** "refuses changes sent from another site" in the tests.

### 4. Browser protection was switched off (medium)

**The attack:** Muara sent none of the standard instructions that tell a browser how to protect a page. Without them, any script that got onto a page could run and send your data anywhere, and another website could show Muara inside its own page to trick you into clicking.

**The fix:** every page now carries a strict security policy: only Muara's own code may run, the map tiles are the only outside source, and no other site may show Muara inside its page. The other standard protections are on too.

**Proof:** "sends them on every answer" in the tests. I also opened every screen in a real browser with the policy on: nothing was blocked and the map still draws.

### 5. Stored scripts (checked, was safe)

**The attack:** I saved text made to run as code (`<img onerror=…>`, `<script>`, `<svg onload=…>`) in every field: buyers, deal notes, shipment names, suppliers, your company details and the buyer check. Then I opened every screen and the printed papers in a real browser, watching for anything that ran.

**The result:** nothing ran. React shows saved text as text. With the policy from point 4, even a future mistake would be blocked.

### 6. Made-up product, port and country codes were saved (medium)

**The attack:** I saved shipments with ports such as `"><b>` and products such as `<svg/onload=1>`. Muara saved them, and they went on to the map, the papers and phone alerts.

**The fix:** products, ports, countries, Incoterms, carrier codes and tracking numbers must now be one of Muara's own values or match the right pattern. Checklist items also must look like a checklist item.

**Proof:** "refuses made-up ports, products and countries" in the tests.

### 7. Error messages (checked, now tighter)

**The result:** no error showed internal details in the test. To be sure it stays that way, any unexpected server error now shows a plain "something went wrong" message, and the details go only to the server log.

**Proof:** "does not show the inside of the server" in the tests.

### 8. Reading files outside the app (checked, was safe)

I asked for files such as `../../.env` and `/etc/passwd` in five different ways. Nothing outside the app's own files was shown.

### 9. Prototype pollution (checked, was safe)

I sent `__proto__` and `constructor` fields to try to change how the server works. They were ignored.

### 10. Filling the disk (medium)

**The attack:** I added 6,000 supplier records in a few seconds. All were saved. A script could keep going until the disk was full.

**The fix:** at most 600 changes per address every 10 minutes, and at most 20,000 rows in each list.

**Proof:** in the repeat attack, 594 of the 6,000 were saved before Muara asked it to wait.

### 11. Running up costs and spamming your phone (serious)

**The attack:** I pressed "check all sources" 30 times and "send a test message" 30 times. All were done. Each source check calls about 15 outside services, which can get Muara blocked by them or use up a paid allowance. Each test message is a real Telegram or WhatsApp message to you, and WhatsApp charges for each one.

**The fix:** each costly action has its own limit: source checks 4 times, test messages 3 times, alert checks 10 times, tracking refresh 20 times, buyer checks 30 times and buyer searches 120 times, each per 10 minutes.

**Proof:** "lets the test message be sent 3 times in 10 minutes, then waits" in the tests. In the repeat attack, 4 of 30 source checks and 3 of 30 messages went through.

### 12. Very large requests (checked, was safe)

A 2 MB request was refused with "too large".

### 13. The password crosses the network without encryption (serious until you add HTTPS)

**The attack:** Muara speaks plain HTTP. On shared Wi-Fi, such as a café or campus, anyone can read the password as it travels.

**The fix:** Muara can now use HTTPS. Set `TLS_CERT` and `TLS_KEY` in `.env`, or run it behind a service that adds HTTPS (see below) and set `TRUST_PROXY=1`. Once it is reached over HTTPS, it tells the browser to never use plain HTTP for it again. When Muara is open to the network over plain HTTP, it prints a warning when it starts.

**Proof:** I started it with a test certificate: HTTPS worked, and plain HTTP to that port was refused.

### 14. Other websites reading Muara's answers (checked, was safe)

Muara doesn't tell browsers that other sites may read its answers, so they can't.

### Other changes found while reading the code

- **The server listened on every network even without a password.** It now listens only on your own computer unless a password is set, and refuses to start open to the network without one.
- **Docker ran Muara as the all-powerful root user.** It now runs as an ordinary user, so a break-in can't take over the whole container.
- **The ship's direction from the tracking service went straight into the map's code.** It is now turned into a plain number first, so odd tracking data can't add code to the page.
- **Buyer lists downloaded as CSV could carry spreadsheet formulas.** A cell such as `=HYPERLINK(...)` would run when opened in Excel or Google Sheets. Cells that start with `=`, `+`, `-` or `@` now get a `'` in front, so they open as plain text.
- **Links from outside data could be `javascript:` links.** Links now only open web, email and phone addresses. Anything else shows as plain text.

### Add-on libraries

Running `npm audit` found known problems in three libraries Muara uses:

- **@fastify/static** (serves the app's files), high risk. Updated to 11.0.0.
- **zod** (checks what is typed into forms), high risk. Updated to 4.6.7.
- **vitest** (runs the tests, never part of the running app), critical. Updated to 5.1.2.

`npm audit` now finds 0 problems.

The newer zod fills in default values for fields left out of a change, which would have wiped them when saving an edit, such as marking a payment paid. I caught this with the browser tests and fixed it, and a test now checks that a change keeps the fields that weren't sent.

## Second test: the three newest features (24 December 2026, evening)

After supplier prices, busiest months and the Singapore traders list were added, I attacked those three the same way, on a test copy only. This time the test copy's outside sources were replaced with fakes that send poisoned data: code hidden in company names, a 5,000-letter street name, prices such as "Infinity", and a switch that makes every source fail. The real UN Comtrade and data.gov.sg were never attacked.

### 15. Code hidden in data from the sources (checked, was safe)

**The attack:** company names, addresses and activities from the register, and country codes from UN Comtrade, carried `<img onerror=…>` and `<script>`. I opened Demand and the Singapore traders list in a real browser and watched for anything running.

**The result:** nothing ran. The text shows as plain text, and the security policy from point 4 had nothing to block.

### 16. Huge or broken records from the register (medium)

**The attack:** a record with a 5,000-letter street name, a made-up date, a company number full of code, and 3,000 records in one answer.

**The fix:** every field is cut to a sensible length, dates and company numbers must look like real ones or are dropped, and Muara keeps at most 5,000 companies per product.

**Proof:** "keeps register entries to a sensible size and count" in `server/test/round3.test.ts`.

### 17. Nonsense numbers from UN Comtrade (low)

**The attack:** values such as "abc", minus numbers, "Infinity" and impossibly large amounts.

**The fix:** any figure that isn't an ordinary, sensible amount is dropped before it reaches a chart or a price.

**Proof:** "ignores numbers from outside that make no sense" in the tests. In the repeat attack, all 30 prices shown were ordinary numbers.

### 18. Hammering the sources while they are down (medium)

**The attack:** with every source failing, I asked for Demand, the busiest months and the traders list every 1.5 seconds for 30 seconds. Before the fix, each request started a new round. The traders list alone would have kept asking data.gov.sg for about 27 minutes, with up to 5 tries for each of its 27 parts. Demand would have made about 180 calls. Services that are hammered like this can block your address.

**The fix:** after a round with failures, Muara waits 10 minutes before asking again. Within a round, it stops early: after 3 register parts fail in a row, after 2 Demand countries fail in a row, or after 3 failed months with none working.

**Proof:** "does not ask again every few seconds while a source is failing", "stops after three parts fail in a row" and "stops after a few failed calls" in the tests. In the repeat attack, a whole failed round came to 9 calls for Demand, 9 for the register and 12 for the monthly figures, then nothing more.

### 19. A flood of requests (checked, was safe)

300 requests at once for the busiest months and the traders list led to 51 calls to the outside services, one for each month and each part of the register, and no more.

### 20. Odd product names and other websites (checked, was safe)

Names such as `__proto__`, `../../etc/passwd` and a 10,000-letter name got a plain "not found" or "not valid" answer. The new lists keep the protections from points 2, 3 and 14: a forged address is refused, and other websites can't read the answers.

## Round 5: adding your own products (December 2026)

Adding products brings new things people can type (a name, buyer words, notes, an HS code search) and a new outside list (the UN's HS 2022 code list). I attacked them on a local test copy whose outside sources were replaced by hostile fakes. Nothing was sent to the real outside services. Four weak spots turned up and are fixed.

### 21. Made-up codes in a bad download (fixed)

**The attack:** a code list that had extra rows added: a second copy of a real code with script in its text, codes that don't belong to any heading, and a 200,000-letter description.

**What happened:** a second copy of code 999999 with script in its text was offered in the search. The browser showed it as text, so nothing ran, but a made-up code could have been picked.

**The fix:** each code is kept once, a six-digit code only counts when its four-digit heading and two-digit chapter are in the list too, and chapter 99 ("commodities not specified") is never offered, since no one can export under it. A list with fewer than 4,000 codes is refused. Descriptions are cut to 400 letters.

### 22. Bare numbers as buyer words (fixed)

Buyer words like `x{1,9999}` were cleaned down to `9999`, which then went into the OpenStreetMap and Singapore register searches as a word. It was harmless, but useless. A buyer word now needs at least one letter, and the words are cleaned again each time they are read back from the database.

### 23. Programmer wording for a bad body (fixed)

A body with `__proto__` in it was refused, which is right, but with Fastify's wording "Body is not valid JSON but content-type is set to 'application/json'". It now says "Muara could not read what was sent. Reload the page and try again." in English or Bahasa Indonesia.

### 24. Breaking out of the outside searches (checked, was safe)

Names with quotes, brackets or pattern signs such as `Kopi"];out;node(1);out;("` and `(.*)(.*)` are refused. Buyer words are cut to letters and digits before they reach OpenStreetMap or the Singapore register, so only plain words like `rotan|rattan|kursi` were ever sent.

### 25. Script in the name, notes and code list (checked, was safe)

A name with `<img onerror>` is refused. Notes with `<script>` and a code description with script in it were shown in a real browser as plain text, and nothing ran.

### 26. Guessing product addresses (checked, was safe)

Paths like `..%2f..%2fapi%2fmeta`, `__proto__`, a built-in product's id and ids of the wrong length got "not valid" or "not found". Built-in products can't be changed or deleted.

### 27. Sneaked fields and prototype keys (checked, was safe)

A body that sets its own `id`, `custom`, `ssic`, buyer search or label is saved with Muara's own id and those fields are ignored. Bodies with `__proto__` or `constructor.prototype` are refused.

### 28. Floods and size (checked, was safe)

A 3 MB body is refused. Notes over 1,000 letters and more than 6 buyer words are refused. Saving products is limited to 30 every 10 minutes, code searches to 200, and a made-up `X-Forwarded-For` address doesn't reset the limit. Each copy of Muara keeps at most 50 products of your own.

### 29. Deleting a product that is in use, and other websites (checked, was safe)

Deleting a product that a deal, supplier or shipment uses is refused until those move. Saving or deleting from another website is refused, and so is a code that isn't in the HS list. With `APP_PASSWORD` set, every product address asks for the password.

### 30. Slow patterns in the code search (checked, was safe)

Searches like `(a+)+$`, 80 letters, hidden right-to-left marks and fancy Unicode letters all answered in 22 ms together. 81 letters or more is refused.

## What is left for you

1. **Set a strong `APP_PASSWORD` before anyone else can reach Muara.** At least 10 characters. Four unrelated words, like `mango harbour violet tractor`, are strong and easy to type on a phone.
2. **Add HTTPS once it is online.** Two free ways:
   - **Cloudflare Tunnel:** gives Muara a web address with HTTPS without opening your router. Set `TRUST_PROXY=1` and add the address to `ALLOWED_HOSTS`.
   - **Caddy:** a small web server that gets a free certificate by itself. Point it at `localhost:8080`, then set `TRUST_PROXY=1` and `ALLOWED_HOSTS`.
   If you already have a certificate, set `TLS_CERT` and `TLS_KEY` instead.
3. **Keep the `.env` file private.** It holds your password and keys. It is already left out of Git.
4. **Update now and then** with `git pull`, and run `npm audit` to see if any library has a new problem.

## How to repeat the tests

```bash
npm test                 # runs every test, including server/test/security.test.ts
npm audit                # checks the add-on libraries for known problems
```

## Settings added

| Setting | What it does |
| --- | --- |
| `APP_PASSWORD` | Now must be at least 10 characters |
| `HOST` | Where Muara listens. Empty means only this computer without a password, every network with one |
| `ALLOWED_HOSTS` | Site names Muara answers to besides localhost and IP addresses, such as `muara.example.com` |
| `ALLOW_NO_PASSWORD` | Set to `1` only if you really want Muara open to a network without a password |
| `TLS_CERT`, `TLS_KEY` | Certificate files for HTTPS |
| `TRUST_PROXY` | Set to `1` when Caddy, nginx or Cloudflare Tunnel sits in front of Muara |
