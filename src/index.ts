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
  const [name, symbol, decimals, totalSupply, balance] = await client.multicall(
    {
      allowFailure: false,
      contracts: [
        {
          address: STUDY_TOKEN_ADDRESS,
          abi: studyTokenAbi,
          functionName: "name",
        },
        {
          address: STUDY_TOKEN_ADDRESS,
          abi: studyTokenAbi,
          functionName: "symbol",
        },
        {
          address: STUDY_TOKEN_ADDRESS,
          abi: studyTokenAbi,
          functionName: "decimals",
        },
        {
          address: STUDY_TOKEN_ADDRESS,
          abi: studyTokenAbi,
          functionName: "totalSupply",
        },
        {
          address: STUDY_TOKEN_ADDRESS,
          abi: studyTokenAbi,
          functionName: "balanceOf",
          args: [MY_WALLET],
        },
      ],
    },
  );

  console.log(`\nИнформация о токене StudyToken (${STUDY_TOKEN_ADDRESS}):`);
  console.log(`- Название: ${name}`);
  console.log(`- Символ: ${symbol}`);
  console.log(`- Десятичные разряды: ${decimals}`);
  console.log(
    `- Общий выпуск: ${formatUnits(totalSupply, decimals)} ${symbol}`,
  );
  console.log(
    `- Баланс кошелька ${MY_WALLET}: ${formatUnits(balance, decimals)} ${symbol}`,
  );

  console.log(
    "Слушаю новые переводы StudyToken в реальном времени (Ctrl+C для выхода)...",
  );

  let lastBlock = await client.getBlockNumber();
  let isChecking = false; // защита от наложения запросов, если RPC задумается

  console.log(
    `\n\nСлушаю новые переводы ${symbol} (Ctrl+C для выхода)...`,
  );

  client.watchBlocks({
    pollingInterval: 6_000,
    onBlock: async (block) => {
      if (block.number === null || block.number <= lastBlock || isChecking) {
        return;
      }

      isChecking = true;
      try {
        const logs = await getLogsInChunks(lastBlock + 1n, block.number);
        for (const log of logs) {
          console.log(
            `[LIVE Блок ${log.blockNumber}] ${log.args.from} -> ${log.args.to}: ${formatUnits(
              log.args.value ?? 0n,
              decimals,
            )} ${symbol} (tx: ${log.transactionHash})`,
          );
        }
        lastBlock = block.number;
      } finally {
        isChecking = false;
      }
    },
    onError: (error) => {
      console.error("Ошибка мониторинга:", error.message);
    },
  });
}
main().catch(console.error);

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

// Небольшая пауза (как Thread.sleep в Java), чтобы бесплатный RPC не забанил за частые запросы (HTTP 429)
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getLogsInChunks(fromBlock: bigint, toBlock: bigint) {
  const CHUNK_SIZE = 900n;
  const allLogs = [];

  for (let start = fromBlock; start <= toBlock; start += CHUNK_SIZE) {
    const end =
      start + CHUNK_SIZE - 1n > toBlock ? toBlock : start + CHUNK_SIZE - 1n;

    // console.log(`Сканирую блоки ${start}..${end}...`);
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
