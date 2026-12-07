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
  if (!config.botToken) {
    throw new Error("Missing BOT_TOKEN in .env");
  }
  const bot = new Bot(config.botToken);

  const metadata = await getTokenMetadata();

  // /start command — also displays your Chat ID for the .env file
  await bot.api.setMyCommands([
    { command: "start", description: "Start bot and list commands" },
    { command: "balance", description: "Token balance (optional address)" },
    { command: "watch", description: "Watch an address for transfers" },
    { command: "unwatch", description: "Stop watching an address" },
    { command: "list", description: "My watched addresses" },
  ]);

  bot.command("start", async (ctx) => {
    await ctx.reply(
      `Hello! I am the StudyToken (Sepolia) monitoring bot.\n` +
        `Your Chat ID: ${ctx.chat.id}\n\n` +
        `Commands:\n/balance — current balance and token data\n` +
        `/watch <address> — add an address to the watchlist\n` +
        `/unwatch <address> — remove an address from the watchlist\n` +
        `/list — show the current watchlist`,
    );
  });

  // /balance command — reads current data from Sepolia
  bot.command("balance", async (ctx) => {
    const input = ctx.match.trim();
    let targetWallet: Address = config.defaultWallet;

    if (input.length > 0) {
      if (!isAddress(input)) {
        await ctx.reply(
          "Invalid address. Example:\n/balance " + config.defaultWallet,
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
      await ctx.answerCallbackQuery({ text: "Invalid address" });
      return;
    }

    await ctx.answerCallbackQuery({ text: "Refreshing..." });
    const { text, keyboard } = await buildBalanceMessage(
      getAddress(rawAddress),
      metadata,
    );
    await ctx.editMessageText(text, { reply_markup: keyboard });
  });

  // /watch command — adds an address to the watchlist
  bot.command("watch", async (ctx) => {
    const input = ctx.match.trim();
    if (!input || !isAddress(input)) {
      await ctx.reply(
        "Invalid address. Example:\n/watch " + config.defaultWallet,
      );
      return;
    }

    const address = getAddress(input);
    const added = await addWatchAddress(ctx.chat.id.toString(), address);
    if (added) {
      await ctx.reply(`Address ${address} added to the watchlist.`);
    } else {
      await ctx.reply(`Address ${address} is already being watched.`);
    }
  });

  // /unwatch command — removes an address from the watchlist
  bot.command("unwatch", async (ctx) => {
    const input = ctx.match.trim();
    if (!input || !isAddress(input)) {
      await ctx.reply(
        "Invalid address. Example:\n/unwatch " + config.defaultWallet,
      );
      return;
    }

    const address = getAddress(input);
    const removed = await removeWatchAddress(ctx.chat.id.toString(), address);
    if (removed) {
      await ctx.reply(`Address ${address} removed from the watchlist.`);
    } else {
      await ctx.reply(`Address ${address} was not found in the watchlist.`);
    }
  });

  // /list command — shows the current watchlist
  bot.command("list", async (ctx) => {
    const addresses = await getWatchAddresses(ctx.chat.id.toString());
    if (addresses.length === 0) {
      await ctx.reply("Your watchlist is empty.");
    } else {
      await ctx.reply("Your watchlist:\n" + addresses.join("\n"));
    }
  });

  // Initialize block monitoring
  let lastBlock = await publicClient.getBlockNumber();
  let isChecking = false;

  console.log(`Starting monitoring from block ${lastBlock}...`);

  // Start the blockchain listener before bot.start()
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
              `New ${metadata.symbol} transfer!\n` +
              `Block: ${log.blockNumber}\n` +
              `From: ${log.args.from}\n` +
              `To: ${log.args.to}\n` +
              `Amount: ${amount} ${metadata.symbol}\n` +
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
                    `Failed to send notification to chat ${chatId}:`,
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
      console.error("Monitoring error:", error.message);
    },
  });

  bot.catch((err) => {
    console.error("Telegram bot error:", err.message);
  });

  const shutdown = async () => {
    console.log("\nStopping bot...");
    unwatch();
    await bot.stop();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  // Start the Telegram bot last
  await bot.start({
    onStart: (botInfo) => {
      console.log(`Telegram bot @${botInfo.username} is running!`);
    },
  });
}

async function buildBalanceMessage(wallet: Address, metadata: TokenMetadata) {
  const balance = await getWalletTokenBalance(wallet);
  const time = new Date().toLocaleTimeString("en-GB");

  const text =
    `Token: ${metadata.name} (${metadata.symbol})\n` +
    `Total supply: ${formatUnits(metadata.totalSupply, metadata.decimals)} ${metadata.symbol}\n` +
    `Wallet: ${wallet}\n` +
    `Balance: ${formatUnits(balance, metadata.decimals)} ${metadata.symbol}\n\n` +
    `Updated: ${time}`;

  const keyboard = new InlineKeyboard()
    .text("🔄 Refresh", `bal:${wallet}`)
    .url(
      "📊 View on Etherscan",
      `https://sepolia.etherscan.io/address/${wallet}`,
    );
  return { text, keyboard };
}

main().catch(console.error);
