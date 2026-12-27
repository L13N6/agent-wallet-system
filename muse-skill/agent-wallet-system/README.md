# Agent Wallet System — Muse Assistant Custom Skill

Version: 0.1.0

This is a Muse custom-skill package, not the Agent Wallet System runtime and not a wallet connector. It gives Muse a consistent playbook for inspecting the project, explaining chain support, reviewing transaction details, and respecting Muse's signing permissions.

## Contents

- `SKILL.md` — main instructions loaded by Muse.
- `skill.yaml` — Muse custom-skill catalog metadata.
- `references/capabilities.md` — current project capability versus Muse integration boundary.
- `references/muse-security-boundary.md` — runtime, privileged-worker, credential, and Sentinel model.

## Install in Muse

Give Muse this ZIP and ask it to:

> Inspect this ZIP, then install only the `agent-wallet-system` custom skill into the appropriate Muse custom-skills folder. Verify that the skill is discoverable and readable. Do not install wallet binaries, create or import a wallet, connect a signer, configure a custom connector, or attempt a transaction. Report exactly which files were installed.

Muse's own current environment determines the supported skill installation method and path. Community examples commonly use `~/workspace/custom-skills/agent-wallet-system/` with both `SKILL.md` and `skill.yaml`; Muse should verify its active layout rather than assume it.

## Important limitation

A skill is instructions, not a privileged connector. This package cannot grant access to Muse's host-side privileged workers, credential service, or Sentinel permission system. It intentionally does not contain a local signer, wallet generator, remote signer API configuration, or private-key material. Installing the skill does not make wallet signing available.

Project source: https://github.com/L13N6/agent-wallet-system
