# How this platform is supposed to work

This is the design record for the invoice platform. It is written so a person can read it without opening the code. When a decision, a stub, or an open question changes, update this file in the same change.

The sections through Open questions describe what is built. The target data model at the end is the agreed replacement. It is not built yet. Where they differ, the target model is the one to implement, and these earlier sections stay until that work lands.

The home page signs in with a Xaman address matched to an identity and opens one dashboard. Signup stores that same address on the identity and on the organisation. That address is the organisation's XRPL account. The server prepares transactions and checks signatures. It does not hold a key. A separate scanner stores new eligible invoices. A seller starts an auction, investors sign their own RLUSD bids, and the seller signs the winning batch. One MPT is created for the invoice before bidding starts. `npm run sell` submits that stored blob and settles the invoice only after both inner payments validate. `npm run snapshot` records the wallet's RLUSD and the RLUSD committed to signed bids. Repayment is not wired.

## Decisions

### Parties and onboarding

There are two parties and an admin. A company sells invoices. An investor funds them. Both can open a dashboard as soon as they submit an application. The application stays pending until an admin accepts it. An admin can also create a company or an investor directly, and that record starts accepted.

Know Your Business is shown for both parties and skipped. Open Finance and NF-e are shown for the company and skipped. No KYB provider is called.

A company application collects the legal name, a tax or registration number, the country of origin, industries, a business description, and the goods or services sold. The country is Brazil and the form does not offer another country. Industries come from the shared list and do not include a catch-all "any" choice. Goods and services come from one shared catalog: raw materials, finished goods, wholesale distribution, equipment, professional services, logistics services, maintenance and repair, construction services, agricultural products, food products, software and IT services, and other.

An investor application collects the legal name. KYB is shown and skipped.

While a company is pending, its dashboard does not scan or list invoices. It says the company is still in onboarding. After acceptance, the company dashboard and the invoice list read stored rows. A scanner process, separate from the ledger bot, polls every accepted and allowed company every 5 minutes. Pending and stopped companies are skipped. Tauri Agricola, profile `05525fac-1394-4a73-a502-6102d050045c`, is the only company with a source. The scanner inserts an invoice when it has received no payment, is due today or later, and is not already stored. The buyer name is stored as both the buyer name and the buyer tax id. The product is `agricultural products`. Eligibility is stored separately. A company with no saved filter keeps those invoices ineligible, so the matcher skips them and the company list still shows them. Invoices with any payment, and unsold invoices past their due date, stay stored and are left off the company list and off the matcher. Sold invoices stay on the company list. While an investor is pending, deposits and mandate buckets stay unavailable. Acceptance, or adding the investor directly, enqueues a job named `provision_investor_multisigs`. The ledger bot generates that investor's bot keys, funds the new accounts, and submits the signer list, deposit authorization, and RLUSD trust line. Deposits stay unavailable until that job has succeeded and multisig 1 exists. Buckets can be saved once the investor is accepted.

Admin can allow or stop new company applications and new investor applications separately. A stopped application form does not accept submissions. Admin can also allow or stop a company or an investor who already exists. A stopped party keeps its profile and can be viewed. A stopped company cannot submit invoices or continue an application. A stopped investor cannot deposit, create buckets, or submit again.

### Company profile and the invoice filter

The company stores the fields from the application, plus an application status of pending or accepted, an access status of allowed or stopped, and whether the record came from an application or from admin. The admin sets a risk range on the company. That range is what the company's invoices use until an invoice has its own current assessment.

The admin also sets a match filter: an allow-list of buyer tax ids, an allow-list of products, and an optional risk range. A blank customer list or product list does not restrict that dimension. When the filter risk range is set, the invoice's current range must lie entirely inside it. Saving a filter opts the company in. Until a filter is saved, every invoice for that company stays ineligible for matching. Ineligible invoices remain stored. Eligibility is recomputed when the company range, the filter, or an invoice assessment changes.

### Invoices

