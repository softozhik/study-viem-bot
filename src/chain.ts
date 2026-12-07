import {
  createPublicClient,
  http,
  parseAbi,
  parseAbiItem,
  type Address,
  type PublicClient,
} from "viem";
import { sepolia } from "viem/chains";
import { config } from "./config.js";

export const studyTokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export const publicClient: PublicClient = createPublicClient({
  chain: sepolia,
  transport: http(config.rpcUrl),
});

export interface TokenMetadata {
  name: string;
  symbol: string;
  decimals: number;
  totalSupply: bigint;
}

export async function getTokenMetadata(): Promise<TokenMetadata> {
  const [name, symbol, decimals, totalSupply] = await publicClient.multicall({
    allowFailure: false,
    contracts: [
      { address: config.studyTokenAddress, abi: studyTokenAbi, functionName: "name" },
      { address: config.studyTokenAddress, abi: studyTokenAbi, functionName: "symbol" },
      { address: config.studyTokenAddress, abi: studyTokenAbi, functionName: "decimals" },
      { address: config.studyTokenAddress, abi: studyTokenAbi, functionName: "totalSupply" },
    ],
  });

  return { name, symbol, decimals, totalSupply };
}

export async function getWalletTokenBalance(wallet: Address): Promise<bigint> {
  return publicClient.readContract({
    address: config.studyTokenAddress,
    abi: studyTokenAbi,
    functionName: "balanceOf",
    args: [wallet],
  });
}

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

// Небольшая пауза (как Thread.sleep в Java), чтобы бесплатный RPC не забанил за частые запросы (HTTP 429)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function getLogsInChunks(fromBlock: bigint, toBlock: bigint) {
  const CHUNK_SIZE = 900n;
  const allLogs = [];

  for (let start = fromBlock; start <= toBlock; start += CHUNK_SIZE) {
    const end =
      start + CHUNK_SIZE - 1n > toBlock ? toBlock : start + CHUNK_SIZE - 1n;

    // console.log(`Сканирую блоки ${start}..${end}...`);
    const chunk = await publicClient.getLogs({
      address: config.studyTokenAddress,
      event: transferEvent,
      fromBlock: start,
      toBlock: end,
    });

    allLogs.push(...chunk);
    await sleep(120); // 120 мс паузы между запросами
  }

  return allLogs;
}