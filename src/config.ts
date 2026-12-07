import "dotenv/config";
import { type Address } from "viem";

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  throw new Error("Не задан BOT_TOKEN в файле .env");
}

export const config = {
  botToken: BOT_TOKEN,
  rpcUrl: process.env.RPC_URL || undefined,
  studyTokenAddress: "0x209D6d1050D5F400dC020fCeed1E72741015da66" as Address,
  vaultAddress: "0x4Ede20c6cbeb9Ea5751a3346849559A27d574da2" as Address,
  defaultWallet: "0x83cc7D1712E17bF5E8Ee4b6E1ac21C83e22bAFC9" as Address,
  pollingIntervalMs: 12_000,
} as const;