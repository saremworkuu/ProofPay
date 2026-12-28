import { ethers, network } from "hardhat";

/**
 * Deploys ProofPayEscrow and, unless TOKEN_ADDRESS is given, a valueless
 * 6-decimal test token (tUSDC) for the demo. Optionally approves reviewers.
 *
 *   ATTESTER_ADDRESS=0x... REVIEWERS=0xA,0xB npx hardhat run scripts/deploy.ts --network <net>
 *
 * Fees for new projects (basis points, 100 = 1%):
 *   DISPUTE_FEE_BPS   default 200 (2% of the disputed feature, SRS FR-7.9), cap 1000
 *   PLATFORM_FEE_BPS  default 0 (SRS 5.6 rule 6: 0 in the MVP), cap 500
 */
async function main() {
  const [deployer] = await ethers.getSigners();
  const attesterAddress = process.env.ATTESTER_ADDRESS ?? deployer.address;

  console.log("Network:", network.name);
  console.log("Deployer (contract owner):", deployer.address);
  console.log("Attester:", attesterAddress);

  let tokenAddress = process.env.TOKEN_ADDRESS;
  if (!tokenAddress) {
    const Token = await ethers.getContractFactory("MockERC20");
    const token = await Token.deploy("ProofPay Test USDC", "tUSDC", 6);
    await token.waitForDeployment();
    tokenAddress = await token.getAddress();
    console.log("Test token (tUSDC) deployed to:", tokenAddress);
  }

  const Escrow = await ethers.getContractFactory("ProofPayEscrow");
  const escrow = await Escrow.deploy(deployer.address, attesterAddress);
  await escrow.waitForDeployment();
  const escrowAddress = await escrow.getAddress();
  console.log("ProofPayEscrow deployed to:", escrowAddress);

  const disputeFeeBps = Number(process.env.DISPUTE_FEE_BPS ?? 200);
  if (disputeFeeBps > 0) {
    await (await escrow.setDisputeFee(disputeFeeBps)).wait();
  }
  const platformFeeBps = Number(process.env.PLATFORM_FEE_BPS ?? 0);
  if (platformFeeBps > 0) {
    await (await escrow.setPlatformFee(platformFeeBps, process.env.FEE_RECIPIENT ?? deployer.address)).wait();
  }
  console.log(`Fees for new projects: dispute ${disputeFeeBps / 100}%, platform ${platformFeeBps / 100}%`);

  const reviewers = (process.env.REVIEWERS ?? "")
    .split(",")
    .map((r) => r.trim())
    .filter(Boolean);
  for (const reviewer of reviewers) {
    await (await escrow.setReviewerApproved(reviewer, true)).wait();
    console.log("Approved reviewer on-chain:", reviewer);
  }

  const chainId = (await ethers.provider.getNetwork()).chainId;
  console.log("\nBackend .env:");
  console.log(`  CHAIN_ID=${chainId}`);
  console.log(`  ESCROW_CONTRACT_ADDRESS="${escrowAddress}"`);
  console.log("\nFrontend .env.local:");
  console.log("  NEXT_PUBLIC_DATA_MODE=backend");
  console.log(`  NEXT_PUBLIC_CHAIN_ID=${chainId}`);
  console.log(`  NEXT_PUBLIC_ESCROW_CONTRACT_ADDRESS=${escrowAddress}`);
  console.log(`  NEXT_PUBLIC_TOKEN_ADDRESS=${tokenAddress}`);
  console.log("\nAdmin wallet for on-chain reviewer approval and pausing:", deployer.address);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
