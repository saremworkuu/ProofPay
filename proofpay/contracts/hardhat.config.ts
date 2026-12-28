import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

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
};

export default config;
