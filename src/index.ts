import "dotenv/config";
import { Bot, InlineKeyboard } from "grammy";
import {
  createPublicClient,
  http,
  parseAbi,
  parseAbiItem,
  formatUnits,
  type Address,
  isAddress,
  getAddress,
} from "viem";
import { sepolia } from "viem/chains";
import {
  loadWatchlist,
  addWatchAddress,
  getWatchAddresses,
  removeWatchAddress,
} from "./storage.js";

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
const bot = new Bot(BOT_TOKEN);

async function main() {
  // Команда /start — заодно подсказывает ваш Chat ID для .env
  bot.command("start", async (ctx) => {
    await ctx.reply(
      `Привет! Я бот мониторинга StudyToken (Sepolia).\n` +
        `Ваш Chat ID: ${ctx.chat.id}\n\n` +
        `Команды:\n/balance — текущий баланс и данные токена\n` +
        `/watch <адрес> — добавить адрес в watchlist\n` +
        `/unwatch <адрес> — удалить адрес из watchlist\n` +
        `/list — показать текущий watchlist`,
    );
  });

  // Команда /balance — читает актуальные данные из Sepolia
  bot.command("balance", async (ctx) => {
    const input = ctx.match.trim();
    let targetWallet: Address = MY_WALLET;

    if (input.length > 0) {
      if (!isAddress(input)) {
        await ctx.reply(
          "Некорректный адрес. Пример:\n/balance 0x83cc7D1712E17bF5E8Ee4b6E1ac21C83e22bAFC9",
        );
        return;
      }
      targetWallet = getAddress(input);
    }

    const { text, keyboard } = await buildBalanceMessage(targetWallet);
    await ctx.reply(text, { reply_markup: keyboard });
  });

  bot.callbackQuery(/^bal:(.+)$/, async (ctx) => {
    const rawAddress = ctx.match[1];
    if (!rawAddress || !isAddress(rawAddress)) {
      await ctx.answerCallbackQuery({ text: "Некорректный адрес" });
      return;
    }

    await ctx.answerCallbackQuery({ text: "Обновляю..." });
    const { text, keyboard } = await buildBalanceMessage(
      getAddress(rawAddress),
    );
    await ctx.editMessageText(text, { reply_markup: keyboard });
  });

  // Команда /watch — добавляет адрес в watchlist
  bot.command("watch", async (ctx) => {
    const input = ctx.match.trim();
    if (!input || !isAddress(input)) {
      await ctx.reply(
        "Некорректный адрес. Пример:\n/watch 0x83cc7D1712E17bF5E8Ee4b6E1ac21C83e22bAFC9",
      );
      return;
    }

    const address = getAddress(input);
    const added = await addWatchAddress(ctx.chat.id.toString(), address);
    if (added) {
      await ctx.reply(`Адрес ${address} добавлен в watchlist.`);
    } else {
      await ctx.reply(`Адрес ${address} уже отслеживается.`);
    }
  });

  // Команда /unwatch — удаляет адрес из watchlist
  bot.command("unwatch", async (ctx) => {
    const input = ctx.match.trim();
    if (!input || !isAddress(input)) {
      await ctx.reply(
        "Некорректный адрес. Пример:\n/unwatch 0x83cc7D1712E17bF5E8Ee4b6E1ac21C83e22bAFC9",
      );
      return;
    }

    const address = getAddress(input);
    const removed = await removeWatchAddress(ctx.chat.id.toString(), address);
    if (removed) {
      await ctx.reply(`Адрес ${address} удалён из watchlist.`);
    } else {
      await ctx.reply(`Адрес ${address} не найден в watchlist.`);
    }
  });

  // Команда /list — показывает текущий watchlist
  bot.command("list", async (ctx) => {
    const addresses = await getWatchAddresses(ctx.chat.id.toString());
    if (addresses.length === 0) {
      await ctx.reply("Ваш watchlist пуст.");
    } else {
      await ctx.reply("Ваш watchlist:\n" + addresses.join("\n"));
    }
  });

  // Получаем метаданные для форматирования фоновых логов
  const { symbol, decimals } = await getStudyTokenStats(MY_WALLET);
  let lastBlock = await client.getBlockNumber();
  let isChecking = false;

  console.log(`Старт мониторинга с блока ${lastBlock}...`);

  // Запускаем слушатель блокчейна ДО bot.start()
  client.watchBlocks({
    pollingInterval: 12_000,
    onBlock: async (block) => {
      if (block.number === null || block.number <= lastBlock || isChecking) {
        return;
      }

      isChecking = true;
      try {
        const logs = await getLogsInChunks(lastBlock + 1n, block.number);
        if (logs.length > 0) {
          const store = await loadWatchlist();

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

            const from = log.args.from?.toLowerCase();
            const to = log.args.to?.toLowerCase();

            for (const [chatId, addresses] of Object.entries(store)) {
              const isWatched = addresses.some((addr) => {
                const lower = addr.toLowerCase();
                return lower === from || lower === to;
              });

              if (isWatched) {
                try {
                  await bot.api.sendMessage(chatId, text);
                } catch (err) {
                  console.error(
                    `Не удалось отправить уведомление в чат ${chatId}:`,
                    err,
                  );
                }
              }
            }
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

  bot.catch((err) => {
    console.error("Ошибка Telegram-бота:", err.message);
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

async function getStudyTokenStats(wallet: Address) {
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
          args: [wallet],
        },
      ],
    },
  );

  return { name, symbol, decimals, totalSupply, balance };
}

async function buildBalanceMessage(wallet: Address) {
  const stats = await getStudyTokenStats(wallet);
  const time = new Date().toLocaleTimeString("ru-RU");

  const text =
    `Токен: ${stats.name} (${stats.symbol})\n` +
    `Общий выпуск: ${formatUnits(stats.totalSupply, stats.decimals)} ${stats.symbol}\n` +
    `Кошелёк: ${wallet}\n` +
    `Баланс: ${formatUnits(stats.balance, stats.decimals)} ${stats.symbol}\n\n` +
    `Обновлено: ${time}`;

  const keyboard = new InlineKeyboard()
    .text("🔄 Обновить", `bal:${wallet}`)
    .url(
      "📊 Ссылка на Etherscan", `https://sepolia.etherscan.io/address/${wallet}`,
    );
  return { text, keyboard };
}

main().catch(console.error);
