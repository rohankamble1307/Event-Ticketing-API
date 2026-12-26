#!/usr/bin/env bash
# Usage: bench/run.sh <label>   (Postgres + Redis running; WIPES the database)
set -euo pipefail
label=${1:?label}
export DATABASE_URL="${DATABASE_URL:-postgres://app:app@localhost:5432/tickets}"
npm run -s migrate >/dev/null
npm run -s seed -- --reset >/dev/null
npm run -s build
node dist/server.js > "bench/results/$label.server.log" 2>&1 &
pid=$!
trap 'kill $pid' EXIT
for _ in $(seq 50); do curl -sf localhost:3000/health >/dev/null && break; sleep 0.2; done
k6 run --quiet bench/load.js | tee "bench/results/$label.txt"
npm run -s verify | tee -a "bench/results/$label.txt"
