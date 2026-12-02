#!/bin/sh
set -eu

topology=$(node --input-type=module -e '
  import { projectChoices } from "./scripts/stand/project.mjs"
  console.log((await projectChoices(process.cwd())).topology)
')
if [ "$topology" = path ]; then
  echo 'Skipping mocked HTTPS for path topology' >&2
  exit 0
fi
test "$topology" = host

if [ "${2-}" = --install-openssl ] && ! command -v openssl >/dev/null; then
  apt-get install -y --no-install-recommends openssl >&2
fi

umask 077
dir=$(mktemp -d "$1/amcore-mocked-tls.XXXXXX")
trap 'rm -rf "$dir"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -subj '/CN=app.mocked.localhost' \
  -addext 'subjectAltName=DNS:app.mocked.localhost,DNS:staff.app.mocked.localhost,DNS:console.app.mocked.localhost,IP:127.0.0.1' \
  -keyout "$dir/key.pem" -out "$dir/cert.pem" >&2
trap - EXIT
echo 'Prepared mocked HTTPS for host topology' >&2
printf '%s\n' "$dir"
