# Muse.ai integration — optional remote agent signer

> This guide describes the optional remote-backend architecture. It is not required for Muse Code workspace mode. When wallet data must stay inside the Muse project and no separate VPS is desired, use [INSTALL-MUSE-WORKSPACE.md](INSTALL-MUSE-WORKSPACE.md) instead.

This is **not an installation inside the Muse workspace**. Muse is the agent runtime and connector client. The Agent Wallet System signer runs on a separate host controlled by the wallet operator (for example, a dedicated VPS or private cloud runtime). The private key, encrypted wallet store, password provider, policy and audit log stay on that signer host.

The model does not receive a private key, recovery phrase, wallet-store password, decrypted wallet object or raw signed transaction. **The Agent Wallet System backend signs and broadcasts transactions itself. The user does not connect MetaMask or sign each transaction with a personal wallet.** Muse Sentinel's per-use Allow once / Deny prompt is the authorization gate for the Sensitive Write operation; it is not a wallet-signature request.

## Architecture

```text
Muse agent workspace
  └─ OpenAPI connector + opaque bearer credential only
       │ HTTPS
       ▼
Agent Wallet System API (separate VPS / private cloud)
  ├─ transaction-intent validation
  ├─ wallet policy + daily spend reservation
  ├─ isolated EVM signer
  ├─ encrypted wallet store on persistent signer disk
  └─ audit log + transaction-intent database
       │
       ▼
EVM network (Sepolia for initial testing)
```

Do not clone this repository into the Muse workspace. Do not generate a wallet there. Do not place wallet files, private keys, seed phrases, master passwords or signer credentials in Muse files or prompts.

## 1. Provision the remote signer host

Use a separate VPS/private runtime with Node.js 22 or newer. Clone and test the repository on that host—not inside Muse:

```bash
git clone https://github.com/L13N6/agent-wallet-system.git
cd agent-wallet-system
npm ci --ignore-scripts
npm run test:all
```

