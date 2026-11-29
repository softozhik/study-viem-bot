import {
  createPublicClient,
  http,
  parseAbi,
  parseAbiItem,
  formatUnits,
} from "viem";
import { sepolia } from "viem/chains";

const STUDY_TOKEN_ADDRESS = "0x209D6d1050D5F400dC020fCeed1E72741015da66";
const MY_WALLET = "0x83cc7D1712E17bF5E8Ee4b6E1ac21C83e22bAFC9";

const studyTokenAbi = parseAbi([
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address owner) view returns (uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

const client = createPublicClient({
  chain: sepolia,
  transport: http(), // использует встроенный публичный RPC для Sepolia
});

async function main() {
  // Здесь вызываем client.readContract(...) и client.getLogs(...)
  const name = await client.readContract({
    abi: studyTokenAbi,
    address: STUDY_TOKEN_ADDRESS,
    functionName: "name",
  });
  console.log("Token Name:", name);

  const symbol = await client.readContract({
    abi: studyTokenAbi,
    address: STUDY_TOKEN_ADDRESS,
    functionName: "symbol",
  });
  console.log("Token Symbol:", symbol);

  const decimals = await client.readContract({
    abi: studyTokenAbi,
    address: STUDY_TOKEN_ADDRESS,
    functionName: "decimals",
  });
  console.log("Token Decimals:", decimals);

  const totalSupply = await client.readContract({
    abi: studyTokenAbi,
    address: STUDY_TOKEN_ADDRESS,
    functionName: "totalSupply",
  });
  console.log("Total Supply:", formatUnits(totalSupply, decimals));

  const balance = await client.readContract({
    abi: studyTokenAbi,
    address: STUDY_TOKEN_ADDRESS,
    functionName: "balanceOf",
    args: [MY_WALLET],
  });
  console.log("My Wallet Balance:", formatUnits(balance, decimals));

  const logs = await getLogsInChunks(11929714n, 11978717n); // подставьте ваши точные блоки

  for (const log of logs) {
    console.log(
      `[Блок ${log.blockNumber}] ${log.args.from} -> ${log.args.to}: ${formatUnits(log.args.value ?? 0n, decimals)} ${symbol} (tx: ${log.transactionHash})`,
    );
  }
}

main().catch(console.error);

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);

// Небольшая пауза (как Thread.sleep в Java), чтобы бесплатный RPC не забанил за частые запросы (HTTP 429)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getLogsInChunks(fromBlock: bigint, toBlock: bigint) {
  const CHUNK_SIZE = 900n;
  const allLogs = [];

  for (let start = fromBlock; start <= toBlock; start += CHUNK_SIZE) {
    const end = start + CHUNK_SIZE - 1n > toBlock ? toBlock : start + CHUNK_SIZE - 1n;

    console.log(`Сканирую блоки ${start}..${end}...`);
    const chunk = await client.getLogs({
      address: STUDY_TOKEN_ADDRESS,
      event: transferEvent,
      fromBlock: start,
      toBlock: end,
    });

    allLogs.push(...chunk);
    await sleep(120); // 120 мс паузы между запросами
  }

  return allLogs;
}
