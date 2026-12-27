#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"
WORKSPACE_DIR="${MUSE_WORKSPACE_DIR:-$HOME/workspace}"

if [[ ! -d "$WORKSPACE_DIR" ]]; then
  echo "Muse workspace directory does not exist: $WORKSPACE_DIR" >&2
  echo "Set MUSE_WORKSPACE_DIR to the absolute path of the persistent Muse workspace." >&2
  exit 1
fi

WORKSPACE_DIR="$(cd -- "$WORKSPACE_DIR" && pwd -P)"
case "$REPO_ROOT/" in
  "$WORKSPACE_DIR/"*) ;;
  *)
    echo "Install this repository inside the Muse workspace." >&2
    echo "Repository: $REPO_ROOT" >&2
    echo "Workspace:  $WORKSPACE_DIR" >&2
    exit 1
    ;;
esac

DATA_DIR="$WORKSPACE_DIR/.agent-wallet-system"
if [[ -L "$DATA_DIR" ]]; then
  echo "Refusing a symlinked Muse wallet data directory: $DATA_DIR" >&2
  exit 1
fi
mkdir -p "$DATA_DIR"
chmod 700 "$DATA_DIR"
if [[ ! -d "$DATA_DIR" || -L "$DATA_DIR" ]]; then
  echo "Muse wallet data path must be a real directory." >&2
  exit 1
fi

# All wallet persistence stays under the Muse workspace, never ~/.agent-wallet-system.
export AGENT_WALLET_STORE="$DATA_DIR/wallets.enc"
export AGENT_WALLET_POLICY="$DATA_DIR/policy.json"
export AGENT_WALLET_AUDIT_LOG="$DATA_DIR/audit.log"

cd "$REPO_ROOT"

if [[ "${1:-}" == "onboard-test-wallet" ]]; then
  shift
  exec node scripts/onboard-test-wallet.js "$@"
fi

exec node wallet-cli.js "$@"