Create a dedicated service account and persistent, owner-only data directory. Example for a Linux host (adapt the account and paths to the host's administration policy):

```bash
sudo useradd --system --create-home --home-dir /var/lib/agent-wallet --shell /usr/sbin/nologin agentwallet
sudo install -d -o agentwallet -g agentwallet -m 0700 /var/lib/agent-wallet/data
```

The remote signer uses these paths:

```text
AGENT_WALLET_STORE=/var/lib/agent-wallet/data/wallets.enc
AGENT_WALLET_POLICY=/var/lib/agent-wallet/data/policy.json
AGENT_WALLET_AUDIT_LOG=/var/lib/agent-wallet/data/audit.log
```

These paths belong to the separate signer host. They must not point to the Muse workspace.

## 2. Create the agent's Sepolia wallet on the signer host

Run the onboarding command in an authenticated SSH terminal on the signer host as the dedicated service account. Set the three storage paths in that same process environment:

```bash
sudo -u agentwallet env \
  AGENT_WALLET_STORE=/var/lib/agent-wallet/data/wallets.enc \
  AGENT_WALLET_POLICY=/var/lib/agent-wallet/data/policy.json \
  AGENT_WALLET_AUDIT_LOG=/var/lib/agent-wallet/data/audit.log \
  npm run onboard:test-wallet -- muse-sepolia ethereum-sepolia
```

Enter the wallet-store master password directly into the hidden terminal prompt. Store the matching runtime password in the signer's protected secret manager (not in Muse). The onboarding script generates an EVM wallet, verifies the derived address, and reads that wallet's Sepolia portfolio. It does not print its private key or recovery phrase.

The resulting wallet is an **Agent Wallet System wallet**. The signer backend uses it to sign transactions after the Muse Sensitive Write gate and backend policy checks have passed. It is not a wallet that the user needs to import into a browser extension or sign from.

## 3. Restrict the signer to an explicit wallet

The remote transaction handler must instantiate `createEvmIntentCallbacks()` with a non-empty `allowedWallets` list. For this dedicated Muse connector, allow only the wallet created above:

```javascript
const evmCallbacks = createEvmIntentCallbacks({
  allowedWallets: ['muse-sepolia'],
  getPassword: async ({ walletName, network, purpose }) =>
    secretProvider.getWalletStorePassword({ walletName, network, purpose })
});
```

The adapter rejects any other wallet name before reading the signer secret. Do not reuse this signer instance for unrelated agents or wallets. Create a separately configured backend identity and allowlist for each agent/wallet boundary.

The wallet-store master password must be retrieved by the remote backend from its secret manager. The API bearer token must be a different high-entropy credential. The API must never accept either credential or private-key material from a Muse request.

## 4. Deploy the transaction API outside Muse

Host the transaction handler on an HTTPS endpoint under your control. Wire the exported `createTransactionIntentService()`, `createAgentTransactionHandler()`, `createEvmIntentCallbacks()` and durable intent store in the backend runtime. The existing `createDynamoDbIntentStore()` can store intent state; it does not store wallet keys. Keep the encrypted wallet store and policy on persistent signer-host storage, and retrieve the master password from the host's secret manager.

For the Muse-only service, do not expose the EIP-191 owner-approval routes. The finalizer is authorized through Muse's Sensitive Write invocation, then the remote signer signs and broadcasts the immutable prepared transaction. The service constructor still requires a `verifyApproval` callback; use a verifier that always rejects if you do not expose wallet-signature approval routes.

The repository supplies the application handlers and integration interfaces, but it does **not** include a turnkey VPS installer, AWS SAM/CloudFormation stack, prebuilt hosted API endpoint, secret-manager implementation, or complete deployment automation. Those backend components must be deployed and tested before adding the connector in Muse. A local clone on the signer host does not create a public HTTPS API by itself.

## 5. Connect Muse to the remote signer

Submit `openapi/muse-connector.yaml` through Muse's Custom Connector process, replacing the example server URL with the remote backend's HTTPS URL.

Store the API bearer token only in Muse Secure Credentials Store. Do not paste it into chat, prompts, shell output or the OpenAPI document.

Request and verify these classifications:

| Operation | Muse classification | Effect |
|---|---|---|
| `POST /v1/transaction-intents` | Write | Prepares and reserves; does not sign or broadcast |
| `GET /v1/transaction-intents/{intentId}` | Read | Returns the exact transaction summary |
| `POST /v1/transaction-intents/{intentId}/execute` | Sensitive Write | Remote Agent Wallet System signs and broadcasts after Sentinel Allow once |

The finalizer must remain Sensitive Write and must never use Always allow. The user may Allow once or Deny in Muse; that is a Muse action authorization, **not** a request for the user to sign an EVM transaction. On Allow once, the signer backend signs using its own agent wallet and returns a transaction hash. On Deny, the backend must not be invoked and nothing is broadcast.

Muse's connector classification is controlled by the platform review. An OpenAPI description requesting Sensitive Write does not prove that Muse has approved that classification. Test that the tool actually presents the per-use Sentinel choice before using any funded wallet.

## 6. Security boundary and limitations

The backend trusts that Muse invokes the finalizer only after its Sentinel gate. The current public connector contract does not provide a cryptographic Sentinel receipt for the backend to verify. Therefore the backend also relies on the connector bearer credential remaining secret. Keep it narrowly scoped to this agent, protect and rotate it, rate-limit the HTTPS API, and keep wallet policy limits low. A stolen bearer credential could call the backend outside the Muse UI; do not treat Sentinel as a replacement for backend authentication or wallet policy.

Start on Ethereum Sepolia with a restrictive wallet policy, a recipient allowlist and low per-transaction/daily limits. The cloud transaction path currently supports EVM native-asset and ERC-20 transfers only. It does not enable cloud swaps, bridges, arbitrary contract execution, Solana, Sui or Bitcoin signing.

**Expected result:** Muse plans and requests wallet actions; the isolated Agent Wallet System signer owns the signing capability and submits approved transactions. Muse never stores or sees the wallet's private key, and the user does not manually sign each transaction.
