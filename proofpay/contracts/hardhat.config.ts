import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";
import fs from "fs";
import path from "path";

// Load proofpay/contracts/.env if present (without requiring an external dotenv package).
const envPath = path.resolve(__dirname, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const rpcUrl = process.env.RPC_URL?.trim();
const deployerKey = process.env.DEPLOYER_PRIVATE_KEY?.trim();
const etherscanApiKey = process.env.ETHERSCAN_API_KEY?.trim();

// Sepolia is used only when its settings are in the environment (never commit them):
//   SEPOLIA_RPC_URL=https://...  DEPLOYER_PRIVATE_KEY=0x...
const sepoliaUrl = process.env.SEPOLIA_RPC_URL;
const deployerKey = process.env.DEPLOYER_PRIVATE_KEY;

const config: HardhatUserConfig = {
  networks:
    sepoliaUrl && deployerKey
      ? { sepolia: { url: sepoliaUrl, accounts: [deployerKey], chainId: 11155111 } }
      : {},
  solidity: {
    version: "0.8.24",
    settings: {
      evmVersion: "cancun",
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    ...(rpcUrl
      ? {
          sepolia: {
            url: rpcUrl,
            chainId: 11155111,
            accounts: deployerKey ? [deployerKey] : [],
          },
        }
      : {}),
  },
  etherscan: {
    apiKey: etherscanApiKey ?? "",
  },
};

export default config;
