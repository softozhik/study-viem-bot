import "dotenv/config";
import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

const STUDY_TOKEN_ADDRESS = "0x209D6d1050D5F400dC020fCeed1E72741015da66";
const VAULT_ADDRESS = "0x4Ede20c6cbeb9Ea5751a3346849559A27d574da2";

const tokenAbi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
]);

const vaultAbi = parseAbi([
  "function deposits(address user) view returns (uint256)",
  "function deposit(uint256 amount)",
  "function withdraw(uint256 amount)",
  "error ZeroAmount()",
  "error InsufficientDeposit(uint256 available, uint256 requested)",
]);

const rawKey = process.env.DEV_PRIVATE_KEY;
if (!rawKey || !rawKey.startsWith("0x")) {
  throw new Error("Задайте DEV_PRIVATE_KEY в файле .env");
}

const account = privateKeyToAccount(rawKey as `0x${string}`);
const publicClient = createPublicClient({ chain: sepolia, transport: http() });
const walletClient = createWalletClient({ account, chain: sepolia, transport: http() });

async function main() {
  const depositAmount = parseUnits("5", 18);

  // 1. Проверяем allowance и делаем approve только если нужно
  const currentAllowance = await publicClient.readContract({
    address: STUDY_TOKEN_ADDRESS,
    abi: tokenAbi,
    functionName: "allowance",
    args: [account.address, VAULT_ADDRESS],
  });

  if (currentAllowance < depositAmount) {
    console.log("Делаю approve для TokenVault...");
    const { request } = await publicClient.simulateContract({
      address: STUDY_TOKEN_ADDRESS,
      abi: tokenAbi,
      functionName: "approve",
      args: [VAULT_ADDRESS, depositAmount],
      account,
    });
    const hash = await walletClient.writeContract(request);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("Approve reverted");
    console.log("Approve подтверждён:", `https://sepolia.etherscan.io/tx/${hash}`);
  } else {
    console.log("Allowance уже достаточный, approve пропускаем.");
  }

  // 2. Депозит 5 STUDY в TokenVault
  console.log("Отправляю deposit(5 STUDY)...");
  const { request: depositReq } = await publicClient.simulateContract({
    address: VAULT_ADDRESS,
    abi: vaultAbi,
    functionName: "deposit",
    args: [depositAmount],
    account,
  });
  const depositHash = await walletClient.writeContract(depositReq);
  const depositReceipt = await publicClient.waitForTransactionReceipt({ hash: depositHash });
  if (depositReceipt.status !== "success") throw new Error("Deposit reverted");
  console.log("Deposit подтверждён:", `https://sepolia.etherscan.io/tx/${depositHash}`);

  let vaultBalance = await publicClient.readContract({
    address: VAULT_ADDRESS,
    abi: vaultAbi,
    functionName: "deposits",
    args: [account.address],
  });
  console.log("Депозит в Vault после deposit:", formatUnits(vaultBalance, 18), "STUDY");

  const withdrawAmount = parseUnits("2", 18);
  const { request: withdrawReq } = await publicClient.simulateContract({
    address: VAULT_ADDRESS,
    abi: vaultAbi,
    functionName: "withdraw",
    args: [withdrawAmount],
    account,
  });
  const withdrawHash = await walletClient.writeContract(withdrawReq);
  const withdrawReceipt = await publicClient.waitForTransactionReceipt({ hash: withdrawHash });
  if (withdrawReceipt.status !== "success") throw new Error("Withdraw reverted");
  console.log("Withdraw подтверждён:", `https://sepolia.etherscan.io/tx/${withdrawHash}`);

  vaultBalance = await publicClient.readContract({
    address: VAULT_ADDRESS,
    abi: vaultAbi,
    functionName: "deposits",
    args: [account.address],
  });
  console.log("Депозит в Vault после withdraw:", formatUnits(vaultBalance, 18), "STUDY");

 try {
    const { request: withdrawReq2 } = await publicClient.simulateContract({
      address: VAULT_ADDRESS,
      abi: vaultAbi,
      functionName: "withdraw",
      args: [parseUnits("100", 18)],
      account,
    });
    await walletClient.writeContract(withdrawReq2);
  } catch (err) {
    if (err instanceof BaseError) {
      const revertError = err.walk((e) => e instanceof ContractFunctionRevertedError);
      if (revertError instanceof ContractFunctionRevertedError) {
        console.log("Поймана ошибка контракта:", revertError.data?.errorName, revertError.data?.args);
      }
    }
  }
}

main().catch(console.error);