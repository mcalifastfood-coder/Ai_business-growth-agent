import test from "node:test";
import assert from "node:assert/strict";
import { validateProspectImport } from "../src/prospect-import.js";

const validRecord = {
  company: "Example Co",
  contactEmail: "Sales@Example.com",
  source: "Company website",
  sourceUrl: "https://example.com/contact",
  contactPermitted: false
};

test("normalizes imported prospect details and preserves provenance", () => {
  const [record] = validateProspectImport([validRecord]);
  assert.equal(record.company, "Example Co");
  assert.equal(record.contactEmail, "sales@example.com");
  assert.equal(record.source, "Company website");
  assert.equal(record.sourceUrl, "https://example.com/contact");
  assert.equal(record.contactPermitted, false);
  assert.equal(record.outreachAuthorized, false);
  assert.equal(record.reviewRequired, true);
});

test("requires explicit contact permission evidence", () => {
  assert.throws(
    () => validateProspectImport([{ ...validRecord, contactPermitted: undefined }]),
    /contactPermitted must be explicitly true or false/
  );
});

test("rejects invalid emails and non-HTTP provenance URLs", () => {
  assert.throws(
    () => validateProspectImport([{ ...validRecord, contactEmail: "not-an-email" }]),
    /valid email address/
  );
  assert.throws(
    () => validateProspectImport([{ ...validRecord, sourceUrl: "javascript:alert(1)" }]),
    /must use HTTP or HTTPS/
  );
});

test("rejects duplicate contacts within one import", () => {
  assert.throws(
    () => validateProspectImport([validRecord, { ...validRecord, company: "Another Co" }]),
    /duplicate contactEmail/
  );
});

test("rejects malformed records and oversized imports", () => {
  assert.throws(() => validateProspectImport({ ...validRecord }), /must be an array/);
  assert.throws(() => validateProspectImport([null]), /must be an object/);
  assert.throws(() => validateProspectImport(Array(501).fill(validRecord)), /limited to 500/);
});
