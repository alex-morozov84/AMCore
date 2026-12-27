-- Isolated example tables. Use product migrations and existing access rules in a fork.
CREATE SCHEMA photo_demo;
CREATE TABLE photo_demo.account (
  owner text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT true,
  transfer boolean NOT NULL DEFAULT false,
  daily integer NOT NULL CHECK (daily > 0),
  resume_at timestamptz NOT NULL DEFAULT '-infinity'
);
-- The immutable ready-copy manifest lives under the same lock as its item.
-- Every edit (including attachment changes) increments revision. Never recycle IDs.
CREATE TABLE photo_demo.item (
  id text PRIMARY KEY,
  owner text NOT NULL REFERENCES photo_demo.account,
  copies jsonb NOT NULL,
  revision integer NOT NULL DEFAULT 0,
  generation integer NOT NULL DEFAULT 0,
  year integer
);
-- Deliberately independent of item lifetime. A deleted item cannot erase admission.
CREATE TABLE photo_demo.analysis (
  id text PRIMARY KEY,
  owner text NOT NULL REFERENCES photo_demo.account,
  item text NOT NULL,
  request text NOT NULL,
  generation integer NOT NULL,
  revision integer NOT NULL,
  photos jsonb NOT NULL,
  profile integer NOT NULL DEFAULT 1,
  execution jsonb NOT NULL,
  deadline timestamptz NOT NULL DEFAULT clock_timestamp() + interval '2 minutes',
  reads integer NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'queued'
    CHECK (state IN ('queued','sent','unknown','cancelled','rejected','draft','confirmed')),
  cancelled boolean NOT NULL DEFAULT false,
  admitted timestamptz,
  ledger text UNIQUE,
  suggestion integer,
  confirmation text,
  chosen integer,
  UNIQUE (owner, request),
  UNIQUE (item, generation)
);
CREATE INDEX ON photo_demo.analysis (owner, admitted);
CREATE INDEX ON photo_demo.analysis (deadline) WHERE state IN ('queued','sent');