An invoice belongs to the selling company. It has an internal id and a document id, usually the NF-e id. The origin country is copied from the company. The currency is assigned by that country's rail. Brazil assigns BRL. The amount is what the buyer is charged in that currency. The product is the good or service on the invoice. A due date and installments are both optional. Installments are an ordered list of sequence, amount, and due date. The buyer can be linked to a directory row, and the invoice also stores the buyer name and tax id so a buyer who is not in the directory still has an identity. On insert, the company's industries and business description are copied onto the invoice.

The sale status is unsold or sold. The lifecycle runs from submitted, through checks, scoring, listing, offer, acceptance, reservation, NFT issue, payout, repayment, and settlement. It can also end declined, expired, or failed. Reserved cash is RLUSD committed to signed bids. Settled means both inner payments of the accepted batch have validated.

### Risk ranges

Every risk bound in the system is an integer from 0 to 10000, and the low bound is less than or equal to the high bound. That applies to the company range, the filter range, each assessment, and each bucket band. An assessment is a separate row from the invoice. Many rows can exist. Only one is current. Early rows are wide. Later rows replace them with a tighter range. A component breakdown is optional detail, not the stored score. Buckets keep their own band and are not stored as assessments.

### Bucket mandates and price

An investor bucket sets a risk range, industries, products, countries, and currencies. Risk, industry, and product combine in one of two ways.

And is subtractive. The invoice must pass every criterion the investor filled in. Its current risk range must lie inside the bucket range. If industries are selected, the invoice industry must be one of them. If products are selected, the invoice product must be one of them.

Or is additive. The invoice matches if it passes any filled-in criterion: inside the risk range, or a selected industry, or a selected product.

A blank industry list or product list is not a criterion. Country and currency are always gates, outside that and/or choice. The invoice origin country must be in the bucket's countries, and the invoice currency must be in the bucket's currencies. An empty country list or an empty currency list matches no invoices.

The current risk range is the invoice's own assessment, or the issuing company's admin range when it has none.

The bucket price is an APR. The discount is the face times the APR times the days divided by 365, rounded half-up to cents. Days are the days from the bid to the due date. RLUSD is the BRL proceeds times the Frankfurter BRL to USD rate locked when the investor signs, rounded half-up to cents. BRL figures are display only. Ranking uses the locked RLUSD amount, highest first, then the earlier signature, then the lower offer id. Every eligible active bucket is invited. There is no single winner and no random tie-break. A failed or expired sale keeps that investor out of a new round for that invoice until the cooldown ends. `FAILED_SALE_COOLDOWN_MINUTES` sets that cooldown and starts at 5 minutes.

Invoices with no due date, including invoices that only have installments, are stored and are not priced. The matcher skips them.

### Sale batch

The seller requests quotes. The seller's wallet signs the setup: one `TicketCreate` for a shared inner ticket plus an outer pool, one `MPTokenIssuanceCreate` with maximum amount `"1"`, `tfMPTCanLock`, and `tfMPTCanClawback`, and a seller RLUSD trust line only when that line is missing. The create uses an account sequence, not the shared inner ticket. The issuance id is that sequence plus the seller account. It is stored only after the create validates. Invitations are written only after those transactions validate. One invitation is sent per eligible bucket, as an in-app record. Ignore is stored per investor and invoice and applies to a later round.

A ticket hold is the only bid row written before a signature. Opening the wallet reserves one available outer ticket. Rejection or a ten-minute timeout releases that hold. Two prepares cannot take the same ticket. The investor signs an MPT holder authorization, when they do not already hold the issuance, and then signs the bid. The offer row is written only after that bid signature verifies. It stores the APR, the BRL discount, the BRL proceeds, the RLUSD amount, and the locked Frankfurter rate. The seller's auction length is 24 hours by default and can be set from 24 to 48.

The bid is one `tfAllOrNothing` batch. The outer batch uses that bid's outer ticket. The seller's inner payment sends one MPT and uses the shared inner ticket. The investor's inner payment sends the locked RLUSD. The same batch locks the MPT. A deposit preauthorization is included only when the account requires it. `LastLedgerSequence` is the auction deadline plus a short submission margin.

