"""Small-bucket example. See ../backup-restore.md for the operator procedure."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

FIELDS = ("ContentType", "ContentDisposition", "ContentEncoding",
          "ContentLanguage", "CacheControl", "Metadata")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def encode(value):
    return json.dumps(value, sort_keys=True).encode()


class Bucket:
    def __init__(self, role):
        self.name = os.environ[f"{role}_BUCKET"]
        self.endpoint = os.environ.get(f"{role}_ENDPOINT")
        self.client = boto3.Session(profile_name=os.environ.get(f"{role}_PROFILE")).client(
            "s3", endpoint_url=self.endpoint, config=Config(retries={"total_max_attempts": 1})
        )
        self.identity = [self.client.meta.endpoint_url, self.name]
        self.counts = dict(list=0, head=0, get=0, bytes=0)

    def listing(self):
        pages = self.client.get_paginator("list_objects_v2").paginate(
            Bucket=self.name, PaginationConfig={"PageSize": int(os.environ.get("PAGE_SIZE", "1000"))}
        )
        result = {}
        for page in pages:
            self.counts["list"] += 1
            for item in page.get("Contents", []):
                result[item["Key"]] = item["Size"]
        return result

    def head(self, key):
        self.counts["head"] += 1
        return self.client.head_object(Bucket=self.name, Key=key)

    def read(self, key, **options):
        self.counts["get"] += 1
        result = self.client.get_object(Bucket=self.name, Key=key, **options)
        data = bytearray()
        with result["Body"] as stream:
            # readinto advances the byte count before the next network read.
            buffer = bytearray(65536)
            while count := stream.readinto(buffer):
                self.counts["bytes"] += count
                data.extend(memoryview(buffer)[:count])
        return bytes(data)

    def create(self, key, data, **metadata):
        self.client.put_object(Bucket=self.name, Key=key, Body=data, IfNoneMatch="*", **metadata)

    def verified(self, key, expected):
        data = self.read(key)
        if digest(data) != expected:
            raise ValueError(f"Checksum mismatch: {key!r}")
        return data


def metadata(response):
    return {field: response[field] for field in FIELDS if field in response}


def body_key(checksum):
    if not re.fullmatch(r"[a-f0-9]{64}", checksum):
        raise ValueError("Invalid body checksum")
    return f"bodies/{checksum}"


def checked_body(archive, entry):
    data = archive.verified(body_key(entry["sha256"]), entry["sha256"])
    if len(data) != entry["size"]:
        raise ValueError(f"Invalid body size: {entry['key']!r}")
    return data


def store_body(archive, data):
    checksum = digest(data)
    key = body_key(checksum)
    try:
        archive.create(key, data)
    except ClientError as error:
        if error.response["ResponseMetadata"]["HTTPStatusCode"] != 412:
            raise
    archive.verified(key, checksum)
    return checksum


def read_date(archive, date, pin):
    if not re.fullmatch(r"[0-9]{8}T[0-9]{6}Z", date):
        raise ValueError("Use a UTC capture ID such as 20261203T020000Z")
    prefix = f"dates/{date}"
    ready = json.loads(archive.verified(f"{prefix}/ready.json", pin.strip()))
    if ready["date"] != date:
        raise ValueError("Ready record belongs to a different date")
    files = {name: archive.verified(f"{prefix}/{name}", ready["files"][name])
             for name in ("database.dump", "manifest.json", "expected.json")}
    return files, json.loads(files["manifest.json"])


def check_references(entries, expectations):
    actual = {entry["key"]: (entry["size"], entry["sha256"]) for entry in entries}
    for ref in expectations["files"]:
        if actual.get(ref["key"]) != (ref["size"], ref["sha256"]):
            raise ValueError(f"Database reference differs: {ref['key']!r}")


def capture_object(source, archive, key, size, prior):
    head = source.head(key)
    version = head.get("VersionId") or "null"
    if head["ContentLength"] != size:
        raise ValueError(f"Source size changed: {key!r}")
    if version != "null" and (key, version) in prior:
        old = prior[key, version]
        if old["size"] != size:
            raise ValueError(f"Named version changed size: {key!r}")
        checked_body(archive, old)
        checksum = old["sha256"]
    else:
        options = {"VersionId": version} if version != "null" else {}
        data = source.read(key, **options)
        if len(data) != size:
            raise ValueError(f"Source body size differs: {key!r}")
        checksum = store_body(archive, data)
    return dict(key=key, size=size, sha256=checksum, version=version, metadata=metadata(head))


def capture(args, archive):
    source = Bucket("SOURCE")
    try:
        if source.identity == archive.identity:
            raise ValueError("Source and archive must be different buckets")
        prior = {}
        if args.previous:
            _, manifest = read_date(archive, args.previous, args.previous_pin.read_text())
            if manifest["source"] != source.identity:
                raise ValueError("Previous date belongs to a different source")
            prior = {(entry["key"], entry["version"]): entry for entry in manifest["objects"]}
        args.directory.mkdir(mode=0o700)
        expectations = args.expectations.read_bytes()
        dump = args.directory / "database.dump"
        subprocess.run(["pg_dump", "--dbname", os.environ["SOURCE_DB_URL"], "-Fc", "-f", dump],
                       check=True)
        inventory = source.listing()
        objects = [capture_object(source, archive, key, size, prior)
                   for key, size in sorted(inventory.items())]
        check_references(objects, json.loads(expectations))
        (args.directory / "expected.json").write_bytes(expectations)
        (args.directory / "manifest.json").write_bytes(
            encode(dict(source=source.identity, objects=objects)))
    finally:
        print(json.dumps({"source": source.counts}), file=sys.stderr)


def publish(args, archive):
    manifest = json.loads((args.directory / "manifest.json").read_bytes())
    expectations = json.loads((args.directory / "expected.json").read_bytes())
    check_references(manifest["objects"], expectations)
    subprocess.run(["pg_restore", "--file=/dev/null", args.directory / "database.dump"], check=True)
    for entry in manifest["objects"]:
        checked_body(archive, entry)
    prefix = f"dates/{args.date}"
    checksums = {}
    for name in ("database.dump", "manifest.json", "expected.json"):
        data = (args.directory / name).read_bytes()
        archive.create(f"{prefix}/{name}", data)
        checksums[name] = digest(data)
        archive.verified(f"{prefix}/{name}", checksums[name])
    ready = encode(dict(date=args.date, files=checksums))
    archive.create(f"{prefix}/ready.json", ready)
    archive.verified(f"{prefix}/ready.json", digest(ready))
    print(digest(ready))


def restore(args, archive):
    target = Bucket("TARGET")
    files, manifest = read_date(archive, args.date, args.pin.read_text())
    if target.identity in (archive.identity, manifest["source"]) or target.listing():
        raise ValueError("Select a different, empty target bucket")
    objects = manifest["objects"]
    check_references(objects, json.loads(files["expected.json"]))
    for entry in objects:
        checked_body(archive, entry)
    args.directory.mkdir(mode=0o700)
    for name, data in files.items():
        (args.directory / name).write_bytes(data)
    # The operator prepares original roles and confirms the target is empty.
    subprocess.run(["pg_restore", "--exit-on-error", "--single-transaction", "--dbname",
                    os.environ["TARGET_DB_URL"], args.directory / "database.dump"], check=True)
    for entry in objects:
        target.create(entry["key"], checked_body(archive, entry), **entry["metadata"])
    if target.listing() != {entry["key"]: entry["size"] for entry in objects}:
        raise ValueError("Restored bucket inventory differs")
    for entry in objects:
        target.verified(entry["key"], entry["sha256"])
        if metadata(target.head(entry["key"])) != entry["metadata"]:
            raise ValueError(f"Restored metadata differs: {entry['key']!r}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="mode", required=True)
    collect = modes.add_parser("capture")
    collect.add_argument("directory", type=Path)
    collect.add_argument("expectations", type=Path)
    collect.add_argument("--previous")
    collect.add_argument("--previous-pin", type=Path)
    for mode in ("publish", "restore"):
        command = modes.add_parser(mode)
        command.add_argument("directory", type=Path)
        command.add_argument("date")
        if mode == "restore":
            command.add_argument("pin", type=Path)
    args = parser.parse_args()
    if args.mode == "capture":
        if bool(args.previous) != bool(args.previous_pin):
            parser.error("--previous and --previous-pin must be used together")
    elif not re.fullmatch(r"[0-9]{8}T[0-9]{6}Z", args.date):
        parser.error("Use a UTC capture ID such as 20261203T020000Z")
    os.umask(0o077)
    archive = Bucket("ARCHIVE")
    try:
        {"capture": capture, "publish": publish, "restore": restore}[args.mode](args, archive)
    finally:
        print(json.dumps({"archive": archive.counts}), file=sys.stderr)


if __name__ == "__main__":
    main()
