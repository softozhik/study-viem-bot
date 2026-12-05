import "dotenv/config";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseUnits,
  formatEther,
  formatUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

const STUDY_TOKEN_ADDRESS = "0x209D6d1050D5F400dC020fCeed1E72741015da66";
const RECIPIENT = "0x066eAF849f182A352deC7Ee332E9F71CCd31CFcC";

const abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

const rawKey = process.env.DEV_PRIVATE_KEY;
if (!rawKey || !rawKey.startsWith("0x")) {
  throw new Error("Задайте DEV_PRIVATE_KEY (начинается с 0x) в файле .env");
}

const account = privateKeyToAccount(rawKey as `0x${string}`);

const publicClient = createPublicClient({
  chain: sepolia,
  transport: http(),
});

const walletClient = createWalletClient({
  account,
  chain: sepolia,
  transport: http(),
});

async function main() {
  console.log("Dev-кошелёк:", account.address);

  const ethBalance = await publicClient.getBalance({ address: account.address });
  const studyBalance = await publicClient.readContract({
    address: STUDY_TOKEN_ADDRESS,
    abi,
    functionName: "balanceOf",
    args: [account.address],
  });

  console.log("ETH:", formatEther(ethBalance));
  console.log("STUDY:", formatUnits(studyBalance, 18));

  const amountToSend = parseUnits("1", 18);
  if (ethBalance === 0n || studyBalance < amountToSend) {
    throw new Error("Пополните dev-кошелёк тестовыми Sepolia ETH и STUDY!");
  }

  // 1. Бесплатная симуляция перед отправкой
  const { request } = await publicClient.simulateContract({
    address: STUDY_TOKEN_ADDRESS,
    abi,
    functionName: "transfer",
    args: [RECIPIENT, amountToSend],
    account,
  });

  const hash = await walletClient.writeContract(request);
  console.log("Хеш транзакции:", `https://sepolia.etherscan.io/tx/${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  if(receipt.status !== "success") {
    throw new Error("Транзакция откатилась (reverted)");
  }
  
  console.log("Статус транзакции:", receipt.status);
  console.log("Номер блока:", receipt.blockNumber);
}

main().catch(console.error);