Before the seller is prompted, the investor's validated RLUSD balance, minus RLUSD already committed to other open signed offers, is compared with the bid. A shortfall skips that bid and does not submit it. The seller signs that exact batch. The sale order stores the signed blob only after the seller signature verifies. `npm run sell` submits that same blob. An unknown or retryable result submits it again. A confirmed inner failure marks that offer failed and the next signed bid can be accepted. The invoice buyer, sold price, and sold date are set only after both inner payments validate. The other offers are then lost. Pull asks the investor to sign a cancellation of their own inner sequence, marks that bid pulled, and does not spend the shared inner ticket. Decline and ignore are separate. Pulled and declined invitations count as responses. The deadline shows the round as expired. The seller signs one batch that releases the leftover tickets and destroys the invoice token. One leftover object is a single transaction. The round is marked expired after that transaction validates. A later round creates a new token and requires a new ticket pool and new signatures.

The auction path signs with the connected wallet. It does not load a seed. Repayment is not wired.

Exposure is one limit, either a flat USD amount or a percent of that investor's portfolio in USD. Each purchase adds the invoice's purchase amount in USD to the amount already used. If the next invoice would push the bucket over the limit, the matcher ignores that bucket for that invoice. The bucket stays active for a later invoice that still fits. Tenor and invoice size remain optional extra constraints.

### The organisation wallet

Each organisation has one XRPL account: the classic address stored on `organisations.xrpl_address`. Signup copies it from the connected Xaman wallet onto the new identity and the new organisation. The connected identity address must equal that account before a transaction is signed. There is no organisation multisig, no governance account, no platform issuer, no repayment account, and no bot seed. Ripple's RLUSD issuer address stays. It is the public token issuer.

The seller's wallet creates the invoice MPT. The investor's wallet pays RLUSD and receives the MPT. Both sign with their own keys. A bid is still a seller-owned batch. The investor's batch signer is a direct signature on their own account.

Reserved cash is the sum of `rlusd_amount` on that organisation's `invoice_offers` rows with status `signed`. Available cash is the RLUSD on the organisation wallet minus that sum, and it does not go below zero. A later reading can replace the reserved figure with RLUSD locked in XRPL offers. Repayment is not designed yet. Later automation would require the user to give that organisation's private key to a TEE.

### Country rails

Sale perfection, company payment, and repayment are chosen from the invoice's origin country. Brazil is registered and assigns BRL. Each rail assigns the currency, perfects the sale, pays the company, and collects repayment. A new country is a new rail, not a change to matching or to the ledger job types. Invoices, payouts, and ledger jobs store the country code and a method name. Extra rail data goes in an attributes object. Brazil-specific fields are not required columns.

### Admin screens

Admin is a separate area. It is not linked from the landing page. Admin signs in with Supabase Auth. The admin user is created once from `ADMIN_EMAIL` and `ADMIN_PASSWORD` on the server. There is no public admin signup, and there is no shared in-memory store.

From a company or investor profile, admin can open the same screens that party sees. That view is read-only. Accept, sell, deposit, withdraw, bucket edit, and other actions are unavailable.

Admin has one list of every invoice and its lifecycle status. Tokenised invoices show the NFT from mint, through the holder, to burn.

Admin has one page for the risk engine, matcher, ledger bot, payouts, the country rail, and the funder, plus every bot wallet. Each service shows uptime from its heartbeat. Each bot wallet shows remaining XRP and XRP spent on network fees. Admin can fund a wallet by hand. The funder does the same when a wallet falls below its threshold, once that process is running. This slice shows the page and the stored fields.

The payout page stays an empty state and does not send money. Platform multisig, bot, and ledger-job tables are dropped.

## What is live

