#!/usr/bin/env bash
# Disposable local Docker only; never access an existing database or use a remote Docker daemon.
set +x
set -euo pipefail
cd -- "$(dirname -- "$0")"
[[ -z ${DOCKER_HOST:-} && $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix://* ]] || { echo 'REFUSED: Docker not local'; exit 1; }
[[ $(docker info --format '{{.OSType}}') == linux ]] || exit 1
command -v node >/dev/null; command -v npm >/dev/null
name="aigw01-proof-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(6).toString("hex"))')"
export PROOF_LOCAL_DB="aigw01_proof_${name##*-}"
for label in ADMIN READER CONTROL; do
  export "PROOF_LOCAL_${label}_PASSWORD=$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
done
work=$(mktemp -d); chmod 700 "$work"
cid=""
cleanup(){ if [[ -n $cid ]]; then docker rm -fv "$cid" >/dev/null 2>&1 || { echo "CLEANUP_REQUIRES_CHECK: $cid"; }; fi; rm -rf "$work"; unset PROOF_LOCAL_ADMIN_PASSWORD PROOF_LOCAL_READER_PASSWORD PROOF_LOCAL_CONTROL_PASSWORD; }
trap cleanup EXIT
# npm lock must be produced and inspected before hosted deployment. Local dependency install only.
if [[ -f package-lock.json ]]; then npm ci --ignore-scripts --no-audit --no-fund; else npm install --ignore-scripts --no-audit --no-fund; fi
printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_DB=%s\n' "$PROOF_LOCAL_ADMIN_PASSWORD" "$PROOF_LOCAL_DB" > "$work/env"; chmod 600 "$work/env"
cid=$(docker run -d --rm --name "$name" --env-file "$work/env" -p 127.0.0.1::5432 postgres:17.12)
for i in {1..40}; do if docker exec "$cid" pg_isready -h 127.0.0.1 -U postgres -d "$PROOF_LOCAL_DB" >/dev/null 2>&1; then break; fi; sleep 1; done
docker exec -i "$cid" psql -X -q -U postgres -d "$PROOF_LOCAL_DB" -v ON_ERROR_STOP=1 -v expected_db="$PROOF_LOCAL_DB" < authority-fixture.sql
# Synthetic login passwords passed over stdin, not shell command line, stdout or history.
{ printf "CREATE ROLE aigw01_proof_runtime LOGIN PASSWORD '%s' NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS;\n" "$PROOF_LOCAL_READER_PASSWORD"; printf "CREATE ROLE aigw01_proof_control LOGIN PASSWORD '%s' NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS;\n" "$PROOF_LOCAL_CONTROL_PASSWORD"; printf 'GRANT aigw01_proof_reader TO aigw01_proof_runtime;\nGRANT aigw01_proof_controller TO aigw01_proof_control;\n'; } | docker exec -i "$cid" psql -X -q -U postgres -d "$PROOF_LOCAL_DB" -v ON_ERROR_STOP=1 >/dev/null 2>&1 || { echo "ROLE_PROVISIONING_FAILED"; exit 1; }
export PROOF_LOCAL_PORT="$(docker port "$cid" 5432/tcp | sed -n 's/^127\.0\.0\.1://p')"
node pg-e2e.mjs
