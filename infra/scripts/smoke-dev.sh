#!/usr/bin/env bash
set -euo pipefail
curl -fsS "$API/v1/dev/logs?since=2026-12-22T03:00:00Z&limit=40" | jq -c '.entries[] | "== \(.createdAt) \(.level) \(.route // "") \(.message[:160]) | \((.breadcrumbs // [])[-8:] | join("; "))"'
