# Digital business cards

Every person on the **BC** tab of the 2026 NEW HIRES workbook gets a digital
business card at `/card/{first-last}`. HR keeps controlling who has a card and
what it says, the same way they control printed card orders today.

## How it works

- **Roster:** the scheduled new-hire sync (`/api/cron/new-hire-sync`) also reads
  the BC tab. A row with a first name, last name and email makes a card. A later
  row for the same email replaces the earlier one. A row that disappears switches
  the card off; the link then shows "not found". An admin can run the sync on
  demand from Portal > Admin > Business Cards.
- **Company fields are locked:** name, title, office address, cell and email
  come from the sheet and are overwritten on every sync.
- **Employee fields:** photo, LinkedIn, a short bio and up to four links, edited
  at Portal > My Business Card. A sync never touches them.
- **Sharing:** QR code (on screen or as a PNG for print), link, the phone's
  share sheet, an email-signature block for Outlook, and any NFC tag written
  with the link.
- **Save contact:** a vCard 3.0 download with the photo, which iOS, Android
  and Outlook import without an app.
- **Exchange contact:** a form on the card. What a visitor sends goes only to
  that employee (list, CSV export, delete) and is emailed to them. Admins see
  the count, never the contacts.
- **Counters:** views, contact saves and contacts received, per card and in
  total.

## Compared with Blinq, Popl, Dot and QR1

| Feature | Here |
|---|---|
| Card page, QR, link, save to contacts | Yes |
| NFC | Any tag written with the link; no Adams-branded hardware |
| Lead capture, export | Yes, private to the employee |
| Central control, locked branding | Yes, driven by the BC tab |
| Directory sync | From the workbook, not Entra ID |
| Email signature | Yes |
| Analytics | Totals only; no charts, locations or devices |
| Apple / Google Wallet pass | No (needs Apple and Google issuer accounts) |
| CRM sync (Salesforce, HubSpot) | No |
| Paper card / badge scanner, AI enrichment | No |
| Native app, offline sharing, Apple Watch | No; it is a web page |
| Multiple cards per person, custom templates | No |

## Code

- Rules (pure, tested): `lib/business-cards/card-rules.ts`
- Storage and sync: `lib/business-cards/store.ts`
- Public: `app/card/[slug]`, `app/api/public/card/[slug]` (`vcard`, `view`, `lead`)
- Employee: `app/(portal)/portal/my-card`, `app/api/me/business-card`
- Admin: `app/(portal)/portal/admin/business-cards`, `app/api/admin/business-cards`

Tests: `npx -y tsx --test lib/business-cards/card-rules.test.ts`

## Setup

- `NEW_HIRES_SHARE_URL` and the Graph app credentials already used by the
  new-hire sync.
- `NEXT_PUBLIC_APP_URL` should be the public site address, so QR codes and
  vCards carry the right link.
- Lead notification emails use the same SMTP account as other platform mail.