The home page asks the visitor to connect with Xaman. The server looks up `identities.xrpl_address`. One match sets the `portal-user` cookie and opens `/dashboard`. That page shows the organisation's portfolio in RLUSD: available cash, reserved cash, bought invoices, reserved invoices, and available invoices, with a split bar and separate cash and invoice totals. Under those cards, Active auctions is selected and loaded with the page. History and Stats load the first time each one is opened, and every section refreshes that copy the next time it is opened. Mandates and Portfolio are included when the organisation invests. Portfolio lists the invoices that organisation bought, with unpaid ones under Outstanding and repaid ones under Repaid. Invoices is included when it sells. The seller and investor auction pages open for that signed-in organisation when it has the matching role, and still open from the demo role cookie when it does not. No match opens `/signup`, which creates an identity, an organisation, and both roles from the connected address. More than one identity with the same address stays on the home page with an error. The cookie stores that identity id. The address is the one the Xaman adapter reports, and the server does not check a signature. Investor and seller pages still sign in by choosing a demo user. Company onboarding writes a pending company. Investor onboarding writes a pending investor and that investor's own XRPL address. Admin can accept either party, stop or allow access, set the company risk range, add a company or investor directly, and open or close new applications. Buckets are created, edited, paused, and deleted in the database for the signed-in investor.

A signed-in investor can open Market and filter by country, industry, invoice currency, company, and risk score. Every option in those lists starts selected. Turning one off stays off. Each list is a dropdown with select all, deselect all, and select only. The company dropdown searches by legal name or company id and lists every organisation that is not only an investor, including one that both invests and sells. Each list matches any option still on, and a row must pass every list. Invoice totals use the seller's country and industries, the invoice's currency and score, and a selected company as seller or obligor. The risk range starts at 0–10000. Each bucket feature toggle, starting with Insured and Seller Buy-Back, starts on Any. Has requires the bucket's toggle to be Has, Has not requires it to be Has not, and every toggle applies. Any ignores that toggle. Active buckets that overlap the region, industry, currency, and risk filters, and that pass every toggle, contribute their APR and remaining USD capacity, without listing each bucket or a bucket count. Create bucket opens the same three choices, already set from the page, so the investor enters the APR and exposure limit. A bucket stores Has and Has not. Any is not stored. The average and median APR are weighted by each bucket's remaining capacity. A company page shows that organisation's profile and separate seller and obligor invoice analytics, including products from invoice lines. The page does not store due diligence documents or credit ratings.

The invoice scanner is `npm run scan`. It reads `TAURI_API_KEY` from the repo-root environment, or from `apps/web/.env` when the root file does not set it, and POSTs `https://app.tauriagricola.com.br/api/relatorios/get-resumo`. The seller invoice page does not call that API. It lists stored rows. NF-e lookup is not running.

The seller requests quotes from the invoice list. The auction screen shows the countdown, the eligible count, the response count, and the best RLUSD bid. Accept opens the seller wallet for that batch. The investor market lists one row per invitation, named with its bucket. Sign bid, cancel, decline, and ignore are on that bid. The rate is locked on the offer at investor sign time and is not read again. `npm run sell` retries the stored blob and does not sign with a bot. A failed or expired order does not clear the issuance id. The same organisation stays out for `FAILED_SALE_COOLDOWN_MINUTES`, starting at 5 minutes. Admin Sales lists every sale order, including accepting and unknown.

## What still refuses

The accepted-invoice sale is the seller-signed auction batch from `npm run sell`. Repayment is not wired. Builders for unsigned payments, mints, and burns do not hold seeds.

Sold, portfolio, connections, risk, and payout screens stay routed and render an empty state. The company dashboard, the admin view of that company, and the invoice list show stored invoices that are still open, and invoices that are already sold. There are no demo companies, investors, invoices, or balances. NF-e lookup, Open Finance, a KYB provider, scoring, NFT mint and burn, sale perfection, Ripple Payments, PIX, and repayment collection are not running. Payouts do not send money. The funder records a threshold and does not send XRP on its own.

## Open questions

These are not decided in this slice.

### BRL, USD, and RLUSD

Invoice amounts are in the invoice currency. Bucket exposure is in USD. Investor funds move as RLUSD. The bid locks the Frankfurter BRL to USD rate at investor sign time. No party is assigned a later conversion difference. Repayment collection beyond the existing bot batch is still undecided.

### Failed steps, refunds, and repayment gaps

A failed bid does not mark the invoice sold and does not clear its issuance id. The batch itself is all or nothing. Partial repayment, short pay, and default are still undecided. Invoices with no due date stay unpriced. What to do with them is undecided, so they are not invited.

### XRPL constraints

