import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildVCard,
  formatPhone,
  leadSchema,
  leadsToCsv,
  parseBcRows,
  personalSchema,
  slugSchema,
  slugify,
  toPublicCard,
  uniqueSlug,
  type BusinessCard,
} from "./card-rules";

const SHEET = [
  ["BUSINESS CARD ORDERS"],
  ["Add each new order on the next empty row."],
  ["Last", "First", "Title", "Address", "City", "State", "Zip", "Cell Phone", "Email", "Ordered"],
  ["Doe", "Jane", "Project Admin", "100 Main St. Ste. 1", "Raleigh", "NC", "27609", "(919) 555-0100", "JaneDoe@Example.com", "46031"],
  ["", "", "", "", "", "", "", "", "", ""],
  ["Roe", "Sam", "Estimator", "100 Main St.", "Raleigh", "NC", "27609", "919.555.0101", "not-an-email", ""],
  ["Doe", "Jane", "Sr. Project Admin", "200 Oak Ave.", "Durham", "NC", "27701", "(919) 555-0100", "janedoe@example.com", "46100"],
  ["", "Lee", "PM", "", "", "", "", "", "lee@example.com", ""],
];

test("parseBcRows reads by header name and reports what it skipped", () => {
  const { cards, skipped } = parseBcRows(SHEET);
  assert.equal(cards.length, 1);
  assert.deepEqual(
    { ...cards[0], rowHash: "x" },
    {
      firstName: "Jane", lastName: "Doe", title: "Sr. Project Admin", address: "200 Oak Ave.", city: "Durham", state: "NC",
      zip: "27701", cell: "919-555-0100", email: "janedoe@example.com", ordered: "2026-03-19", sourceRow: 7, rowHash: "x",
    },
  );
  assert.deepEqual(skipped, [
    { row: 4, reason: "superseded by a later order for the same email" },
    { row: 6, reason: "missing or invalid email" },
    { row: 8, reason: "missing first or last name" },
  ]);
});

test("parseBcRows follows reordered columns and changes the hash when a row changes", () => {
  const reordered = [["Email", "First", "Last", "Cell"], ["a@b.co", "Al", "Bo", "9195550100"]];
  const first = parseBcRows(reordered).cards[0];
  assert.equal(first.email, "a@b.co");
  assert.equal(first.cell, "919-555-0100");
  const changed = parseBcRows([reordered[0], ["a@b.co", "Al", "Bo", "9195550199"]]).cards[0];
  assert.notEqual(first.rowHash, changed.rowHash);
  assert.throws(() => parseBcRows([["Name", "Phone"]]), /no header row/);
});

test("formatPhone leaves numbers it does not recognise alone", () => {
  assert.equal(formatPhone("+1 (919) 555-0100"), "919-555-0100");
  assert.equal(formatPhone("555-0100 x12"), "555-0100 x12");
});

test("slugs are URL-safe, accent-free and unique", () => {
  assert.equal(slugify("José", "O'Brien-Smith"), "jose-o-brien-smith");
  assert.equal(slugify("  ", "!!"), "card");
  assert.ok(slugSchema.safeParse(slugify("Mary Ann", "Van Der Berg")).success);
  assert.ok(!slugSchema.safeParse("../admin").success);
  const taken = new Set(["jane-doe", "jane-doe-2"]);
  assert.equal(uniqueSlug("jane-doe", taken), "jane-doe-3");
  assert.equal(uniqueSlug("sam-roe", taken), "sam-roe");
});

const card: BusinessCard = {
  id: "jane-doe", status: "active", firstName: "Jane", lastName: "Doe", title: "Project Admin; Estimating",
  address: "100 Main St., Ste. 1", city: "Raleigh", state: "NC", zip: "27609", cell: "919-555-0100", email: "janedoe@example.com",
  ordered: "2026-01-06", sourceRow: 4, rowHash: "h", views: 9, saves: 2, leads: 1, createdAtMs: 1, updatedAtMs: 2,
  photo: "data:image/jpeg;base64," + "A".repeat(400), linkedIn: "https://www.linkedin.com/in/janedoe", bio: "Line one\nLine two",
};

