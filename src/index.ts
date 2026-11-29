import "dotenv/config";
import { Bot } from "grammy";
import {
  createPublicClient,
  http,
  parseAbi,
  parseAbiItem,
  formatUnits,
} from "viem";
import { sepolia } from "viem/chains";

const STUDY_TOKEN_ADDRESS = "0x209D6d1050D5F400dC020fCeed1E72741015da66";
// const STUDY_TOKEN_ADDRESS = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"; // адрес тестового Sepolia USDC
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

const BOT_TOKEN = process.env.BOT_TOKEN;
if (!BOT_TOKEN) {
  throw new Error("Не задан BOT_TOKEN в файле .env");
}
const CHAT_ID = process.env.CHAT_ID;

const bot = new Bot(BOT_TOKEN);

async function main() {
  // Команда /start — заодно подсказывает ваш Chat ID для .env
  bot.command("start", async (ctx) => {
    await ctx.reply(
      `Привет! Я бот мониторинга StudyToken (Sepolia).\n` +
        `Ваш Chat ID: ${ctx.chat.id}\n\n` +
        `Команды:\n/balance — текущий баланс и данные токена`,
    );
  });

  // Команда /balance — читает актуальные данные из Sepolia
  bot.command("balance", async (ctx) => {
    const stats = await getStudyTokenStats();
    await ctx.reply(
      `Токен: ${stats.name} (${stats.symbol})\n` +
        `Общий выпуск: ${formatUnits(stats.totalSupply, stats.decimals)} ${stats.symbol}\n` +
        `Кошелёк ${MY_WALLET}:\n` +
        `Баланс: ${formatUnits(stats.balance, stats.decimals)} ${stats.symbol}`,
    );
  });

  bot.catch((err) => {
    console.error("Ошибка Telegram-бота:", err.message);
  });

  // Получаем метаданные для форматирования фоновых логов
  const { symbol, decimals } = await getStudyTokenStats();
  let lastBlock = await client.getBlockNumber();
  let isChecking = false;

  console.log(`Старт мониторинга с блока ${lastBlock}...`);

  // Запускаем слушатель блокчейна ДО bot.start()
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
          const amount = formatUnits(log.args.value ?? 0n, decimals);
          const text =
            `Новый перевод ${symbol}!\n` +
            `Блок: ${log.blockNumber}\n` +
            `От: ${log.args.from}\n` +
            `Кому: ${log.args.to}\n` +
            `Сумма: ${amount} ${symbol}\n` +
            `https://sepolia.etherscan.io/tx/${log.transactionHash}`;

          console.log(text);

          // Если CHAT_ID указан в .env — отправляем алерт в Telegram
          if (CHAT_ID) {
            await bot.api.sendMessage(CHAT_ID, text);
          }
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

  // В самом конце запускаем Telegram-бота
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Telegram-бот @${botInfo.username} запущен!`);
    },
  });
}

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

async function getStudyTokenStats() {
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

  return { name, symbol, decimals, totalSupply, balance };
}
main().catch(console.error);