Accounts that hold RLUSD need a trust line to the RLUSD issuer. The organisation wallet pays its own XRP reserve and fees. The same wallet's sequence is shared with the owner's other transactions.

## Target data model

This is the model to build toward. The live schema still has separate company, investor, and buyer tables, a risk range, and a bucket criteria mode. The replacement tables are added beside those. Live `invoices`, `buckets`, and `portfolio_snapshots` keep their names, so the replacement copies are `organisation_invoices`, `organisation_buckets`, and `organisation_portfolio_snapshots`. Platform multisig and bot tables are gone.

### Organisations

Seller, obligor, and investor are the same kind of row. An organisation can be an obligor because it appears on an invoice, and later be linked to a login and act as a seller or an investor. Admin is a login with no organisation.

The row has an internal id, a legal name, a company id, a country, and a description. The company id is the external registration number, a CNPJ in Brazil. Uniqueness is country plus company id. Onboarding looks up that company id. If the organisation is missing, it is created and the new identity is linked. If it already exists, the identity is linked to that row and the person edits it. A second organisation is not created. Anyone who later signs up with the same company id can edit the same row. Proof that they control the company comes later.

The description stays on the organisation. It is not copied onto an invoice.

Industries come from one shared list. A person picks up to three for their organisation, or types a new name. A new name is saved into that same list and linked, so the next person can pick it. The list itself has no cap. Matching reads the seller organisation's industries. They are not copied onto the invoice.

Currencies are their own rows: the organisation, the currency code, and a use of `invoices` or `funding`. The same code can appear once per use. A company that sells and invests has BRL with use `invoices` and RLUSD with use `funding`. The invoice still stores the currency of that document. For a Brazilian seller that is BRL. Buckets match the invoice currency. Deposits and repayments on the ledger use the funding currency, RLUSD.

Payment methods are their own rows: the organisation, a method (`pix`, `iban`, `xrpl`, `paypal`, and later ones), and the identifier. A seller's disbursement uses their PIX row. A user's own XRPL address lives on the identity, for a seller or an investor. A blank address on the user form clears it. An obligor does not need a payment method. An incoming repayment joins the invoice through a charge reference stored on that invoice. The payer's company id on the payment is the check that it came from the obligor.

The least an organisation needs, when a seller adds one from an invoice, is a legal name and a company id. Country stays Brazil. Industries, description, payment methods, and a login stay empty.

### Identity and membership

An identity has its own id, a login label, a username, and an optional XRPL address. The username is only the label shown in the interface. `auth_user_id` is optional and is the only link to Supabase Auth. A sandbox identity leaves that auth id empty, so no auth user is created and no email is sent. A later real signup can set that id. The XRPL address can be set for any user.

Membership links an identity to an organisation. One identity links to one organisation. Several identities can link to the same organisation. `membership_roles` records `seller` or `investor` on that membership. An obligor created from an invoice has an organisation and no identity until someone signs up.

### One wallet

Each organisation stores one classic address on `organisations.xrpl_address`. Signup sets it from the connected wallet. The same address is stored on the identity. Signing requires those two addresses to match. There is no multisig table, no bot table, and no stored seed.

### Portfolio snapshots

Available RLUSD is the balance on the organisation wallet minus the RLUSD on signed bids. Reserved RLUSD is that signed-bid sum. An organisation with no address shows zero available cash. Signed bids still count as reserved.

`npm run snapshot` runs every 5 minutes. For each organisation with a classic address, it reads that wallet's RLUSD and the signed bids, and the unpaid remainder of invoices that organisation bought, converted to RLUSD. It inserts one snapshot: available, reserved, outstanding, and the portfolio as the sum of those three. The investor page writes the same row when that organisation's latest snapshot is older than 5 minutes. The portfolio chart and a bucket's percent-of-portfolio limit use these rows. Invoice face amounts stay in the invoice currency and do not enter the total until that conversion.

The sandbox can still record a balance by hand. That inserts one snapshot and does not submit anything to XRPL. The next reading overwrites available and reserved from the wallet and the signed bids.

### Invoices

An invoice has its database id and a required document id. In Brazil the document id is the NF-e id, and it is unique.