test("toPublicCard drops counters and sync bookkeeping", () => {
  const pub = toPublicCard(card) as Record<string, unknown>;
  for (const key of ["views", "saves", "leads", "rowHash", "sourceRow", "status", "ordered", "teamMemberId"]) {
    assert.ok(!(key in pub), key);
  }
  assert.equal(pub.company, "Adams Electric Company");
});

test("buildVCard escapes separators, folds long lines and embeds the photo", () => {
  const vcf = buildVCard(toPublicCard(card), "https://example.com/card/jane-doe");
  assert.ok(vcf.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n"));
  assert.ok(vcf.endsWith("END:VCARD\r\n"));
  assert.ok(vcf.includes("N:Doe;Jane;;;\r\n"));
  assert.ok(vcf.includes("TITLE:Project Admin\\; Estimating\r\n"));
  assert.ok(vcf.includes("ADR;TYPE=WORK:;;100 Main St.\\, Ste. 1;Raleigh;NC;27609;USA\r\n"));
  assert.ok(vcf.includes("NOTE:Line one\\nLine two\r\n"));
  assert.ok(vcf.includes("TEL;TYPE=CELL,VOICE:919-555-0100\r\n"));
  assert.ok(vcf.split("\r\n").every((line) => line.length <= 75), "no line over 75 characters");
  const unfolded = vcf.replace(/\r\n /g, "");
  assert.ok(unfolded.includes("PHOTO;ENCODING=b;TYPE=JPEG:" + "A".repeat(400) + "\r\n"));
  // A non-JPEG or malformed photo is left out, not passed through.
  assert.ok(!buildVCard({ ...toPublicCard(card), photo: "data:text/html;base64,AAAA" }, "u").includes("PHOTO"));
});

test("personalSchema only accepts safe links and a bounded JPEG", () => {
  assert.ok(personalSchema.safeParse({ linkedIn: "https://www.linkedin.com/in/x", bio: "Hi", links: [{ label: "Portfolio", url: "https://example.com/p" }] }).success);
  assert.ok(personalSchema.safeParse({ photo: "", linkedIn: "" }).success, "fields can be cleared");
  assert.ok(!personalSchema.safeParse({ linkedIn: "https://evil.example/linkedin.com/" }).success);
  assert.ok(!personalSchema.safeParse({ links: [{ label: "x", url: "javascript:alert(1)" }] }).success);
  assert.ok(!personalSchema.safeParse({ links: [{ label: "x", url: "http://example.com" }] }).success);
  assert.ok(!personalSchema.safeParse({ photo: "data:image/svg+xml;base64,AAAA" }).success);
  assert.ok(!personalSchema.safeParse({ photo: "data:image/jpeg;base64," + "A".repeat(400_000) }).success);
  assert.ok(!personalSchema.safeParse({ title: "CEO" }).success, "company fields are not editable");
});

test("leadSchema needs a name and one way to reach the person", () => {
  assert.ok(leadSchema.safeParse({ name: "Pat", email: "pat@example.com" }).success);
  assert.ok(leadSchema.safeParse({ name: "Pat", phone: "919-555-0100" }).success);
  assert.ok(!leadSchema.safeParse({ name: "Pat" }).success);
  assert.ok(!leadSchema.safeParse({ name: "Pat", phone: "12" }).success);
  assert.ok(!leadSchema.safeParse({ name: "", email: "pat@example.com" }).success);
  assert.ok(!leadSchema.safeParse({ name: "Pat", email: "pat@example.com", admin: true }).success);
});

test("leadsToCsv quotes cells and defuses spreadsheet formulas", () => {
  const csv = leadsToCsv([
    { id: "1", cardId: "c", ownerEmail: "o", name: '=HYPERLINK("http://x")', email: "a@b.co", phone: "+1 919", company: 'Acme, "Inc"', note: "", createdAtMs: Date.UTC(2026, 11, 24) },
  ]);
  const [header, row] = csv.trim().split("\r\n");
  assert.equal(header, "Name,Email,Phone,Company,Note,Date");
  assert.equal(row, `"'=HYPERLINK(""http://x"")","a@b.co","'+1 919","Acme, ""Inc""","","2026-12-24"`);
});
