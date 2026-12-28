import { ethers } from "hardhat";

/**
 * Owner-only attester key change with a public delay (SRS 9, "attester key stolen").
 *
 *   ESCROW_CONTRACT_ADDRESS=0x... ACTION=status  npx hardhat run scripts/attester.ts --network <net>
 *   ESCROW_CONTRACT_ADDRESS=0x... ACTION=propose NEW_ATTESTER=0x... npx hardhat run scripts/attester.ts --network <net>
 *   ESCROW_CONTRACT_ADDRESS=0x... ACTION=apply   npx hardhat run scripts/attester.ts --network <net>
 *   ESCROW_CONTRACT_ADDRESS=0x... ACTION=cancel  npx hardhat run scripts/attester.ts --network <net>
 *
 * "propose" announces the new key; "apply" works only after ATTESTER_CHANGE_DELAY.
 * If the current key is stolen, pause new projects first (admin controls page).
 */
async function main() {
  const address = process.env.ESCROW_CONTRACT_ADDRESS;
  if (!address || !ethers.isAddress(address)) throw new Error("Set ESCROW_CONTRACT_ADDRESS.");
  const escrow = await ethers.getContractAt("ProofPayEscrow", address);
  const action = (process.env.ACTION ?? "status").toLowerCase();

  if (action === "propose") {
    const next = process.env.NEW_ATTESTER;
    if (!next || !ethers.isAddress(next)) throw new Error("Set NEW_ATTESTER to the new attester address.");
    await (await escrow.proposeAttester(next)).wait();
  } else if (action === "apply") {
    await (await escrow.applyAttesterChange()).wait();
  } else if (action === "cancel") {
    await (await escrow.cancelAttesterChange()).wait();
  } else if (action !== "status") {
    throw new Error(`Unknown ACTION "${action}". Use status, propose, apply or cancel.`);
  }

  const pending = await escrow.pendingAttester();
  const availableAt = Number(await escrow.attesterChangeAvailableAt());
  console.log("Attester:", await escrow.attester());
  console.log(
    pending === ethers.ZeroAddress
      ? "No change announced."
      : `Announced: ${pending}, can be applied from ${new Date(availableAt * 1000).toISOString()}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