The seller organisation and the obligor organisation are required. The buyer is the investor organisation that bought the receivable, and it stays empty until the invoice is sold. Face value, currency, origination date, and due date are required. The currency covers the face value, the sold price, and the repayment. Repayment amount is required and starts at 0. Repaid is required and starts false. It becomes true once the repayment amount reaches the face value, including a payment that goes past the face. The repaid date is set on the day it first reaches the face, and stays empty until then. Sold price, sold date, and buyer are set together when it sells, and stay empty until then. The sold price is what the buyer pays, in the invoice currency: the face minus the discount. The obligor owes the face, not the sold price. The RLUSD the investor pays in the sale batch is the sold price converted to RLUSD. The invoice stores the MPT issuance id after the seller's create validates. That id is not a classic address. A failed bid does not clear it. A later round reuses it while its outstanding amount is zero.

Each invoice has at least one line. Product, amount, and unit are required on every line. The product is the string from the NF-e, or from whatever document that country uses. It can be anything: 10 tons, 20 units, 50 hours. It is not chosen from a catalog, and buckets do not filter on it.

The seller can save an invoice whose obligor is not in the system yet. It can be offered only after that obligor organisation exists. The document's tax id is the check. When an organisation already has that company id, the invoice is linked to it. The name on the document does not have to match the stored legal name. When no organisation has that tax id, the offer stays blocked until the seller adds a legal name and a tax id. Those can be prefilled from the XML. Saving creates the organisation and links the invoice.

### Risk scores

A current score is stored on the organisation and on the invoice. It is an integer from 0 to 10000. A higher number is riskier. The app and the matcher only read the stored values.

Each organisation also stores a baseline. A new organisation's baseline and score start at 10000. Setting a score by hand on the risk page writes that number to both the baseline and the current score.

The risk page keeps the weights in `risk_parameters`. The mix starts at 80 for the obligor and 20 for the seller. Repayment history closes a percent of the gap between the baseline and a floor. The seller step starts at 10 percent and the obligor step starts at 0. The floor starts at 0. Those weights can be changed before a run. Open Finance and insurance, when they exist, are further inputs to that same organisation score.

A run saves the weights, then sets each organisation's score to the floor plus the gap from the baseline, multiplied by the remaining fraction after each repaid invoice. One seller repayment at 10 percent takes a baseline of 10000 down to 9000. The next takes it to 8100. The same count always produces the same score, because the run starts from the baseline. The result is clamped to 0–10000.

An invoice score is the obligor score times the obligor weight, plus the seller score times the seller weight, divided by the sum of the weights. The run writes that score on every invoice, including repaid ones. A new sandbox invoice uses the same mix from the current organisation scores. If the two mix weights sum to 0, the run writes nothing.

### Buckets

A bucket is one investor organisation's mandate. An organisation can have several. It stores the organisation, a name, a status of `active` or `paused`, a risk band, a minimum and maximum face value, an optional tenor band in days from the offer to the due date, industries, countries, currencies, an APR, and an exposure limit. Exposure is either a flat USD amount or a percent of that investor's RLUSD portfolio, converted when the limit is checked. Exposure used is the USD already committed. There is no product list and no and/or switch.

Feature toggles are their own list, so a new one is a new row and not a new column. The list starts with Insured and Seller Buy-Back. A second table records which toggles a bucket sets to Has or Has not. A bucket with no row for a toggle leaves that toggle on Any. These are flags for later features. They are not match categories until the invoice carries the corresponding fact.

Every category the investor sets is required at once. A different combination is a new bucket. Inside a multiselect, any one value is enough. A multiselect with nothing selected is not a filter. Risk and face value are always set, so those always apply. The invoice score must sit inside the band. The face must sit between the minimum and the maximum, in the invoice currency. The days from the offer to the due date must sit inside the tenor band when one is set. The seller must share one selected industry. The invoice country must be one of the selected countries. The invoice currency must be one of the selected currencies.

A new seller and obligor both start at 10000, so their invoice only matches a bucket whose band includes 10000. The price is the face times the APR times the days divided by 365, in integer cents. Every eligible bucket is invited. The auction ranks signed RLUSD bids.
