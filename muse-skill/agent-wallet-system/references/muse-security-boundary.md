# Muse security boundary reference

Muse's published security architecture describes two domains within its Secure VM:

- The agent runtime cell contains the agent harness, workspace filesystem, and user-installed binaries/tools.
- Muse-managed host-side services include privileged connector workers, credential mediation, and Sentinel action/network permission controls.

A normal Node.js process or daemon launched from the workspace remains inside the runtime cell. Running a second process, moving a script to another workspace directory, or renaming a signer does not turn it into a Muse-managed privileged worker.

A custom skill is a set of instructions. It does not register a privileged worker, gain access to host-side credential storage, or override Sentinel.

Source: https://muse.ai/blog/security-and-safety-for-ai-agents-our-approach-with-muse

This skill does not assume that third-party custom skills have access to Muse's private connector-worker APIs. Use only documented, explicitly enabled Muse integrations and follow their permission classifications.
