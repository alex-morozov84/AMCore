# Backup & Restore

Postgres stores the application's durable data. Choose a backup strategy below,
then verify recovery before relying on it. The bundled Compose profiles provide
logical snapshots and restore drills; they do not provide point-in-time recovery.

For MFA-protected deployments, retain the matching keyring and compatible image/
protocol policy with each database backup. Follow [MFA restore and key maintenance](../auth/mfa-deployment.md#unknown-results-and-repair)
before reopening ingress. A database copy alone cannot decrypt stored factors.

## Which strategy fits your deployment

### Managed database (recommended default)

If you run Postgres on a managed provider (RDS, Cloud SQL, Neon, Supabase,
etc.), use its supported backup and recovery tooling. Confirm the selected plan's
retention, point-in-time recovery and restore limits; these differ by provider.

- Enable automated backups / point-in-time recovery (PITR) in the provider
  console.
- Set the retention window to match your RPO (recovery point objective —
  how much data loss is acceptable), e.g. 7–35 days.
- **Test the restore path at least once.** Restore a snapshot to a scratch
  instance, point `DATABASE_URL` (or `COMPOSE_DATABASE_URL`) at it, and
  confirm the app boots and reads real data. An untested backup is not a
  backup.

### Self-hosted production (real PITR)

If you run Postgres yourself in production — not just the compose-bundled
instance below — a periodic dump only gives you a snapshot at dump time; a
crash between dumps loses everything since the last one. For
point-in-time recovery, configure base backups and continuous WAL archiving:

- [pgBackRest](https://pgbackrest.org/) — full/incremental/differential
  backups, parallelism, backup validation and retention policies.
- [WAL-G](https://github.com/wal-g/wal-g) — backup and WAL archiving tooling.

Configuring either is environment-specific (archive destination, retention,
restore drill) and out of scope for what this starter ships — treat this
section as the pointer to what "production-grade self-hosted Postgres"
requires. Don't rely on the logical-dump profile below for that.

### Logical dump (small/self-hosted only) — the compose `backup`/`restore` profiles

For a small self-hosted deployment (e.g. a single VPS running the reference
`docker-compose.yml`) where PITR infrastructure is overkill, this repo ships
optional compose profiles that take periodic `pg_dump` snapshots.

A logical dump captures one database snapshot. Writes after that snapshot are
absent from the dump. Use this only when the resulting data-loss window is
acceptable, or alongside a separate PITR strategy.

## Using the compose backup/restore profiles

### Enable scheduled backups

Add `backup` to the saved `COMPOSE_PROFILES` in the installation's environment
file. Preserve its existing profiles, project and complete Compose file selection.
For example, if the installation currently uses only `local-infra`:

```dotenv
COMPOSE_PROFILES=local-infra,backup
```

Then start the backup service with that saved configuration:

```bash
docker compose up -d backup
```

The `backup` service runs on the same image family as the reference stack
(`postgres:18-alpine` — no third-party backup image, consistent with this
repo's supply-chain/pin discipline). It targets the same database the app
uses — `COMPOSE_DATABASE_URL` if set, otherwise the bundled `postgres`
service — so it works whether you're on local-infra or a managed/VPS DB.
With [role separation](database-role-separation.md) the runtime role cannot read
Prisma's history table, so the dump fails; set `BACKUP_DATABASE_URL` to the
read-only [backup reader role](database-role-separation.md#a-backup-reader-role).

**This is an interval, not a wall-clock schedule.** The first dump starts when
the container starts. After each dump attempt and pruning, the container sleeps
for `BACKUP_INTERVAL_SECONDS` (default `86400`). Dump duration adds to the interval. There is no
"run at 03:00 daily" cron here; if you need a specific time of day, restart
the `backup` service at that time (e.g. via your host's own cron/systemd
timer running `docker compose restart backup`) or replace this profile with
a real scheduler. After each dump, it also prunes any `amcore-*.dump` older
than `BACKUP_RETENTION_DAYS` (default `7`).

### Where dumps are stored

Dumps are written to `/backups` **inside the container**, backed by the
named Docker volume `postgres_backups` (declared in `docker-compose.yml`,
shared by both the `backup` and `restore` services). The `/backups` path is
fixed in the scripts — there's no env var for it — but the **volume itself**
is a normal Compose volume, so you can point it anywhere Docker volumes
support: a bind mount to a host directory, or a directory synced to network
storage. For example, to bind-mount to a host path instead of a Docker-managed
volume, override the `postgres_backups` volume in a
[Compose override file](https://docs.docker.com/compose/how-tos/multiple-compose-files/merge/):

```yaml
volumes:
  postgres_backups:
    driver: local
    driver_opts:
      type: none
      device: /path/to/offsite/mount
      o: bind
```

Scheduled dumps use `amcore-<UTC timestamp>.dump`. The service writes to the
same name with `.tmp` appended, then renames it only after `pg_dump` succeeds.
A failed attempt discards its temporary output; an interrupted process can leave
`.tmp` behind. Never select that incomplete file for restoration.

Without an explicit filename, `restore-drill` selects the lexically latest
`amcore-*.dump` regular file. Select a filename explicitly when verifying a
particular recovery set; a missing explicit archive fails without fallback.

See "Store dumps offsite" below for why you'd want to.

### Logs

The `backup` and `restore` services log to their container's stdout/stderr
(`[backup] <timestamp> starting/completed/FAILED ...`) — there is no
separate log file and no log rotation beyond whatever your Docker log driver
is configured to do. View them with:

```bash
docker compose logs -f backup
```

### Restore

Use the restore service only for an explicit one-shot operation. Keep `restore`
out of persistent `COMPOSE_PROFILES`, and do not start it with `compose up`.
The profile separates it from ordinary startup; it is not an authorization guard.

Before running restore, prepare and verify the target database, stop all writers,
and follow the full [recovery sequence](single-host-compose.md#restore-a-database-dump).
Keep writers stopped until that sequence permits startup. Use the same project,
environment and complete Compose file list throughout; `--no-deps` requires the
target database to be ready and prevents implicit infrastructure startup.

```bash
docker compose --profile restore run --rm --no-deps restore <dump-filename>
```

This is destructive by design for every object the dump contains
(`pg_restore --clean --if-exists` drops and recreates each one) — but it is
**not** a full database wipe: objects that exist in the target and aren't in
the dump are left untouched. If you need a clean replacement, restore into
an empty/scratch database (or drop and recreate the target database/schema
first), not an existing one with unrelated objects in it. The service connects
with `MIGRATION_DATABASE_URL` when it is set (the owner role that can drop and
recreate objects under [role separation](database-role-separation.md)), otherwise
with `COMPOSE_DATABASE_URL`. Point it at the intended target before running
it, and never run it against a database you don't intend to overwrite.

### Restore-drill (rehearsing a restore, not just taking one)

A successful dump does not establish that recovery works. Rehearse restoration
and verify the expected data before relying on that backup.

The `restore-drill` profile automates exactly that check for the logical-dump
fallback above — it is **not** available for managed-provider PITR or
self-hosted WAL archiving, which have their own vendor/tool-specific restore
verification:

```bash
docker compose --profile restore-drill run --rm restore-drill
```

It mounts backups read-only and restores the selected archive into a temporary
Postgres instance under `/tmp`, using only a Unix socket with Docker networking disabled. It never reads a live
database URL. The container's `/var/lib/postgresql` mount is temporary too; the
drill leaves no database volume. Allow disk/CPU/IO for a full database copy.

The default structural check requires `core.users`, `core.organizations`,
`core.org_members` and a completed, well-formed migration history. Empty business
tables are valid. A ledger-only archive or unresolved migration fails. A fork that
changes these relations must deliberately replace the read-only mounted
`/scripts/restore-baseline.sql`; keep the lifecycle script unchanged.

Structural success does not prove row correctness, exact migration compatibility,
or ownership/ACL restoration. The scratch cluster skips owners and grants because
it has none of the original roles. Verify the actual target separately below.

For selected-data proof, choose an explicit dump and a protected assertion file:

```sh
docker compose --profile restore-drill run --rm --no-deps \
  --volume /absolute/private/expected.sql:/checks.sql:ro \
  restore-drill <dump-filename> /checks.sql
```

Capture expectations from the source **before backup, during the same write pause**.
Keep them off-host beside the dump, source revision and file/archive checksums.
Assertions derived only from the restored data cannot detect missing source data.
Use trusted SQL that raises an error on mismatch, for example:

```sql
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM core.users WHERE id = '<expected-user-id>') THEN
    RAISE EXCEPTION 'Expected user missing';
  END IF;
END $$;
```

Replace the placeholder in the private file with the recorded synthetic/user fact.
Add expected organization membership, selected field values and exact migration
names/checksums for your recovery goal. Assert zero explicitly when zero is expected.
`SELECT false` and a query returning no rows do **not** signal failure.
The drill runs `psql -X` with `ON_ERROR_STOP` and a read-only transaction. Requested
missing/empty SQL or missing explicit dump fails; no fallback to another archive.
SQL and archives are trusted executable inputs, not a hostile-code sandbox.
Keep them mode 0600 in a private directory; normal verdicts need no user-row output.

Output distinguishes structural success from selected-data assertion success.
Without assertions, it prints `selected-data assertions NOT REQUESTED`. Neither
verdict certifies all business data or target permissions. Scheduled backups keep
their existing format; assertion files are optional, operator-owned evidence.

**Run it on a schedule, not just once.** Like the `backup` service, this
profile has no built-in wall-clock scheduler — wire it to your host's own
cron or systemd timer. A monthly cadence is a reasonable starting point for
most deployments; tighten it if your RPO tolerance is smaller:

```cron
# /etc/cron.d/amcore-restore-drill — 1st of the month, 04:00
0 4 1 * * root cd /path/to/amcore && docker compose --profile restore-drill run --rm restore-drill || echo "amcore restore-drill FAILED" | mail -s "AMCore restore-drill failed" ops@example.com
```

Adapt the failure action to however you already page/alert — the important
part is that a failed drill produces a signal an operator sees, not a line
buried in `docker compose logs`.

### Verify a role-separated restore

The generic drill above skips owners and ACLs. Rehearse your actual archive on an
isolated, empty target before restoring production. Provision the original owner
and runtime roles there using [database role separation](database-role-separation.md).
Use an authorized restore administrator that can restore ownership to those roles;
the application runtime credential cannot do this. Keep production writers away
from this target and supply credentials through the normal secret mechanism.

With libpq connection settings selecting only that isolated target, restore the
archive without `--no-owner` or `--no-privileges`:

```sh
pg_restore --exit-on-error --dbname="${PGDATABASE:?select the isolated target database}" /absolute/path/to/verified.dump
```

Require `PGDATABASE` and the other connection settings to identify the empty
target explicitly before running the command. A refusal is a failed drill; do
not disable ownership/ACL restoration to obtain a pass. Reapply the reviewed
step3 grants/default privileges from `docker/postgres/setup-roles.sql` on the
restored target. Do not rerun its CREATE ROLE section over existing roles.

Verify the expected application schema/table/sequence owners, runtime DML and
sequence use, denied DDL/TRUNCATE/SET ROLE, migration ledger/checksums and selected
business rows against your backup evidence. A restored table count is insufficient.
Check future-object default privileges as well as existing grants. Fix any gap
before traffic resumes. On this isolated target, create a uniquely named disposable
table with a generated sequence as the migrator role in each application schema.
Without object-specific grants, connect as runtime and verify inserts, reads and
sequence use; verify the same DDL/TRUNCATE/SET ROLE denials. Remove the probes as
the migrator after inspection. Never run these probes on the production target.
Unknown provider-specific restore permissions require capability verification on
the isolated target; do not infer them from `CREATEROLE` alone.
The [migration operations test](migrator-image.md#verify-roles-tls-history-and-recovery)
exercises this contract on its own synthetic data; it does not read or certify
your archive. Managed PITR and WAL restores need the equivalent provider-specific drill.

### Operational notes

- **Dumps contain full data, including PII.** Apply the same access
  controls to the backup volume/location as to the database itself.
- **Store dumps offsite.** A host-level disaster (disk failure, VPS
  provider outage) takes out both the database and any backups left on the
  same host. Mount the backup volume to network storage, or sync it off-host
  on a schedule.
- **Encrypt dumps at rest** if they leave your infrastructure's trust
  boundary.
- **Test restores periodically**, not just once — see "Restore-drill" above
  for the logical-dump path's automated check; managed-provider PITR and
  self-hosted WAL archiving need their own restore-drill equivalent using
  their own tooling.

## Not covered here

- **Provider storage durability and lifecycle configuration** are deployment
  concerns. For coordinated file recovery, use [local file storage](#local-file-storage)
  or [closed S3 recovery](#recover-postgresql-and-a-closed-s3-bucket).
- **Secret rotation** (JWT secret, database/Redis credentials, OAuth
  credentials, storage/AI provider keys) is a separate operator runbook — see
  [Secret rotation](secret-rotation.md).
- **Moving to a new PostgreSQL major version** is a distinct procedure from
  routine backup/restore, even though it reuses the same `pg_dump`/
  `pg_restore` tools — see [PostgreSQL major-version
  upgrade](postgresql-major-upgrade.md).
- Redis is not covered — it holds queues/cache/rate-limit state, not durable
  application data; see "Redis production profile" in
  [deployment.md](deployment.md) for its persistence (AOF) requirements.

## AMCore API keys

Before restored traffic resumes, replay trusted post-backup API-key revocations
or invalidate restored credentials. A pre-revoke verifier backup can revive a
key; see [API-key restore safety](api-key-lifecycle.md#restore).

## Local file storage

For `STORAGE_DRIVER=local`, recover the database and shared `local_storage` volume
from one write pause. The volume contains `objects/`, `meta/` and `public/`;
public keys already start `public/`, so public copies can live under
`public/public/`. Preserve that nesting. PostgreSQL dumps do not include these files.

### Capture a recovery set

1. Record the deployment revision and matching images. Prepare known data: a user,
   organization/member, authenticated private file and public avatar. Use the existing
   [private artifact upload/download](../ai/artifacts.md) without creating a run or
   contacting an AI provider, and [account avatar](../media/README.md#avatar-flow-the-shipped-example) controls.
2. Close ingress and drain/stop web, API, worker, backup and all custom writers.
   Verify no writer remains. Only then record expected rows, file hashes/metadata
   and DB file references in a protected directory. Keep writers stopped while
   recording these expectations and capturing both database and files. File objects,
   sidecars and public copies are separate writes; a live tar is not consistent.
3. Take a one-shot DB dump through the existing restore service with the owner URL:

   ```sh
   docker compose --profile restore run --rm --no-deps --entrypoint sh restore \
     -c 'set -eu; umask 077; test ! -e /backups/recovery.dump; test ! -e /backups/recovery.dump.tmp; pg_dump --dbname="$DATABASE_URL" -Fc -f /backups/recovery.dump.tmp; mv /backups/recovery.dump.tmp /backups/recovery.dump'
   ```

   Use a new recovery filename/directory; never overwrite your only good copy.
   Capture migration names/checksums from the source and compare them after recovery.

4. Resolve the actual `local_storage` mount from the recorded API container with
   `docker inspect`; confirm its project and volume labels with `docker volume inspect`.
   Do not guess the project prefix. Create an empty private host backup directory:

   ```sh
   mkdir -m 700 /absolute/private/recovery-set
   sh scripts/recovery-files.sh backup <project> <actual-volume> /absolute/private/recovery-set
   ```

   The helper refuses a missing/foreign volume or running volume consumer before
   mounting. It supports Compose-owned `local_storage`, regular files/directories
   and ASCII letters/digits/`_./-` names. Links/devices/hard links and other names
   are refused. It uses the reference Postgres 18 Alpine tar, excludes only
   `objects/.amcore-probes/` and `meta/.amcore-probes/`, and refuses existing output.

5. Export the dump from the backup volume into the same private host directory:

   ```sh
   docker compose --profile restore run --rm --no-deps \
     --volume /absolute/private/recovery-set:/export \
     --env EXPORT_UID="$(id -u)" --env EXPORT_GID="$(id -g)" \
     --entrypoint sh restore -c '
       set -eu; umask 077
       test ! -e /export/database.dump
       cp /backups/recovery.dump /export/database.dump
       cd /export; sha256sum database.dump > database.dump.sha256
       chown "$EXPORT_UID:$EXPORT_GID" database.dump database.dump.sha256
     '
   ```

   The file helper also gives its archive/checksum to the invoking host user.
   Keep protected assertions, migration checksums and revision/image identity here.
   Copy this directory to your prepared private off-host destination over SSH.
   There, run `sha256sum -c database.dump.sha256 local-files.tar.sha256` before
   deleting any source data. Restrict access and encrypt off-host copies according
   to your backup policy. A checksum detects damage; trust the original set.

### Restore while closed

1. Verify the intact off-host set. Select an empty, isolated target with original
   roles and matching artifacts. Follow the single-host
   [recovery admission order](single-host-compose.md#restore-a-database-dump).
   Decide Redis/queue/credential reconciliation before reopening; DB/files alone
   do not restore queues or prevent replay of outside effects.
2. Copy the verified set to a private directory on the isolated target. Use the
   target's saved configuration and an explicitly verified database URL.
   Choose one path based on whether the dump already exists in the backup volume.

   If the dump is absent, import it without overwriting an existing file:

   ```sh
   docker compose --profile restore run --rm --no-deps \
     --volume /absolute/private/recovery-set:/import:ro --entrypoint sh restore -c '
       set -eu; umask 077
       test ! -e /backups/recovery.dump
       cp /import/database.dump /backups/recovery.dump
     ' &&
   docker compose --profile restore run --rm --no-deps restore recovery.dump
   ```

   If the dump already exists, verify it against the exported `database.dump`
   from the verified set before restoring:

   ```sh
   docker compose --profile restore run --rm --no-deps \
     --volume /absolute/private/recovery-set:/import:ro --entrypoint sh restore -c '
       set -eu
       exported=$(sha256sum /import/database.dump)
       existing=$(sha256sum /backups/recovery.dump)
       test "${exported%% *}" = "${existing%% *}"
     ' &&
   docker compose --profile restore run --rm --no-deps restore recovery.dump
   ```

   If either path fails, stop and inspect the error. Check the dump before
   retrying. A failed import can leave a partial file.

   Do not start migrations, seed or application services. Verify selected rows,
   migration names/checksums and [target role/grant behavior](#verify-a-role-separated-restore).

3. Preserve source data/backups. On a new isolated target, create stopped application
   containers and their named volumes from the matching prepared images:

   ```sh
   docker compose create --no-build api worker
   ```

   This can create stopped dependency containers; it starts no process. Do not run
   `up` before validation. Inspect the API container's actual storage mount and the
   volume labels. The destination must be empty. With every consumer stopped, run:

   ```sh
   sh scripts/recovery-files.sh restore <project> <actual-empty-volume> /absolute/private/recovery-set
   ```

   The helper verifies the checksum, bounded paths/types and empty target before
   extraction, then restores uid/gid 1001 access
   with directories 0750 and files 0640. It never mounts the archive writable.
   A validation refusal writes nothing. An I/O/extraction failure can leave a partial
   target: keep writers stopped, discard/recreate **only that owned disposable target**,
   and retry from the intact off-host set. Never retry over partial files.

4. Compare bytes, metadata, public copies and DB references before starting ordinary
   writers. After credential reconciliation and ordered startup, verify authenticated
   private download, unauthorized-private refusal, public avatar and API/worker I/O.
   Recreate only the application containers and verify persistence again. A failed
   check keeps ingress closed. A successful storage health probe alone is insufficient.

This procedure covers the local storage volume. For a closed S3 bucket, use the example below.
PITR, Redis backup, post-backup session revocation and message replay are outside this example. See [local production storage](../storage/configuration.md#local-production).

## Recover PostgreSQL and a closed S3 bucket

Use this example for a small, dedicated bucket with current private objects.
Budget one write pause long enough to download and verify all objects. Prepare
a restricted workspace, matching PostgreSQL tools, a supported Python 3 version with Boto3, OpenSSL,
and read/write access to a separate private off-host archive location. Verify TLS,
bucket identity and permissions with the selected provider. Prepare separate
source and target client credentials. Keep a record of the source database,
bucket, deployment revision, and required recovery configuration. If the database
references other buckets, include them in the recovery point before using it.

1. Before the pause, create a test conversation with a synthetic PDF using the
   [private artifact controls](../ai/artifacts.md#upload-and-download-rules).
   Record the conversation and artifact IDs and SHA-256 of the PDF before upload.
2. Close ingress and finish in-flight uploads. Stop API, workers and other writers.
   Block changes from external clients, outstanding signed write URLs and
   lifecycle actions for the entire pause. Verify that database and bucket writes
   and deletes have stopped, then record the start time. Record expected rows,
   storage keys and migration names/checksums. In a private working directory,
   set `SOURCE_DB_URL` to the verified native owner connection with TLS settings.
   Run these commands in Bash:

   ```bash
   set -euo pipefail
   umask 077
   mkdir bundle
   pg_dump --dbname="$SOURCE_DB_URL" -Fc -f bundle/database.dump
   pg_restore --file=/dev/null bundle/database.dump
   ```

   The last command reads the archive and sends the generated SQL to
   `/dev/null`. It needs no database connection. If either command fails, keep
   the write pause in effect and treat the bundle as incomplete. Continue to
   object capture only after both commands succeed. Include the expected rows
   and migration evidence in the bundle. For the conversation example, read the
   test row from the paused source:

   ```sql
   SELECT id, "conversationId", "storageKey", hash, "sizeBytes"
   FROM ai.ai_artifacts
   WHERE id = '<artifact-id>';
   ```

   Replace the placeholder with the recorded ID. Keep secrets in the separate
   protected recovery configuration.

3. Save the example below as `objects.py`. Set `S3_BUCKET` to the verified source
   bucket. Use standard AWS SDK credentials and set `AWS_DEFAULT_REGION` for the bucket.
   Set `S3_ENDPOINT` to the provider's S3 API URL for a compatible service.
   Run `python3 objects.py capture bundle` and compare the captured list with
   the database references. Verify that the entry for the test PDF matches its
   size and original hash. Record the end time and resume source writes only
   after the dump, object copy and checks succeed. A failed or partial capture
   is ineligible for restore.

   ```python
   import hashlib
   import json
   import os
   import sys
   from pathlib import Path

   import boto3

   mode, directory = sys.argv[1:]
   bundle = Path(directory)
   bucket = os.environ["S3_BUCKET"]
   s3 = boto3.client("s3", endpoint_url=os.environ.get("S3_ENDPOINT"))
   fields = ("ContentType", "ContentDisposition", "ContentEncoding",
             "ContentLanguage", "CacheControl", "Metadata")

   def listing():
       pages = s3.get_paginator("list_objects_v2").paginate(Bucket=bucket)
       return {o["Key"]: o["Size"] for page in pages for o in page.get("Contents", [])}

   def read(key):
       response = s3.get_object(Bucket=bucket, Key=key)
       with response["Body"] as stream:
           data = stream.read()
       metadata = {field: response[field] for field in fields if field in response}
       return data, metadata

   def digest(data):
       return hashlib.sha256(data).hexdigest()

   manifest = bundle / "objects.json"
   if mode == "capture":
       inventory = listing()
       objects = bundle / "objects"
       objects.mkdir()
       entries = []
       for number, (key, size) in enumerate(sorted(inventory.items())):
           data, metadata = read(key)
           if len(data) != size:
               raise ValueError(f"S3 size changed for {key!r}")
           path = objects / str(number)
           path.write_bytes(data)
           entry = dict(key=key, size=size, sha256=digest(data), metadata=metadata)
           if digest(path.read_bytes()) != entry["sha256"]:
               raise ValueError(f"Local copy differs for {key!r}")
           entries.append(entry)
       if listing() != inventory:
           raise ValueError("Source listing changed during capture")
       manifest.write_text(json.dumps(entries), encoding="utf-8")
   elif mode == "restore":
       if listing():
           raise ValueError("Target bucket must be empty")
       entries = json.loads(manifest.read_text(encoding="utf-8"))
       for number, entry in enumerate(entries):
           data = (bundle / "objects" / str(number)).read_bytes()
           if len(data) != entry["size"] or digest(data) != entry["sha256"]:
               raise ValueError(f"Invalid copy for {entry['key']!r}")
           s3.put_object(Bucket=bucket, Key=entry["key"], Body=data, **entry["metadata"])
       if listing() != {entry["key"]: entry["size"] for entry in entries}:
           raise ValueError("Target listing differs from the manifest")
       for entry in entries:
           data, metadata = read(entry["key"])
           if digest(data) != entry["sha256"] or metadata != entry["metadata"]:
               raise ValueError(f"Restored object differs for {entry['key']!r}")
   else:
       raise ValueError("Use capture or restore")
   ```

   The manifest stores exact keys, sizes, SHA-256 of full bytes, and download
   metadata. Numbered files keep object keys out of local paths. The example
   reads one object into memory and uses one PUT per object. Use it only when
   each object fits memory and the provider's single-PUT limit. It captures
   current objects and leaves bucket access rules to the operator.

4. Encrypt and upload the bundle to a private location outside the source stand.
   Use an independently stored passphrase and keep the SHA-256 of the encrypted
   archive in a trusted record separate from the archive. For example, in a
   restricted directory with `bundle` in it, run:

   ```bash
   set -euo pipefail
   umask 077
   tar -cf - bundle | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 600000 -out recovery.enc
   openssl dgst -sha256 recovery.enc
   ```

   Use your archive service’s authenticated client to upload `recovery.enc`.
   Download that exact archive into a new restricted directory. Compare its
   SHA-256 with the trusted record before decrypting or extracting:

   ```bash
   set -euo pipefail
   umask 077
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -in recovery.enc | tar -xf -
   pg_restore --list bundle/database.dump >/dev/null
   ```

   Proceed to the update only after verifying the downloaded copy. Use that
   downloaded bundle for the restore.

5. Verify the destination is an isolated, empty database and an isolated, empty,
   closed bucket. Use separate credentials and Redis. Disable public access at
   the provider and keep application consumers stopped. For a role-separated
   archive, follow the preparation in [Verify a role-separated restore](#verify-a-role-separated-restore)
   before importing. Create the source roles referenced by archive ownership and
   grants. Use the role and connection setup from step 1 of
   `docker/postgres/setup-roles.sql` as applicable. Keep the database empty and
   defer migrations and object grants. Confirm that the restore administrator
   can assign the archived owners and restore grants on the target.

   Import with `pg_restore --exit-on-error --dbname="$TARGET_DB_URL" bundle/database.dump`.
   Verify ownership and application access before reapplying grants.
   Set the SDK credentials, endpoint and `S3_BUCKET` to the target, then run
   `python3 objects.py restore bundle`. Compare the restored database references
   and migration history with the source record. If import or verification fails,
   preserve the archive and keep consumers stopped. For a database import retry,
   select a new empty database explicitly and verify the database-level access
   needed for the restore and application checks. In the same cluster, reuse
   the existing roles. Repeat the import and verification before admission.
   If object restoration stops after writing any objects, select a new empty,
   private target bucket before rerunning `objects.py restore`.

6. Apply the [admission sequence](single-host-compose.md#restore-a-database-dump).
   Connect the test application only to target resources. Sign in again as the
   owner and open the original conversation. Download the same attachment and
   compare its SHA-256 with the source PDF hash. Request that download route
   without a session and confirm access is denied. Use an authorized read to
   confirm the exact key exists in the target bucket. Then send a direct GET for
   that key without a signature or credentials and confirm a storage access
   denial. Record both responses. DNS and TLS errors and a wrong key leave the
   privacy check incomplete.

### Keep dated copies of a small closed S3 bucket

Use the [dated backup example](examples/dated-backup.py) when repeated downloads
make the full-copy pause too long. Each captured date has a new dump and a full
object manifest. Choose the full-copy procedure above when it fits your pause
budget or your provider cannot reliably distinguish replacements. These are
discrete capture dates. Choose a saved date explicitly.

Use Python 3 and Boto3 with conditional PUT support, matching PostgreSQL tools,
and a separate private, encrypted archive bucket. Before using the example,
prove on disposable buckets that the source reader can read exact versions
and distinguish equal-size replacements. Prove that the archive policy
requires conditional creation and denies replacement and deletion by the
archive writer. Try an unconditional PUT as that writer. A failed
conditional PUT alone proves only that the client used a condition. For AWS,
see [enforce conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html).
If your provider cannot enforce these permissions, use the full-copy procedure.

Set `SOURCE_BUCKET`, `ARCHIVE_BUCKET` and `TARGET_BUCKET` for their respective
operations. Use separate SDK profiles selected through `SOURCE_PROFILE`,
`ARCHIVE_PROFILE` and `TARGET_PROFILE`. Set the matching `*_ENDPOINT` for a
compatible service. Use a read-only database backup role in `SOURCE_DB_URL`.
Reserve restore credentials and `TARGET_DB_URL` for the isolated target.
The application has no archive access. Use a separate identity for cleanup.

1. Choose a unique UTC capture ID, such as `20261203T020000Z`. Serialize runs
   and record which services need to resume before closing ingress. Follow
   the write pause above and record expected rows, migration evidence and
   file references under the pause. The input JSON must contain a `files`
   array with `key`, `size` and `sha256` for each live reference. Use the
   synthetic attachment and source SQL above to prepare the first entry.
   Preserve expected rows and migration evidence in the same JSON for
   explicit comparison during recovery.
2. Run `python3 dated-backup.py capture attempt-1 expected.json` while writes
   are paused. On the next capture, add `--previous 20261203T020000Z
--previous-pin date-1.sha256`. The previous manifest links each named
   version to a verified archive body, even after loss of local state.
   The example fetches metadata every date. It reads legacy objects with a
   null version every time. Before any separately authorized conversion to
   named versions, save a verified full copy. Check bytes, metadata and tags
   after conversion. A provider may report versioning enabled before all
   current objects have named versions.
3. Return the source application to service once capture finishes or aborts.
   Arrange an independent recovery action before scheduling this procedure.
   It must detect a saved pause after a timeout, forced exit or reboot. Stop
   the capture process before restarting writers. Check the ingress endpoint
   before clearing the pause. Alert the operator if the application stays
   unavailable or the date misses its deadline. After an interrupted capture,
   use a new directory and take a new dump and list in a new pause.
4. Run `python3 dated-backup.py publish attempt-1 20261203T020000Z`. The
   example reads the external objects back and creates the ready record last.
   Save the printed SHA-256 as `date-1.sha256` in a trusted owner location
   outside the archive writer's authority. A date is ready once the owner
   record binds that date to the verified ready record. Preserve a partial
   publication for inspection and choose a fresh capture ID for a retry.
5. Verify the isolated target database is empty and the target bucket is empty
   and closed. Provision the original roles as above. Run
   `python3 dated-backup.py restore restored-1 20261203T020000Z date-1.sha256`
   with archive read access. Compare source expectations, migration history,
   target rights and both authenticated and anonymous access as above.
   Keep the target closed if a check fails. Retry partial restores in fresh
   empty targets.

Set the schedule, time zone and two retention periods for your installation.
Keep source versions long enough for any capture that still uses them. Before
manual archive cleanup, stop concurrent publication and restoration.

1. For each date you will retain, compare the SHA-256 of `ready.json` with
   the owner's trusted record for that date. Check that the ready record names
   the same date. Then compare the SHA-256 of `manifest.json` with the hash in
   that verified ready record.
2. Stop before calculating a removal list if any required record is missing,
   unreadable, or fails verification. A manifest can still parse as JSON after
   someone removes a reference. Use only verified manifests to collect all
   body references that must remain.
3. Review the removal list before using the cleanup identity. Keep a body
   while any retained date refers to it. Never expire shared bodies by age alone.

The example reads one body or one dump at a time into memory and uses single
PUTs. Both S3 examples preserve the listed download metadata. If you need other
object properties, such as S3 tags, use a procedure that saves and verifies those
properties through a restore drill. Capture reports
source list requests, metadata requests, attempted body reads and delivered
body bytes. Archive reads are reported separately. Use an external request
trace for counts and partial bytes when a process dies before printing metrics.
