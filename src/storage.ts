import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Address } from "viem";

// Similar to Map<String, List<Address>> in Java: chatId is the key and the address list is the value
export type WatchlistStore = Record<string, Address[]>;

const DATA_DIR = path.resolve("data");
const WATCHLIST_FILE = path.join(DATA_DIR, "watchlist.json");

export async function loadWatchlist(): Promise<WatchlistStore> {
  try {
    const raw = await readFile(WATCHLIST_FILE, "utf-8");
    return JSON.parse(raw) as WatchlistStore;
  } catch (error) {
    // If the file does not exist yet (first launch), return an empty dictionary
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return {};
    }
    throw error;
  }
}

async function saveWatchlist(store: WatchlistStore): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(WATCHLIST_FILE, JSON.stringify(store, null, 2), "utf-8");
}

export async function getWatchAddresses(chatId: string): Promise<Address[]> {
  const store = await loadWatchlist();
  return store[chatId] ?? [];
}

export async function addWatchAddress(
  chatId: string,
  address: Address
): Promise<boolean> {
  const store = await loadWatchlist();
  const list = store[chatId] ?? [];

  if (list.includes(address)) {
    return false; // already being watched
  }

  store[chatId] = [...list, address];
  await saveWatchlist(store);
  return true;
}

export async function removeWatchAddress(
  chatId: string,
  address: Address
): Promise<boolean> {
  const store = await loadWatchlist();
  const list = store[chatId] ?? [];

  if (!list.includes(address)) {
    return false; // the address was not present
  }

  store[chatId] = list.filter((item) => item !== address);
  await saveWatchlist(store);
  return true;
}