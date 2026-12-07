import {
  BaseError,
  ContractFunctionRevertedError,
  createWalletClient,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { publicClient } from "./chain.js";
import { config } from "./config.js";

const tokenAbi = parseAbi([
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

if (!config.devPrivateKey || !config.devPrivateKey.startsWith("0x")) {
  throw new Error("Set DEV_PRIVATE_KEY in the .env file");
}

const account = privateKeyToAccount(config.devPrivateKey as `0x${string}`);
const walletClient = createWalletClient({
  account,
  chain: sepolia,
  transport: http(config.rpcUrl),
});

async function main() {
  const depositAmount = parseUnits("5", 18);

  // 1. Check the allowance and approve only if necessary
  const currentAllowance = await publicClient.readContract({
    address: config.studyTokenAddress,
    abi: tokenAbi,
    functionName: "allowance",
    args: [account.address, config.vaultAddress],
  });

  if (currentAllowance < depositAmount) {
    console.log("Approving TokenVault...");
    const { request } = await publicClient.simulateContract({
      address: config.studyTokenAddress,
      abi: tokenAbi,
      functionName: "approve",
      args: [config.vaultAddress, depositAmount],
      account,
    });
    const hash = await walletClient.writeContract(request);
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("Approve reverted");
    console.log(
      "Approve confirmed:",
      `https://sepolia.etherscan.io/tx/${hash}`,
    );
  } else {
    console.log("Allowance is sufficient; skipping approve.");
  }

  // 2. Deposit 5 STUDY into TokenVault
  console.log("Sending deposit(5 STUDY)...");
  const { request: depositReq } = await publicClient.simulateContract({
    address: config.vaultAddress,
    abi: vaultAbi,
    functionName: "deposit",
    args: [depositAmount],
    account,
  });
  const depositHash = await walletClient.writeContract(depositReq);
  const depositReceipt = await publicClient.waitForTransactionReceipt({
    hash: depositHash,
  });
  if (depositReceipt.status !== "success") throw new Error("Deposit reverted");
  console.log(
    "Deposit confirmed:",
    `https://sepolia.etherscan.io/tx/${depositHash}`,
  );

  let vaultBalance = await publicClient.readContract({
    address: config.vaultAddress,
    abi: vaultAbi,
    functionName: "deposits",
    args: [account.address],
  });
  console.log(
    "Vault deposit after deposit:",
    formatUnits(vaultBalance, 18),
    "STUDY",
  );

  const withdrawAmount = parseUnits("2", 18);
  const { request: withdrawReq } = await publicClient.simulateContract({
    address: config.vaultAddress,
    abi: vaultAbi,
    functionName: "withdraw",
    args: [withdrawAmount],
    account,
  });
  const withdrawHash = await walletClient.writeContract(withdrawReq);
  const withdrawReceipt = await publicClient.waitForTransactionReceipt({
    hash: withdrawHash,
  });
  if (withdrawReceipt.status !== "success")
    throw new Error("Withdraw reverted");
  console.log(
    "Withdraw confirmed:",
    `https://sepolia.etherscan.io/tx/${withdrawHash}`,
  );

  vaultBalance = await publicClient.readContract({
    address: config.vaultAddress,
    abi: vaultAbi,
    functionName: "deposits",
    args: [account.address],
  });
  console.log(
    "Vault deposit after withdraw:",
    formatUnits(vaultBalance, 18),
    "STUDY",
  );

  try {
    const { request: withdrawReq2 } = await publicClient.simulateContract({
      address: config.vaultAddress,
      abi: vaultAbi,
      functionName: "withdraw",
      args: [parseUnits("100", 18)],
      account,
    });
    await walletClient.writeContract(withdrawReq2);
  } catch (err) {
    if (err instanceof BaseError) {
      const revertError = err.walk(
        (e) => e instanceof ContractFunctionRevertedError,
      );
      if (revertError instanceof ContractFunctionRevertedError) {
        console.log(
          "Contract error caught:",
          revertError.data?.errorName,
          revertError.data?.args,
        );
      }
    }
  }
}

main().catch(console.error);
