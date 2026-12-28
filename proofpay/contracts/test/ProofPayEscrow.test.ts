import { time } from "@nomicfoundation/hardhat-network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";
import type { MockERC20, ProofPayEscrow } from "../typechain-types";

const DAY = 86_400;
const FIVE_DAYS = 5 * DAY;
const THREE_DAYS = 3 * DAY;

const EIP712_TYPES = {
  TestResult: [
    { name: "projectId", type: "uint256" },
    { name: "featureId", type: "uint256" },
    { name: "commitHash", type: "bytes32" },
    { name: "passed", type: "bool" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

describe("ProofPayEscrow", function () {
  async function deployFixture() {
    const [owner, attester, client, developer, reviewer, otherReviewer, stranger] =
      await ethers.getSigners();

    const Token = await ethers.getContractFactory("MockERC20");
    const token = (await Token.deploy("Test USDC", "tUSDC", 6)) as MockERC20;

    const Escrow = await ethers.getContractFactory("ProofPayEscrow");
    const escrow = (await Escrow.deploy(owner.address, attester.address)) as ProofPayEscrow;

    await escrow.connect(owner).setReviewerApproved(reviewer.address, true);

    const budget = ethers.parseUnits("1000", 6);
    await token.mint(client.address, budget * 5n);
    await token.connect(client).approve(await escrow.getAddress(), budget * 5n);

    const network = await ethers.provider.getNetwork();
    const domain = {
      name: "ProofPayEscrow",
      version: "1",
      chainId: network.chainId,
      verifyingContract: await escrow.getAddress(),
    };

    async function signTestResult(
      signer: typeof attester,
      projectId: bigint,
      featureId: bigint,
      commitHash: string,
      passed: boolean,
      nonce: bigint,
      sigDeadline: bigint
    ) {
      return signer.signTypedData(domain, EIP712_TYPES, {
        projectId,
        featureId,
        commitHash,
        passed,
        nonce,
        deadline: sigDeadline,
      });
    }

    async function createAgreedFundedProject(featureCount = 2) {
      const now = BigInt(await time.latest());
      const deadline = now + BigInt(10 * DAY);
      const p1 = ethers.parseUnits("400", 6);
      const p2 = ethers.parseUnits("600", 6);

      const features =
        featureCount === 1
          ? [
              {
                price: ethers.parseUnits("1000", 6),
                deadline,
                specHash: ethers.id("feature-1-spec"),
              },
            ]
          : [
              { price: p1, deadline, specHash: ethers.id("feature-1-spec") },
              { price: p2, deadline, specHash: ethers.id("feature-2-spec") },
            ];

      await escrow
        .connect(client)
        .createProject(
          developer.address,
          reviewer.address,
          await token.getAddress(),
          budget,
          0, // defaults to 5 days
          features
        );
      const projectId = (await escrow.nextProjectId()) - 1n;
      await escrow.connect(developer).acceptProject(projectId);
      await escrow.connect(client).fundProject(projectId);
      return { projectId, deadline, p1, p2 };
    }

    return {
      owner,
      attester,
      client,
      developer,
      reviewer,
      otherReviewer,
      stranger,
      token,
      escrow,
      budget,
      signTestResult,
      createAgreedFundedProject,
    };
  }

  describe("Setup and Admin Boundaries", function () {
    it("sets owner, attester, and approved reviewer", async function () {
      const { escrow, owner, attester, reviewer } = await deployFixture();
      expect(await escrow.owner()).to.equal(owner.address);
      expect(await escrow.attester()).to.equal(attester.address);
      expect(await escrow.approvedReviewers(reviewer.address)).to.equal(true);
    });

    it("restricts reviewer/attester/pause controls to owner", async function () {
      const { escrow, stranger } = await deployFixture();
      await expect(
        escrow.connect(stranger).setReviewerApproved(stranger.address, true)
      ).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
      await expect(
        escrow.connect(stranger).setAttester(stranger.address)
      ).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
      await expect(
        escrow.connect(stranger).pauseNewProjects()
      ).to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount");
    });

    it("prevents owner/admin from settling or moving escrowed funds", async function () {
      const { escrow, owner, attester, client, signTestResult, createAgreedFundedProject } =
        await deployFixture();
      const { projectId } = await createAgreedFundedProject(1);
      const commit = ethers.id("commit-1");
      const expiry = BigInt((await time.latest()) + DAY);
      const sig = await signTestResult(attester, projectId, 0n, commit, true, 1n, expiry);

      await escrow.submitTestResult(projectId, 0n, commit, true, 1n, expiry, sig);

      await expect(
        escrow.connect(owner).approveAndRelease(projectId, 0n)
      ).to.be.revertedWithCustomError(escrow, "UnauthorizedRole");

      await escrow.connect(client).openDispute(projectId, 0n, ethers.id("check-1"));
      await expect(
        escrow.connect(owner).resolveDispute(projectId, 0n, false)
      ).to.be.revertedWithCustomError(escrow, "UnauthorizedRole");
    });
  });

  describe("Project Creation, Acceptance, Decline, and Funding", function () {
    it("creates project with default 5-day review window and exact budget sum", async function () {
      const { escrow, client, developer, reviewer, token, budget } = await deployFixture();
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await expect(
        escrow.connect(client).createProject(
          developer.address,
          reviewer.address,
          await token.getAddress(),
          budget,
          0,
          [{ price: budget, deadline, specHash: ethers.id("spec-a") }]
        )
      ).to.emit(escrow, "ProjectCreated");

      const p = await escrow.getProject(1n);
      expect(p.reviewWindow).to.equal(BigInt(FIVE_DAYS));
      expect(p.state).to.equal(0); // Draft
    });

    it("rejects mismatched feature price sum", async function () {
      const { escrow, client, developer, reviewer, token, budget } = await deployFixture();
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await expect(
        escrow.connect(client).createProject(
          developer.address,
          reviewer.address,
          await token.getAddress(),
          budget,
          0,
          [{ price: ethers.parseUnits("900", 6), deadline, specHash: ethers.id("spec-a") }]
        )
      ).to.be.revertedWithCustomError(escrow, "FeatureSumMismatch");
    });

    it("rejects unapproved reviewer", async function () {
      const { escrow, client, developer, otherReviewer, token, budget } = await deployFixture();
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await expect(
        escrow.connect(client).createProject(
          developer.address,
          otherReviewer.address,
          await token.getAddress(),
          budget,
          0,
          [{ price: budget, deadline, specHash: ethers.id("spec-a") }]
        )
      ).to.be.revertedWithCustomError(escrow, "ReviewerNotApproved");
    });

    it("blocks new projects when paused but allows existing funded projects to settle", async function () {
      const {
        escrow,
        owner,
        attester,
        client,
        developer,
        reviewer,
        token,
        budget,
        signTestResult,
        createAgreedFundedProject,
      } = await deployFixture();
      const { projectId } = await createAgreedFundedProject(1);

      await escrow.connect(owner).pauseNewProjects();
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await expect(
        escrow.connect(client).createProject(
          developer.address,
          reviewer.address,
          await token.getAddress(),
          budget,
          0,
          [{ price: budget, deadline, specHash: ethers.id("spec-b") }]
        )
      ).to.be.revertedWithCustomError(escrow, "EnforcedPause");

      // Existing funded project continues unaffected
      const commit = ethers.id("commit-while-paused");
      const expiry = BigInt((await time.latest()) + DAY);
      const sig = await signTestResult(attester, projectId, 0n, commit, true, 1n, expiry);
      await escrow.submitTestResult(projectId, 0n, commit, true, 1n, expiry, sig);
      await expect(escrow.connect(client).approveAndRelease(projectId, 0n)).to.emit(
        escrow,
        "FeaturePaid"
      );
    });

    it("handles decline while Draft and blocks decline after funding", async function () {
      const { escrow, client, developer, reviewer, token, budget, createAgreedFundedProject } =
        await deployFixture();
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await escrow.connect(client).createProject(
        developer.address,
        reviewer.address,
        await token.getAddress(),
        budget,
        0,
        [{ price: budget, deadline, specHash: ethers.id("spec-cancel") }]
      );
      await escrow.connect(developer).declineProject(1n);
      expect((await escrow.getProject(1n)).state).to.equal(5); // Cancelled

      const { projectId } = await createAgreedFundedProject(1);
      await expect(
        escrow.connect(client).declineProject(projectId)
      ).to.be.revertedWithCustomError(escrow, "InvalidProjectState");
    });

    it("requires both sides to accept before funding and restricts funding to client", async function () {
      const { escrow, client, developer, reviewer, token, budget } = await deployFixture();
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await escrow.connect(client).createProject(
        developer.address,
        reviewer.address,
        await token.getAddress(),
        budget,
        0,
        [{ price: budget, deadline, specHash: ethers.id("spec-fund") }]
      );
      await expect(
        escrow.connect(client).fundProject(1n)
      ).to.be.revertedWithCustomError(escrow, "InvalidProjectState");

      await escrow.connect(developer).acceptProject(1n);
      await expect(
        escrow.connect(developer).fundProject(1n)
      ).to.be.revertedWithCustomError(escrow, "UnauthorizedRole");

      await expect(escrow.connect(client).fundProject(1n)).to.emit(escrow, "ProjectFunded");
      expect((await escrow.getProject(1n)).state).to.equal(2); // Funded
    });
  });

  describe("EIP-712 Signed Test Results and Replay Protection", function () {
    it("records failing then passing result with fresh nonce", async function () {
      const { escrow, attester, signTestResult, createAgreedFundedProject } = await deployFixture();
      const { projectId } = await createAgreedFundedProject(1);
      const expiry = BigInt((await time.latest()) + DAY);

      const failSig = await signTestResult(attester, projectId, 0n, ethers.id("c1"), false, 1n, expiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("c1"), false, 1n, expiry, failSig);
      expect((await escrow.getFeature(projectId, 0n)).state).to.equal(1); // SubmittedFailed
      expect((await escrow.getProject(projectId)).state).to.equal(3); // Active

      const passSig = await signTestResult(attester, projectId, 0n, ethers.id("c2"), true, 2n, expiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("c2"), true, 2n, expiry, passSig);
      expect((await escrow.getFeature(projectId, 0n)).state).to.equal(2); // Passed
    });

    it("rejects replayed nonce, expired signature, and forged signer", async function () {
      const { escrow, attester, stranger, signTestResult, createAgreedFundedProject } =
        await deployFixture();
      const { projectId } = await createAgreedFundedProject(1);
      const now = BigInt(await time.latest());
      const expiry = now + BigInt(DAY);

      // Forged signer
      const badSig = await signTestResult(stranger, projectId, 0n, ethers.id("c1"), true, 1n, expiry);
      await expect(
        escrow.submitTestResult(projectId, 0n, ethers.id("c1"), true, 1n, expiry, badSig)
      ).to.be.revertedWithCustomError(escrow, "InvalidAttestationSignature");

      // Expired signature
      const expired = now - 10n;
      const expSig = await signTestResult(attester, projectId, 0n, ethers.id("c1"), true, 1n, expired);
      await expect(
        escrow.submitTestResult(projectId, 0n, ethers.id("c1"), true, 1n, expired, expSig)
      ).to.be.revertedWithCustomError(escrow, "SignatureExpired");

      // Replay attack
      const failSig = await signTestResult(attester, projectId, 0n, ethers.id("c1"), false, 7n, expiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("c1"), false, 7n, expiry, failSig);
      await expect(
        escrow.submitTestResult(projectId, 0n, ethers.id("c1"), false, 7n, expiry, failSig)
      ).to.be.revertedWithCustomError(escrow, "NonceAlreadyUsed");
    });
  });

  describe("Release, Reclaim, and Disputes", function () {
    it("releases early on client approval and completes project after final feature", async function () {
      const { escrow, attester, client, developer, token, signTestResult, createAgreedFundedProject } =
        await deployFixture();
      const { projectId, p1, p2 } = await createAgreedFundedProject(2);
      const expiry = BigInt((await time.latest()) + DAY);

      const sig0 = await signTestResult(attester, projectId, 0n, ethers.id("f0"), true, 1n, expiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("f0"), true, 1n, expiry, sig0);

      // Developer cannot release before review window ends
      await expect(
        escrow.connect(developer).releaseAfterWindow(projectId, 0n)
      ).to.be.revertedWithCustomError(escrow, "ReviewWindowStillOpen");

      await expect(escrow.connect(client).approveAndRelease(projectId, 0n)).to.changeTokenBalances(
        token,
        [escrow, developer],
        [-p1, p1]
      );

      // Second feature settles after 5-day review window expires
      const expiry2 = BigInt((await time.latest()) + DAY);
      const sig1 = await signTestResult(attester, projectId, 1n, ethers.id("f1"), true, 1n, expiry2);
      await escrow.submitTestResult(projectId, 1n, ethers.id("f1"), true, 1n, expiry2, sig1);
      await time.increase(FIVE_DAYS + 1);

      await expect(
        escrow.connect(developer).releaseAfterWindow(projectId, 1n)
      ).to.changeTokenBalances(token, [escrow, developer], [-p2, p2]);

      expect((await escrow.getProject(projectId)).state).to.equal(4); // Completed
    });

    it("enforces deadline plus 3-day grace period for client reclaim", async function () {
      const { escrow, client, token, budget, createAgreedFundedProject } = await deployFixture();
      const { projectId, deadline } = await createAgreedFundedProject(1);

      // Inside grace period -> blocked
      await time.increaseTo(deadline + BigInt(THREE_DAYS - 60));
      await expect(
        escrow.connect(client).reclaimOverdue(projectId, 0n)
      ).to.be.revertedWithCustomError(escrow, "GracePeriodNotElapsed");

      // After grace period -> succeeds
      await time.increaseTo(deadline + BigInt(THREE_DAYS + 1));
      await expect(
        escrow.connect(client).reclaimOverdue(projectId, 0n)
      ).to.changeTokenBalances(token, [escrow, client], [-budget, budget]);

      expect((await escrow.getFeature(projectId, 0n)).state).to.equal(6); // Reclaimed
      expect((await escrow.getProject(projectId)).state).to.equal(4); // Completed
    });

    it("handles dispute opening and reviewer-only resolution (pay or refund)", async function () {
      const {
        escrow,
        attester,
        client,
        developer,
        reviewer,
        otherReviewer,
        token,
        signTestResult,
        createAgreedFundedProject,
      } = await deployFixture();
      const { projectId, p1, p2 } = await createAgreedFundedProject(2);
      const expiry = BigInt((await time.latest()) + DAY);

      // Feature 0: passed -> disputed -> paid to developer
      const s0 = await signTestResult(attester, projectId, 0n, ethers.id("f0"), true, 1n, expiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("f0"), true, 1n, expiry, s0);
      await escrow.connect(client).openDispute(projectId, 0n, ethers.id("tax-rounding"));

      // Client cannot approve while Disputed
      await expect(
        escrow.connect(client).approveAndRelease(projectId, 0n)
      ).to.be.revertedWithCustomError(escrow, "InvalidFeatureState");

      // Unassigned reviewer cannot resolve
      await expect(
        escrow.connect(otherReviewer).resolveDispute(projectId, 0n, true)
      ).to.be.revertedWithCustomError(escrow, "UnauthorizedRole");

      await expect(
        escrow.connect(reviewer).resolveDispute(projectId, 0n, true)
      ).to.changeTokenBalances(token, [escrow, developer], [-p1, p1]);
      expect((await escrow.getFeature(projectId, 0n)).state).to.equal(4); // Paid

      // Feature 1: failed -> disputed -> refunded to client
      const s1 = await signTestResult(attester, projectId, 1n, ethers.id("f1"), false, 1n, expiry);
      await escrow.submitTestResult(projectId, 1n, ethers.id("f1"), false, 1n, expiry, s1);
      await escrow.connect(developer).openDispute(projectId, 1n, ethers.id("webhook-idempotency"));

      await expect(
        escrow.connect(reviewer).resolveDispute(projectId, 1n, false)
      ).to.changeTokenBalances(token, [escrow, client], [-p2, p2]);
      expect((await escrow.getFeature(projectId, 1n)).state).to.equal(5); // Refunded
      expect((await escrow.getProject(projectId)).state).to.equal(4); // Completed
    });
  });
  describe("SRS conformance", function () {
    it("lets anyone trigger release after the review window, paying only the developer (FR-5.3, AT-5)", async function () {
      const { escrow, attester, developer, stranger, token, signTestResult, createAgreedFundedProject } =
        await deployFixture();
      const { projectId, p1 } = await createAgreedFundedProject(2);
      const expiry = BigInt((await time.latest()) + DAY);
      const sig = await signTestResult(attester, projectId, 0n, ethers.id("f0"), true, 1n, expiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("f0"), true, 1n, expiry, sig);

      await expect(
        escrow.connect(stranger).releaseAfterWindow(projectId, 0n)
      ).to.be.revertedWithCustomError(escrow, "ReviewWindowStillOpen");

      await time.increase(FIVE_DAYS + 1);
      await expect(
        escrow.connect(stranger).releaseAfterWindow(projectId, 0n)
      ).to.changeTokenBalances(token, [escrow, developer, stranger], [-p1, p1, 0n]);
    });

    it("only allows disputing a passed feature while its review window is open (FR-5.4, FR-7.1)", async function () {
      const { escrow, attester, client, signTestResult, createAgreedFundedProject } = await deployFixture();
      const { projectId } = await createAgreedFundedProject(2);
      const expiry = BigInt((await time.latest()) + DAY);
      for (const fid of [0n, 1n]) {
        const sig = await signTestResult(attester, projectId, fid, ethers.id(`f${fid}`), true, 1n, expiry);
        await escrow.submitTestResult(projectId, fid, ethers.id(`f${fid}`), true, 1n, expiry, sig);
      }

      await time.increase(FIVE_DAYS - 60);
      await expect(escrow.connect(client).openDispute(projectId, 0n, ethers.id("check"))).to.emit(
        escrow,
        "DisputeOpened"
      );

      await time.increase(120);
      await expect(
        escrow.connect(client).openDispute(projectId, 1n, ethers.id("check"))
      ).to.be.revertedWithCustomError(escrow, "ReviewWindowClosed");
    });
  });

  describe("On-chain reputation (FR-8.1, FR-8.2, FR-8.4)", function () {
    it("records developer and client counters across projects for every outcome", async function () {
      const { escrow, attester, client, developer, reviewer, stranger, signTestResult, createAgreedFundedProject } =
        await deployFixture();
      const expiry = async () => BigInt((await time.latest()) + DAY);
      const result = async (projectId: bigint, fid: bigint, passed: boolean, nonce: bigint) => {
        const commit = ethers.id(`p${projectId}-f${fid}-n${nonce}`);
        const sigExpiry = await expiry();
        const sig = await signTestResult(attester, projectId, fid, commit, passed, nonce, sigExpiry);
        return escrow.submitTestResult(projectId, fid, commit, passed, nonce, sigExpiry, sig);
      };

      // Project A: feature 0 passes and the client approves in time; feature 1 passes,
      // the client disputes it and the reviewer refunds the client.
      const a = await createAgreedFundedProject(2);
      await expect(result(a.projectId, 0n, true, 1n))
        .to.emit(escrow, "ReputationUpdated")
        .withArgs(developer.address, true, 1n, 0n, 0n, 0n);
      await escrow.connect(client).approveAndRelease(a.projectId, 0n);
      await result(a.projectId, 1n, true, 1n);
      await escrow.connect(client).openDispute(a.projectId, 1n, ethers.id("check"));
      await escrow.connect(reviewer).resolveDispute(a.projectId, 1n, false);

      // Project B: feature 0 fails, the developer disputes and the reviewer pays the developer;
      // feature 1 passes, the client never responds and a stranger releases after the window.
      const b = await createAgreedFundedProject(2);
      await result(b.projectId, 0n, false, 1n);
      await escrow.connect(developer).openDispute(b.projectId, 0n, ethers.id("check"));
      await escrow.connect(reviewer).resolveDispute(b.projectId, 0n, true);
      await result(b.projectId, 1n, true, 1n);
      await time.increase(FIVE_DAYS + 1);
      await escrow.connect(stranger).releaseAfterWindow(b.projectId, 1n);

      const dev = await escrow.getDeveloperRecord(developer.address);
      expect(dev.featuresDelivered).to.equal(4n);
      expect(dev.featuresPaid).to.equal(3n);
      expect(dev.disputesWon).to.equal(1n);
      expect(dev.disputesLost).to.equal(1n);

      const cl = await escrow.getClientRecord(client.address);
      expect(cl.projectsFunded).to.equal(2n);
      expect(cl.featuresPaidOnTime).to.equal(1n); // only the in-window approval counts
      expect(cl.disputesOpened).to.equal(1n); // the developer opened the other dispute
      expect(cl.disputesLost).to.equal(1n);

      // Roles do not leak into each other, and uninvolved wallets stay empty.
      expect((await escrow.getClientRecord(developer.address)).projectsFunded).to.equal(0n);
      expect((await escrow.getDeveloperRecord(stranger.address)).featuresPaid).to.equal(0n);
    });

    it("does not count an approval made after the review window as on time", async function () {
      const { escrow, attester, client, signTestResult, createAgreedFundedProject } = await deployFixture();
      const { projectId } = await createAgreedFundedProject(1);
      const sigExpiry = BigInt((await time.latest()) + DAY);
      const sig = await signTestResult(attester, projectId, 0n, ethers.id("c"), true, 1n, sigExpiry);
      await escrow.submitTestResult(projectId, 0n, ethers.id("c"), true, 1n, sigExpiry, sig);
      await time.increase(FIVE_DAYS + 1);
      await escrow.connect(client).approveAndRelease(projectId, 0n);
      expect((await escrow.getClientRecord(client.address)).featuresPaidOnTime).to.equal(0n);
    });
  });

  describe("Reviewer timeout fallback (FR-7.7)", function () {
    const SEVEN_DAYS = 7 * DAY;

    async function result(ctx: Awaited<ReturnType<typeof deployFixture>>, projectId: bigint, fid: bigint, passed: boolean, nonce: bigint) {
      const expiry = BigInt((await time.latest()) + DAY);
      const commit = ethers.id(`to-${projectId}-${fid}-${nonce}`);
      const sig = await ctx.signTestResult(ctx.attester, projectId, fid, commit, passed, nonce, expiry);
      await ctx.escrow.submitTestResult(projectId, fid, commit, passed, nonce, expiry, sig);
    }

    it("pays the developer if all checks had passed and the reviewer stays silent for 7 days", async function () {
      const ctx = await deployFixture();
      const { escrow, token, client, developer, reviewer, stranger } = ctx;
      const { projectId, p1 } = await ctx.createAgreedFundedProject(2);
      await result(ctx, projectId, 0n, true, 1n);
      await escrow.connect(client).openDispute(projectId, 0n, ethers.id("check"));

      await time.increase(SEVEN_DAYS - 60);
      await expect(escrow.connect(stranger).applyReviewerTimeout(projectId, 0n)).to.be.revertedWithCustomError(
        escrow,
        "ReviewerTimeoutNotReached"
      );
      await time.increase(120);
      const timeoutTx = escrow.connect(stranger).applyReviewerTimeout(projectId, 0n);
      await expect(timeoutTx).to.changeTokenBalances(token, [escrow, developer, stranger], [-p1, p1, 0n]);
      await expect(timeoutTx).to.emit(escrow, "DisputeTimedOut").withArgs(projectId, 0n, true);
      expect((await escrow.getFeature(projectId, 0n)).state).to.equal(4); // Paid

      const dev = await escrow.getDeveloperRecord(developer.address);
      expect(dev.disputesWon).to.equal(1n);
      expect((await escrow.getClientRecord(client.address)).disputesLost).to.equal(1n);
      await expect(escrow.connect(reviewer).resolveDispute(projectId, 0n, false)).to.be.revertedWithCustomError(
        escrow,
        "InvalidFeatureState"
      );
    });

    it("returns a dispute on failed checks to 'tests failed' once, without moving money", async function () {
      const ctx = await deployFixture();
      const { escrow, token, client, developer, stranger } = ctx;
      const { projectId } = await ctx.createAgreedFundedProject(2);
      await result(ctx, projectId, 1n, false, 1n);
      await escrow.connect(developer).openDispute(projectId, 1n, ethers.id("check"));
      await time.increase(SEVEN_DAYS + 1);

      const timeoutTx = escrow.connect(stranger).applyReviewerTimeout(projectId, 1n);
      await expect(timeoutTx).to.changeTokenBalances(token, [escrow, developer, client], [0n, 0n, 0n]);
      await expect(timeoutTx).to.emit(escrow, "DisputeTimedOut").withArgs(projectId, 1n, false);
      expect((await escrow.getFeature(projectId, 1n)).state).to.equal(1); // SubmittedFailed

      // A second dispute on the same failed feature would only delay the client's reclaim.
      await expect(
        escrow.connect(developer).openDispute(projectId, 1n, ethers.id("check"))
      ).to.be.revertedWithCustomError(escrow, "DisputeAlreadyTimedOut");
      // The developer can still fix the code and resubmit.
      await result(ctx, projectId, 1n, true, 2n);
      expect((await escrow.getFeature(projectId, 1n)).state).to.equal(2); // Passed
    });

    it("only applies to a feature that is in dispute", async function () {
      const ctx = await deployFixture();
      const { escrow, stranger } = ctx;
      const { projectId } = await ctx.createAgreedFundedProject(1);
      await expect(escrow.connect(stranger).applyReviewerTimeout(projectId, 0n)).to.be.revertedWithCustomError(
        escrow,
        "InvalidFeatureState"
      );
    });
  });

  describe("Mutual early cancel (FR-6.3)", function () {
    async function passFeature(ctx: Awaited<ReturnType<typeof deployFixture>>, projectId: bigint, fid: bigint) {
      const expiry = BigInt((await time.latest()) + DAY);
      const commit = ethers.id(`mc-${projectId}-${fid}`);
      const sig = await ctx.signTestResult(ctx.attester, projectId, fid, commit, true, 1n, expiry);
      await ctx.escrow.submitTestResult(projectId, fid, commit, true, 1n, expiry, sig);
    }

    it("splits only the still-locked funds as both sides agreed and closes the project", async function () {
      const ctx = await deployFixture();
      const { escrow, token, client, developer, attester, signTestResult } = ctx;
      const { projectId, p1, p2 } = await ctx.createAgreedFundedProject(2);
      await passFeature(ctx, projectId, 0n);
      await escrow.connect(client).approveAndRelease(projectId, 0n); // 400 paid normally
      expect(await escrow.lockedBalance(projectId)).to.equal(p2);

      const devShare = ethers.parseUnits("250", 6);
      await expect(escrow.connect(developer).proposeMutualCancel(projectId, devShare))
        .to.emit(escrow, "MutualCancelProposed")
        .withArgs(projectId, developer.address, devShare, p2);
      const offer = await escrow.getCancelProposal(projectId);
      expect(offer.proposer).to.equal(developer.address);

      const acceptTx = escrow.connect(client).acceptMutualCancel(projectId, devShare);
      await expect(acceptTx).to.changeTokenBalances(token, [escrow, developer, client], [-p2, devShare, p2 - devShare]);
      await expect(acceptTx).to.emit(escrow, "MutualCancelAccepted").withArgs(projectId, devShare, p2 - devShare);

      expect((await escrow.getProject(projectId)).state).to.equal(5); // Cancelled
      expect((await escrow.getFeature(projectId, 0n)).state).to.equal(4); // stays Paid
      expect((await escrow.getFeature(projectId, 1n)).state).to.equal(7); // Cancelled
      expect(await escrow.lockedBalance(projectId)).to.equal(0n);
      expect((await escrow.getCancelProposal(projectId)).proposer).to.equal(ethers.ZeroAddress);
      void p1;

      // Nothing else can move money out of a cancelled project.
      const expiry = BigInt((await time.latest()) + DAY);
      const sig = await signTestResult(attester, projectId, 1n, ethers.id("late"), true, 9n, expiry);
      await expect(
        escrow.submitTestResult(projectId, 1n, ethers.id("late"), true, 9n, expiry, sig)
      ).to.be.revertedWithCustomError(escrow, "InvalidProjectState");
      await expect(escrow.connect(client).approveAndRelease(projectId, 1n)).to.be.revertedWithCustomError(
        escrow,
        "InvalidFeatureState"
      );
      await expect(escrow.connect(developer).proposeMutualCancel(projectId, 0n)).to.be.revertedWithCustomError(
        escrow,
        "InvalidProjectState"
      );
    });

    it("needs the other party to accept the exact offer", async function () {
      const ctx = await deployFixture();
      const { escrow, client, developer, reviewer, owner, stranger, budget } = ctx;
      const { projectId } = await ctx.createAgreedFundedProject(2);
      const share = ethers.parseUnits("300", 6);

      await expect(escrow.connect(stranger).proposeMutualCancel(projectId, share)).to.be.revertedWithCustomError(
        escrow,
        "UnauthorizedRole"
      );
      await expect(escrow.connect(client).proposeMutualCancel(projectId, budget + 1n)).to.be.revertedWithCustomError(
        escrow,
        "CancelSplitTooLarge"
      );
      await expect(escrow.connect(client).acceptMutualCancel(projectId, share)).to.be.revertedWithCustomError(
        escrow,
        "NoCancelProposal"
      );

      await escrow.connect(client).proposeMutualCancel(projectId, share);
      for (const who of [client, reviewer, owner, stranger]) {
        await expect(escrow.connect(who).acceptMutualCancel(projectId, share)).to.be.revertedWithCustomError(
          escrow,
          "UnauthorizedRole"
        );
      }
      await expect(escrow.connect(developer).acceptMutualCancel(projectId, share + 1n)).to.be.revertedWithCustomError(
        escrow,
        "CancelSplitMismatch"
      );

      // A counter-offer replaces the open one; the old split can no longer be accepted.
      const counter = ethers.parseUnits("500", 6);
      await escrow.connect(developer).proposeMutualCancel(projectId, counter);
      await expect(escrow.connect(developer).acceptMutualCancel(projectId, counter)).to.be.revertedWithCustomError(
        escrow,
        "UnauthorizedRole"
      );
      await expect(escrow.connect(client).acceptMutualCancel(projectId, share)).to.be.revertedWithCustomError(
        escrow,
        "CancelSplitMismatch"
      );

      // Only the proposer can withdraw.
      await expect(escrow.connect(client).withdrawMutualCancel(projectId)).to.be.revertedWithCustomError(
        escrow,
        "UnauthorizedRole"
      );
      await expect(escrow.connect(developer).withdrawMutualCancel(projectId)).to.emit(escrow, "MutualCancelWithdrawn");
      await expect(escrow.connect(client).acceptMutualCancel(projectId, counter)).to.be.revertedWithCustomError(
        escrow,
        "NoCancelProposal"
      );
    });

    it("rejects an offer made before a feature settled, and works before funding only via decline", async function () {
      const ctx = await deployFixture();
      const { escrow, client, developer, reviewer, token, budget } = ctx;
      const { projectId } = await ctx.createAgreedFundedProject(2);
      await escrow.connect(client).proposeMutualCancel(projectId, 0n);
      await passFeature(ctx, projectId, 0n);
      await escrow.connect(client).approveAndRelease(projectId, 0n);
      await expect(escrow.connect(developer).acceptMutualCancel(projectId, 0n)).to.be.revertedWithCustomError(
        escrow,
        "CancelProposalStale"
      );

      // Unfunded project: there is nothing to split (FR-3.4 covers cancel before funding).
      const deadline = BigInt((await time.latest()) + 7 * DAY);
      await escrow
        .connect(client)
        .createProject(developer.address, reviewer.address, await token.getAddress(), budget, 0, [
          { price: budget, deadline, specHash: ethers.id("x") },
        ]);
      const unfunded = (await escrow.nextProjectId()) - 1n;
      await expect(escrow.connect(client).proposeMutualCancel(unfunded, 0n)).to.be.revertedWithCustomError(
        escrow,
        "InvalidProjectState"
      );
    });

    it("can settle a disputed feature too, since both sides agree", async function () {
      const ctx = await deployFixture();
      const { escrow, token, client, developer, reviewer, budget } = ctx;
      const { projectId } = await ctx.createAgreedFundedProject(2);
      await passFeature(ctx, projectId, 0n);
      await escrow.connect(client).openDispute(projectId, 0n, ethers.id("check"));
      await escrow.connect(client).proposeMutualCancel(projectId, budget / 2n);
      await expect(escrow.connect(developer).acceptMutualCancel(projectId, budget / 2n)).to.changeTokenBalances(
        token,
        [developer, client],
        [budget / 2n, budget / 2n]
      );
      // The reviewer can no longer act on it.
      await expect(escrow.connect(reviewer).resolveDispute(projectId, 0n, true)).to.be.revertedWithCustomError(
        escrow,
        "InvalidFeatureState"
      );
    });
  });
});
