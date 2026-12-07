# StudyToken EVM Monitor & DeFi Bot

A production-structured Telegram bot and TypeScript Web3 toolkit built with **viem** and **grammy** for real-time ERC-20 monitoring and smart contract interaction on **Ethereum Sepolia**.

Companion smart contracts repository: [softozhik/solidity-foundry](https://github.com/softozhik/solidity-foundry).

![Bot Commands](docs/bot-start.png)
![Live Transfer Alert](docs/bot-alert.png)

## Features

- **Stateless Real-Time Event Monitoring:** Uses `watchBlocks` + chunked `getLogs` pagination (respecting strict public RPC block-range limits and avoiding unstable `eth_newFilter` state on load-balanced nodes).
- **Multi-User Watchlist:** Per-chat address subscriptions (`/watch`, `/unwatch`, `/list`) persisted to JSON storage (`data/watchlist.json`) with EIP-55 checksum normalization (`isAddress` / `getAddress`).
- **Interactive Telegram UI:** In-place message updates via `InlineKeyboard` callbacks (`🔄 Refresh`), direct Etherscan links, and registered bot command menu.
- **RPC Optimization:** Batches static token metadata (`name`, `symbol`, `decimals`, `totalSupply`) with `multicall` at startup and fetches only `balanceOf` on user requests.
- **DeFi Transaction Scripts (`WalletClient`):**
  - `src/send-test.ts`: Safe ERC-20 transfers using `simulateContract` -> `writeContract` -> `waitForTransactionReceipt`.
  - `src/vault-test.ts`: Full DeFi lifecycle against `TokenVault` (`allowance` check -> `approve` -> `deposit` -> `withdraw`) plus custom Solidity revert decoding (`InsufficientDeposit`) via `BaseError` and `ContractFunctionRevertedError`.
- **Graceful Shutdown:** Cleanly unsubscribes from block polling and stops the bot on `SIGINT` / `SIGTERM`.

## Tech Stack

- **Runtime & Language:** Node.js, TypeScript (`strict`, ESM)
- **Web3:** `viem` (`PublicClient`, `WalletClient`, `multicall`, `parseAbi`)
- **Telegram:** `grammy`
- **Smart Contracts (Sepolia):**
  - `StudyToken` (ERC-20): `0x209D6d1050D5F400dC020fCeed1E72741015da66`
  - `TokenVault`: `0x4Ede20c6cbeb9Ea5751a3346849559A27d574da2`

## Project Structure

```text
src/
├── config.ts      # Environment variables, contract addresses, polling config
├── chain.ts       # viem PublicClient, ABI, multicall metadata, chunked getLogs
├── storage.ts     # Persistent per-chat watchlist storage
├── index.ts       # Telegram bot handlers, inline callbacks, block watcher
├── send-test.ts   # Standalone WalletClient ERC-20 transfer script
└── vault-test.ts  # Standalone TokenVault DeFi flow & revert decoding script
```

## Bot Commands

| Command | Description |
| --- | --- |
| `/start` | Welcome message and command overview |
| `/balance [address]` | Check `STUDY` balance (defaults to configured wallet) with inline refresh |
| `/watch <address>` | Subscribe this chat to `Transfer` alerts for an address |
| `/unwatch <address>` | Unsubscribe an address |
| `/list` | Show all watched addresses for this chat |

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   Fill in `.env`:
   - `BOT_TOKEN` — Telegram bot token from `@BotFather`
   - `RPC_URL` *(optional)* — Custom Sepolia RPC URL (falls back to public RPC if empty)
   - `DEV_PRIVATE_KEY` *(optional, for `test:*` scripts only)* — Testnet-only wallet key

3. **Run in development mode:**
   ```bash
   npm run dev
   ```

4. **Typecheck & build for production:**
   ```bash
   npm run check
   npm run build
   npm start
   ```

5. **Run standalone transaction scripts:**
   ```bash
   npm run test:send
   npm run test:vault
   ```