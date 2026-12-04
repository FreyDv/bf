#!/bin/sh
# Creates each stream of the directory given (default /streams), one JSON file per stream named after it, or brings an
# existing one to the file; a second run changes nothing. Runs in nats-box, which has no node, hence sh (NATS-5).
# Two streams may not share a subject: the outbox stream of a database (MAL, CP) holds its aggregates' subjects, its
# <NAME>_CDC stream holds <prefix>.> (mal.>, cp.>), so no file claims what another holds.
set -eu
dir="${1:-/streams}"
for file in "$dir"/*.json; do
  name=$(basename "$file" .json)
  if nats stream info "$name" >/dev/null 2>&1; then
    nats stream edit "$name" --config "$file" --force >/dev/null
    echo "nats-streams: $name brought to $file"
  else
    nats stream add "$name" --config "$file" >/dev/null
    echo "nats-streams: $name created from $file"
  fi
done
