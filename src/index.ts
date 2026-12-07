import { Bot, InlineKeyboard } from "grammy";
import { formatUnits, getAddress, isAddress, type Address } from "viem";
import {
  getLogsInChunks,
  getTokenMetadata,
  getWalletTokenBalance,
  publicClient,
  type TokenMetadata,
} from "./chain.js";
import { config } from "./config.js";
import {
  addWatchAddress,
  getWatchAddresses,
  loadWatchlist,
  removeWatchAddress,
} from "./storage.js";

const bot = new Bot(config.botToken);

async function main() {
  const metadata = await getTokenMetadata();

  // Команда /start — заодно подсказывает ваш Chat ID для .env
  await bot.api.setMyCommands([
    { command: "start", description: "Запуск и список команд" },
    { command: "balance", description: "Баланс токена (опционально адрес)" },
    { command: "watch", description: "Подписаться на переводы адреса" },
    { command: "unwatch", description: "Отписаться от адреса" },
    { command: "list", description: "Мои отслеживаемые адреса" },
  ]);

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
    let targetWallet: Address = config.defaultWallet;

    if (input.length > 0) {
      if (!isAddress(input)) {
        await ctx.reply(
          "Некорректный адрес. Пример:\n/balance " + config.defaultWallet,
        );
        return;
      }
      targetWallet = getAddress(input);
    }

    const { text, keyboard } = await buildBalanceMessage(
      targetWallet,
      metadata,
    );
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
      metadata,
    );
    await ctx.editMessageText(text, { reply_markup: keyboard });
  });

  // Команда /watch — добавляет адрес в watchlist
  bot.command("watch", async (ctx) => {
    const input = ctx.match.trim();
    if (!input || !isAddress(input)) {
      await ctx.reply(
        "Некорректный адрес. Пример:\n/watch " + config.defaultWallet,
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
        "Некорректный адрес. Пример:\n/unwatch " + config.defaultWallet,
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

  // Инициализация мониторинга блоков
  let lastBlock = await publicClient.getBlockNumber();
  let isChecking = false;

  console.log(`Старт мониторинга с блока ${lastBlock}...`);

  // Запускаем слушатель блокчейна ДО bot.start()
  const unwatch = publicClient.watchBlocks({
    pollingInterval: config.pollingIntervalMs,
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
            const amount = formatUnits(log.args.value ?? 0n, metadata.decimals);
            const text =
              `Новый перевод ${metadata.symbol}!\n` +
              `Блок: ${log.blockNumber}\n` +
              `От: ${log.args.from}\n` +
              `Кому: ${log.args.to}\n` +
              `Сумма: ${amount} ${metadata.symbol}\n` +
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

  const shutdown = async () => {
    console.log("\nОстанавливаю бота...");
    unwatch();
    await bot.stop();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  // В самом конце запускаем Telegram-бота
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Telegram-бот @${botInfo.username} запущен!`);
    },
  });
}

async function buildBalanceMessage(wallet: Address, metadata: TokenMetadata) {
  const balance = await getWalletTokenBalance(wallet);
  const time = new Date().toLocaleTimeString("ru-RU");

  const text =
    `Токен: ${metadata.name} (${metadata.symbol})\n` +
    `Общий выпуск: ${formatUnits(metadata.totalSupply, metadata.decimals)} ${metadata.symbol}\n` +
    `Кошелёк: ${wallet}\n` +
    `Баланс: ${formatUnits(balance, metadata.decimals)} ${metadata.symbol}\n\n` +
    `Обновлено: ${time}`;

  const keyboard = new InlineKeyboard()
    .text("🔄 Обновить", `bal:${wallet}`)
    .url(
      "📊 Ссылка на Etherscan",
      `https://sepolia.etherscan.io/address/${wallet}`,
    );
  return { text, keyboard };
}

main().catch(console.error);
