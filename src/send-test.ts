import {
  createWalletClient,
  formatEther,
  formatUnits,
  http,
  parseAbi,
  parseUnits,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { publicClient } from "./chain.js";
import { config } from "./config.js";

const RECIPIENT = "0x066eAF849f182A352deC7Ee332E9F71CCd31CFcC";

const abi = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

if (!config.devPrivateKey || !config.devPrivateKey.startsWith("0x")) {
  throw new Error("Set DEV_PRIVATE_KEY (starting with 0x) in the .env file");
}

const account = privateKeyToAccount(config.devPrivateKey as `0x${string}`);

const walletClient = createWalletClient({
  account,
  chain: sepolia,
  transport: http(config.rpcUrl),
});

async function main() {
  console.log("Dev wallet:", account.address);

  const ethBalance = await publicClient.getBalance({
    address: account.address,
  });
  const studyBalance = await publicClient.readContract({
    address: config.studyTokenAddress,
    abi,
    functionName: "balanceOf",
    args: [account.address],
  });

  console.log("ETH:", formatEther(ethBalance));
  console.log("STUDY:", formatUnits(studyBalance, 18));

  const amountToSend = parseUnits("1", 18);
  if (ethBalance === 0n || studyBalance < amountToSend) {
    throw new Error(
      "Fund the dev wallet with Sepolia ETH and STUDY test tokens!",
    );
  }

  // 1. Free simulation before sending
  const { request } = await publicClient.simulateContract({
    address: config.studyTokenAddress,
    abi,
    functionName: "transfer",
    args: [RECIPIENT, amountToSend],
    account,
  });

  const hash = await walletClient.writeContract(request);
  console.log("Transaction:", `https://sepolia.etherscan.io/tx/${hash}`);

  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  if (receipt.status !== "success") {
    throw new Error("Transaction reverted");
  }

  console.log("Transaction status:", receipt.status);
  console.log("Block number:", receipt.blockNumber);
}

main().catch(console.error);
