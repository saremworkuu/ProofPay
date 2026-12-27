import { ethers } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  const attesterAddress = process.env.ATTESTER_ADDRESS ?? deployer.address;

  console.log("Deploying ProofPayEscrow with:", deployer.address);
  console.log("Initial attester:", attesterAddress);

  const Escrow = await ethers.getContractFactory("ProofPayEscrow");
  const escrow = await Escrow.deploy(deployer.address, attesterAddress);
  await escrow.waitForDeployment();

  const address = await escrow.getAddress();
  console.log("ProofPayEscrow deployed to:", address);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
