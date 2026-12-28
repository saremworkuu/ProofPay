// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title ProofPayEscrow
/// @notice Milestone-based freelance escrow on testnet.
///         Full budget is locked up front and released one feature at a time
///         after EIP-712 signed automated test results pass.
///         Admin can manage reviewers, update the test attester, and pause new
///         projects, but can never withdraw, redirect, or settle escrowed funds.
contract ProofPayEscrow is Ownable, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    uint256 public constant DEFAULT_REVIEW_WINDOW = 5 days;
    uint256 public constant GRACE_PERIOD = 3 days;
    /// @notice A reviewer who has not decided by then is replaced by the fallback rule (SRS FR-7.7).
    uint256 public constant REVIEWER_TIMEOUT = 7 days;

    bytes32 public constant TEST_RESULT_TYPEHASH =
        keccak256(
            "TestResult(uint256 projectId,uint256 featureId,bytes32 commitHash,bool passed,uint256 nonce,uint256 deadline)"
        );

    enum ProjectState {
        Draft,
        Agreed,
        Funded,
        Active,
        Completed,
        Cancelled
    }

    enum FeatureState {
        Pending,
        SubmittedFailed,
        Passed,
        Disputed,
        Paid,
        Refunded,
        Reclaimed,
        Cancelled // closed by a mutual early cancel (SRS FR-6.3)
    }

    struct FeatureInput {
        uint256 price;
        uint256 deadline;
        bytes32 specHash; // Hash of agreed feature title, description, and named automated checks
    }

    struct Feature {
        uint256 price;
        uint256 deadline;
        bytes32 specHash;
        bytes32 latestCommitHash;
        bytes32 disputedCheckHash;
        uint256 reviewWindowEndsAt;
        FeatureState state;
    }

    struct Project {
        address client;
        address developer;
        address reviewer;
        address token;
        uint256 budget;
        uint256 reviewWindow;
        uint256 featureCount;
        uint256 settledCount;
        bool clientAccepted;
        bool developerAccepted;
        ProjectState state;
    }

    /// @notice An open offer to end a funded project early with a split of the locked funds (SRS FR-6.3).
    struct CancelProposal {
        address proposer;
        uint256 developerAmount; // the rest of the locked funds goes back to the client
        uint256 lockedAmount; // locked balance when proposed; acceptance requires it unchanged
    }

    /// @notice Public developer record (SRS FR-8.1). Counters only, no project details.
    struct DeveloperRecord {
        uint64 featuresDelivered; // features whose agreed checks passed, or that a reviewer ruled delivered
        uint64 featuresPaid;
        uint64 disputesWon;
        uint64 disputesLost;
    }

    /// @notice Public client record (SRS FR-8.2). Counters only, no project details.
    struct ClientRecord {
        uint64 projectsFunded;
        uint64 featuresPaidOnTime; // approved by the client before the review window ended
        uint64 disputesOpened;
        uint64 disputesLost;
    }

    address public attester;
    uint256 public nextProjectId = 1;

    mapping(address => bool) public approvedReviewers;
    mapping(uint256 => Project) private _projects;
    mapping(uint256 => mapping(uint256 => Feature)) private _features;
    // Replay protection: projectId => featureId => nonce => used
    mapping(uint256 => mapping(uint256 => mapping(uint256 => bool))) public usedNonces;
    // Reputation, keyed by wallet so it is portable across projects (SRS FR-8.4).
    mapping(address => DeveloperRecord) private _developerRecords;
    mapping(address => ClientRecord) private _clientRecords;
    mapping(uint256 => CancelProposal) private _cancelProposals;
    // projectId => featureId => when the open dispute was raised (FR-7.7 timeout clock)
    mapping(uint256 => mapping(uint256 => uint256)) public disputeOpenedAt;
    // projectId => featureId => a dispute on failed checks already timed out once
    mapping(uint256 => mapping(uint256 => bool)) public failedDisputeTimedOut;

    // Errors
    error InvalidAddress();
    error InvalidBudget();
    error InvalidFeatures();
    error FeatureSumMismatch(uint256 expected, uint256 actual);
    error ReviewerNotApproved(address reviewer);
    error UnauthorizedRole();
    error InvalidProjectState(ProjectState expected, ProjectState actual);
    error InvalidFeatureState(FeatureState actual);
    error AlreadyAccepted();
    error ProjectNotFound();
    error FeatureNotFound();
    error SignatureExpired();
    error NonceAlreadyUsed();
    error InvalidAttestationSignature();
    error ReviewWindowStillOpen(uint256 endsAt);
    error ReviewWindowClosed(uint256 endedAt);
    error GracePeriodNotElapsed(uint256 reclaimableAt);
    error InvalidCheckHash();
    error NothingLocked();
    error NoCancelProposal();
    error CancelSplitTooLarge(uint256 locked);
    error CancelSplitMismatch(uint256 proposed, uint256 given);
    error CancelProposalStale(uint256 proposedLocked, uint256 currentLocked);
    error ReviewerTimeoutNotReached(uint256 availableAt);
    error DisputeAlreadyTimedOut();

    // Events
    event ReviewerUpdated(address indexed reviewer, bool approved);
    event AttesterUpdated(address indexed previousAttester, address indexed newAttester);
    event ProjectCreated(
        uint256 indexed projectId,
        address indexed client,
        address indexed developer,
        address reviewer,
        address token,
        uint256 budget,
        uint256 reviewWindow,
        uint256 featureCount
    );
    event ProjectAccepted(uint256 indexed projectId, address indexed party);
    event ProjectAgreed(uint256 indexed projectId);
    event ProjectCancelled(uint256 indexed projectId, address indexed cancelledBy);
    event ProjectFunded(uint256 indexed projectId, uint256 amount);
    event TestResultRecorded(
        uint256 indexed projectId,
        uint256 indexed featureId,
        bytes32 commitHash,
        bool passed,
        uint256 reviewWindowEndsAt,
        uint256 nonce
    );
    event FeaturePaid(
        uint256 indexed projectId,
        uint256 indexed featureId,
        address indexed developer,
        uint256 amount
    );
    event FeatureRefunded(
        uint256 indexed projectId,
        uint256 indexed featureId,
        address indexed client,
        uint256 amount
    );
    event FeatureReclaimed(
        uint256 indexed projectId,
        uint256 indexed featureId,
        address indexed client,
        uint256 amount
    );
    event DisputeOpened(
        uint256 indexed projectId,
        uint256 indexed featureId,
        address indexed openedBy,
        bytes32 checkIdHash
    );
    event DisputeResolved(
        uint256 indexed projectId,
        uint256 indexed featureId,
        address indexed reviewer,
        bool paidDeveloper
    );
    event ProjectCompleted(uint256 indexed projectId);
    event DisputeTimedOut(uint256 indexed projectId, uint256 indexed featureId, bool paidDeveloper);
    event MutualCancelProposed(
        uint256 indexed projectId,
        address indexed proposer,
        uint256 developerAmount,
        uint256 lockedAmount
    );
    event MutualCancelWithdrawn(uint256 indexed projectId, address indexed proposer);
    event MutualCancelAccepted(uint256 indexed projectId, uint256 developerAmount, uint256 clientAmount);
    event ReputationUpdated(
        address indexed account,
        bool indexed asDeveloper,
        uint64 counter1,
        uint64 counter2,
        uint64 counter3,
        uint64 counter4
    );

    constructor(
        address initialOwner,
        address initialAttester
    ) Ownable(initialOwner) EIP712("ProofPayEscrow", "1") {
        if (initialOwner == address(0) || initialAttester == address(0)) {
            revert InvalidAddress();
        }
        attester = initialAttester;
        emit AttesterUpdated(address(0), initialAttester);
    }

    // -------------------------------------------------------------------------
    // Admin Controls (never touch escrowed funds)
    // -------------------------------------------------------------------------

    function setReviewerApproved(address reviewer, bool approved) external onlyOwner {
        if (reviewer == address(0)) revert InvalidAddress();
        approvedReviewers[reviewer] = approved;
        emit ReviewerUpdated(reviewer, approved);
    }

    function setAttester(address newAttester) external onlyOwner {
        if (newAttester == address(0)) revert InvalidAddress();
        address prev = attester;
        attester = newAttester;
        emit AttesterUpdated(prev, newAttester);
    }

    /// @notice Pauses creation of NEW projects only. Existing escrows continue normally.
    function pauseNewProjects() external onlyOwner {
        _pause();
    }

    function unpauseNewProjects() external onlyOwner {
        _unpause();
    }

    // -------------------------------------------------------------------------
    // Project Lifecycle
    // -------------------------------------------------------------------------

    function createProject(
        address developer,
        address reviewer,
        address token,
        uint256 budget,
        uint256 reviewWindowSeconds,
        FeatureInput[] calldata featureInputs
    ) external whenNotPaused returns (uint256 projectId) {
        if (developer == address(0) || reviewer == address(0) || token == address(0)) {
            revert InvalidAddress();
        }
        if (developer == msg.sender) revert InvalidAddress();
        if (!approvedReviewers[reviewer]) revert ReviewerNotApproved(reviewer);
        if (budget == 0) revert InvalidBudget();
        if (featureInputs.length == 0) revert InvalidFeatures();

        uint256 sum = 0;
        for (uint256 i = 0; i < featureInputs.length; i++) {
            if (featureInputs[i].price == 0 || featureInputs[i].specHash == bytes32(0)) {
                revert InvalidFeatures();
            }
            if (featureInputs[i].deadline <= block.timestamp) {
                revert InvalidFeatures();
            }
            sum += featureInputs[i].price;
        }
        if (sum != budget) revert FeatureSumMismatch(budget, sum);

        uint256 window = reviewWindowSeconds == 0 ? DEFAULT_REVIEW_WINDOW : reviewWindowSeconds;

        projectId = nextProjectId++;
        _projects[projectId] = Project({
            client: msg.sender,
            developer: developer,
            reviewer: reviewer,
            token: token,
            budget: budget,
            reviewWindow: window,
            featureCount: featureInputs.length,
            settledCount: 0,
            clientAccepted: true,
            developerAccepted: false,
            state: ProjectState.Draft
        });

        for (uint256 i = 0; i < featureInputs.length; i++) {
            _features[projectId][i] = Feature({
                price: featureInputs[i].price,
                deadline: featureInputs[i].deadline,
                specHash: featureInputs[i].specHash,
                latestCommitHash: bytes32(0),
                disputedCheckHash: bytes32(0),
                reviewWindowEndsAt: 0,
                state: FeatureState.Pending
            });
        }

        emit ProjectCreated(
            projectId,
            msg.sender,
            developer,
            reviewer,
            token,
            budget,
            window,
            featureInputs.length
        );
    }

    /// @notice Both sides accept; once both accept, agreement becomes Agreed and immutable.
    function acceptProject(uint256 projectId) external {
        Project storage p = _getProject(projectId);
        if (p.state != ProjectState.Draft) {
            revert InvalidProjectState(ProjectState.Draft, p.state);
        }

        if (msg.sender == p.client) {
            if (p.clientAccepted) revert AlreadyAccepted();
            p.clientAccepted = true;
        } else if (msg.sender == p.developer) {
            if (p.developerAccepted) revert AlreadyAccepted();
            p.developerAccepted = true;
        } else {
            revert UnauthorizedRole();
        }

        emit ProjectAccepted(projectId, msg.sender);

        if (p.clientAccepted && p.developerAccepted) {
            p.state = ProjectState.Agreed;
            emit ProjectAgreed(projectId);
        }
    }

    function declineProject(uint256 projectId) external {
        Project storage p = _getProject(projectId);
        if (p.state != ProjectState.Draft && p.state != ProjectState.Agreed) {
            revert InvalidProjectState(ProjectState.Draft, p.state);
        }
        if (msg.sender != p.client && msg.sender != p.developer) {
            revert UnauthorizedRole();
        }

        p.state = ProjectState.Cancelled;
        emit ProjectCancelled(projectId, msg.sender);
    }

    function fundProject(uint256 projectId) external nonReentrant {
        Project storage p = _getProject(projectId);
        if (msg.sender != p.client) revert UnauthorizedRole();
        if (p.state != ProjectState.Agreed) {
            revert InvalidProjectState(ProjectState.Agreed, p.state);
        }

        // Effects before external transfer
        p.state = ProjectState.Funded;
        emit ProjectFunded(projectId, p.budget);
        _clientRecords[p.client].projectsFunded += 1;
        _emitClientRecord(p.client);

        IERC20(p.token).safeTransferFrom(msg.sender, address(this), p.budget);
    }

    // -------------------------------------------------------------------------
    // Test Result Submission (EIP-712 + Replay Protection)
    // -------------------------------------------------------------------------

    function submitTestResult(
        uint256 projectId,
        uint256 featureId,
        bytes32 commitHash,
        bool passed,
        uint256 nonce,
        uint256 deadline,
        bytes calldata signature
    ) external {
        Project storage p = _getProject(projectId);
        if (p.state != ProjectState.Funded && p.state != ProjectState.Active) {
            revert InvalidProjectState(ProjectState.Funded, p.state);
        }

        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Pending && f.state != FeatureState.SubmittedFailed) {
            revert InvalidFeatureState(f.state);
        }
        if (block.timestamp > deadline) revert SignatureExpired();
        if (usedNonces[projectId][featureId][nonce]) revert NonceAlreadyUsed();

        bytes32 structHash = keccak256(
            abi.encode(
                TEST_RESULT_TYPEHASH,
                projectId,
                featureId,
                commitHash,
                passed,
                nonce,
                deadline
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        address signer = ECDSA.recover(digest, signature);
        if (signer != attester) revert InvalidAttestationSignature();

        // Consume nonce and apply state changes
        usedNonces[projectId][featureId][nonce] = true;
        f.latestCommitHash = commitHash;

        if (p.state == ProjectState.Funded) {
            p.state = ProjectState.Active;
        }

        if (passed) {
            f.state = FeatureState.Passed;
            f.reviewWindowEndsAt = block.timestamp + p.reviewWindow;
            _developerRecords[p.developer].featuresDelivered += 1;
            _emitDeveloperRecord(p.developer);
        } else {
            f.state = FeatureState.SubmittedFailed;
            f.reviewWindowEndsAt = 0;
        }

        emit TestResultRecorded(
            projectId,
            featureId,
            commitHash,
            passed,
            f.reviewWindowEndsAt,
            nonce
        );
    }

    // -------------------------------------------------------------------------
    // Settlement & Disputes (nonReentrant + checks-effects-interactions)
    // -------------------------------------------------------------------------

    function approveAndRelease(uint256 projectId, uint256 featureId) external nonReentrant {
        Project storage p = _getProject(projectId);
        if (msg.sender != p.client) revert UnauthorizedRole();

        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Passed) revert InvalidFeatureState(f.state);

        _markSettled(p, f, projectId, FeatureState.Paid);
        emit FeaturePaid(projectId, featureId, p.developer, f.price);
        _recordPaid(p.developer);
        if (block.timestamp < f.reviewWindowEndsAt) {
            _clientRecords[p.client].featuresPaidOnTime += 1;
            _emitClientRecord(p.client);
        }

        IERC20(p.token).safeTransfer(p.developer, f.price);
    }

    /// @notice After the review window ends with no dispute, ANYONE may trigger release
    /// (SRS FR-5.3). Funds can only ever go to the project's developer.
    function releaseAfterWindow(uint256 projectId, uint256 featureId) external nonReentrant {
        Project storage p = _getProject(projectId);

        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Passed) revert InvalidFeatureState(f.state);
        if (block.timestamp < f.reviewWindowEndsAt) {
            revert ReviewWindowStillOpen(f.reviewWindowEndsAt);
        }

        _markSettled(p, f, projectId, FeatureState.Paid);
        emit FeaturePaid(projectId, featureId, p.developer, f.price);
        _recordPaid(p.developer);

        IERC20(p.token).safeTransfer(p.developer, f.price);
    }

    function reclaimOverdue(uint256 projectId, uint256 featureId) external nonReentrant {
        Project storage p = _getProject(projectId);
        if (msg.sender != p.client) revert UnauthorizedRole();
        if (p.state != ProjectState.Funded && p.state != ProjectState.Active) {
            revert InvalidProjectState(ProjectState.Active, p.state);
        }

        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Pending && f.state != FeatureState.SubmittedFailed) {
            revert InvalidFeatureState(f.state);
        }

        uint256 reclaimableAt = f.deadline + GRACE_PERIOD;
        if (block.timestamp <= reclaimableAt) {
            revert GracePeriodNotElapsed(reclaimableAt);
        }

        _markSettled(p, f, projectId, FeatureState.Reclaimed);
        emit FeatureReclaimed(projectId, featureId, p.client, f.price);

        IERC20(p.token).safeTransfer(p.client, f.price);
    }

    function openDispute(
        uint256 projectId,
        uint256 featureId,
        bytes32 checkIdHash
    ) external {
        Project storage p = _getProject(projectId);
        if (msg.sender != p.client && msg.sender != p.developer) {
            revert UnauthorizedRole();
        }
        if (checkIdHash == bytes32(0)) revert InvalidCheckHash();

        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Passed && f.state != FeatureState.SubmittedFailed) {
            revert InvalidFeatureState(f.state);
        }
        // A passed feature can only be disputed while its review window is open,
        // otherwise a client could block an earned payment indefinitely (SRS FR-5.4, FR-7.1).
        if (f.state == FeatureState.Passed && block.timestamp >= f.reviewWindowEndsAt) {
            revert ReviewWindowClosed(f.reviewWindowEndsAt);
        }
        // After one unanswered dispute on failed checks, another could only delay the client's reclaim.
        if (f.state == FeatureState.SubmittedFailed && failedDisputeTimedOut[projectId][featureId]) {
            revert DisputeAlreadyTimedOut();
        }

        f.state = FeatureState.Disputed;
        f.disputedCheckHash = checkIdHash;
        disputeOpenedAt[projectId][featureId] = block.timestamp;

        emit DisputeOpened(projectId, featureId, msg.sender, checkIdHash);
        if (msg.sender == p.client) {
            _clientRecords[p.client].disputesOpened += 1;
            _emitClientRecord(p.client);
        }
    }

    /// @notice Only the assigned reviewer can settle a dispute: pay developer or refund client.
    function resolveDispute(
        uint256 projectId,
        uint256 featureId,
        bool payDeveloper
    ) external nonReentrant {
        Project storage p = _getProject(projectId);
        if (msg.sender != p.reviewer) revert UnauthorizedRole();

        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Disputed) revert InvalidFeatureState(f.state);

        DeveloperRecord storage dev = _developerRecords[p.developer];
        if (payDeveloper) {
            emit DisputeResolved(projectId, featureId, msg.sender, true);
            _payDisputedFeature(p, f, projectId, featureId);
        } else {
            _markSettled(p, f, projectId, FeatureState.Refunded);
            emit DisputeResolved(projectId, featureId, msg.sender, false);
            emit FeatureRefunded(projectId, featureId, p.client, f.price);
            dev.disputesLost += 1;
            _emitDeveloperRecord(p.developer);
            IERC20(p.token).safeTransfer(p.client, f.price);
        }
    }

    /// @notice Fallback when the reviewer has not decided within REVIEWER_TIMEOUT (SRS FR-7.7).
    /// Anyone may call it. If the feature had passed all its checks, the developer is paid
    /// (the SRS default). If it was disputed after failing, there is no evidence it was met,
    /// so it goes back to "tests failed": the developer may resubmit before the deadline and
    /// the client may reclaim after deadline plus grace, as before the dispute.
    function applyReviewerTimeout(uint256 projectId, uint256 featureId) external nonReentrant {
        Project storage p = _getProject(projectId);
        Feature storage f = _getFeature(p, projectId, featureId);
        if (f.state != FeatureState.Disputed) revert InvalidFeatureState(f.state);
        uint256 availableAt = disputeOpenedAt[projectId][featureId] + REVIEWER_TIMEOUT;
        if (block.timestamp < availableAt) revert ReviewerTimeoutNotReached(availableAt);

        if (f.reviewWindowEndsAt != 0) {
            emit DisputeTimedOut(projectId, featureId, true);
            _payDisputedFeature(p, f, projectId, featureId);
        } else {
            f.state = FeatureState.SubmittedFailed;
            f.disputedCheckHash = bytes32(0);
            failedDisputeTimedOut[projectId][featureId] = true;
            emit DisputeTimedOut(projectId, featureId, false);
        }
    }

    // -------------------------------------------------------------------------
    // Mutual early cancel (SRS FR-6.3): one side proposes a split of everything
    // still locked, the other side accepts the same split. Funds can only go to
    // the project's own client and developer.
    // -------------------------------------------------------------------------

    /// @notice Client or developer offers to end the project now. Proposing again
    /// (by either side) replaces the open offer, which is how a counter-offer works.
    function proposeMutualCancel(uint256 projectId, uint256 developerAmount) external {
        Project storage p = _getProject(projectId);
        if (msg.sender != p.client && msg.sender != p.developer) revert UnauthorizedRole();
        _requireFundedOrActive(p);
        uint256 locked = _lockedBalance(p, projectId);
        if (locked == 0) revert NothingLocked();
        if (developerAmount > locked) revert CancelSplitTooLarge(locked);

        _cancelProposals[projectId] = CancelProposal({
            proposer: msg.sender,
            developerAmount: developerAmount,
            lockedAmount: locked
        });
        emit MutualCancelProposed(projectId, msg.sender, developerAmount, locked);
    }

    function withdrawMutualCancel(uint256 projectId) external {
        _getProject(projectId);
        CancelProposal storage c = _cancelProposals[projectId];
        if (c.proposer == address(0)) revert NoCancelProposal();
        if (msg.sender != c.proposer) revert UnauthorizedRole();
        delete _cancelProposals[projectId];
        emit MutualCancelWithdrawn(projectId, msg.sender);
    }

    /// @notice The other side accepts. developerAmount must repeat the offer, so a
    /// replaced offer can never be accepted by mistake, and the locked balance must
    /// not have changed since the offer (no feature settled in between).
    function acceptMutualCancel(uint256 projectId, uint256 developerAmount) external nonReentrant {
        Project storage p = _getProject(projectId);
        CancelProposal memory c = _cancelProposals[projectId];
        if (c.proposer == address(0)) revert NoCancelProposal();
        address counterparty = c.proposer == p.client ? p.developer : p.client;
        if (msg.sender != counterparty) revert UnauthorizedRole();
        _requireFundedOrActive(p);
        if (developerAmount != c.developerAmount) revert CancelSplitMismatch(c.developerAmount, developerAmount);
        uint256 locked = _lockedBalance(p, projectId);
        if (locked != c.lockedAmount) revert CancelProposalStale(c.lockedAmount, locked);

        delete _cancelProposals[projectId];
        for (uint256 i = 0; i < p.featureCount; i++) {
            Feature storage f = _features[projectId][i];
            if (_isOpen(f.state)) f.state = FeatureState.Cancelled;
        }
        p.settledCount = p.featureCount;
        p.state = ProjectState.Cancelled;

        uint256 clientAmount = locked - developerAmount;
        emit MutualCancelAccepted(projectId, developerAmount, clientAmount);
        emit ProjectCancelled(projectId, msg.sender);

        if (developerAmount > 0) IERC20(p.token).safeTransfer(p.developer, developerAmount);
        if (clientAmount > 0) IERC20(p.token).safeTransfer(p.client, clientAmount);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function getProject(uint256 projectId) external view returns (Project memory) {
        return _getProject(projectId);
    }

    function getFeature(uint256 projectId, uint256 featureId) external view returns (Feature memory) {
        Project storage p = _getProject(projectId);
        return _getFeature(p, projectId, featureId);
    }

    function getCancelProposal(uint256 projectId) external view returns (CancelProposal memory) {
        _getProject(projectId);
        return _cancelProposals[projectId];
    }

    /// @notice Funds still held for this project's unsettled features.
    function lockedBalance(uint256 projectId) external view returns (uint256) {
        Project storage p = _getProject(projectId);
        if (p.state != ProjectState.Funded && p.state != ProjectState.Active) return 0;
        return _lockedBalance(p, projectId);
    }

    function getDeveloperRecord(address account) external view returns (DeveloperRecord memory) {
        return _developerRecords[account];
    }

    function getClientRecord(address account) external view returns (ClientRecord memory) {
        return _clientRecords[account];
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _getProject(uint256 projectId) internal view returns (Project storage p) {
        p = _projects[projectId];
        if (p.client == address(0)) revert ProjectNotFound();
    }

    function _getFeature(
        Project storage p,
        uint256 projectId,
        uint256 featureId
    ) internal view returns (Feature storage) {
        if (featureId >= p.featureCount) revert FeatureNotFound();
        return _features[projectId][featureId];
    }

    function _isOpen(FeatureState s) internal pure returns (bool) {
        return
            s == FeatureState.Pending ||
            s == FeatureState.SubmittedFailed ||
            s == FeatureState.Passed ||
            s == FeatureState.Disputed;
    }

    function _lockedBalance(Project storage p, uint256 projectId) internal view returns (uint256 total) {
        for (uint256 i = 0; i < p.featureCount; i++) {
            Feature storage f = _features[projectId][i];
            if (_isOpen(f.state)) total += f.price;
        }
    }

    function _requireFundedOrActive(Project storage p) internal view {
        if (p.state != ProjectState.Funded && p.state != ProjectState.Active) {
            revert InvalidProjectState(ProjectState.Active, p.state);
        }
    }

    /// @dev Pays a disputed feature to the developer, counting it as a dispute the developer won.
    function _payDisputedFeature(Project storage p, Feature storage f, uint256 projectId, uint256 featureId) internal {
        _markSettled(p, f, projectId, FeatureState.Paid);
        emit FeaturePaid(projectId, featureId, p.developer, f.price);
        DeveloperRecord storage dev = _developerRecords[p.developer];
        // A feature disputed after failing its checks never counted as delivered;
        // a ruling for the developer makes it delivered now.
        if (f.reviewWindowEndsAt == 0) dev.featuresDelivered += 1;
        dev.featuresPaid += 1;
        dev.disputesWon += 1;
        _clientRecords[p.client].disputesLost += 1;
        _emitDeveloperRecord(p.developer);
        _emitClientRecord(p.client);
        IERC20(p.token).safeTransfer(p.developer, f.price);
    }

    function _recordPaid(address developer) internal {
        _developerRecords[developer].featuresPaid += 1;
        _emitDeveloperRecord(developer);
    }

    /// @dev counters: featuresDelivered, featuresPaid, disputesWon, disputesLost
    function _emitDeveloperRecord(address account) internal {
        DeveloperRecord storage r = _developerRecords[account];
        emit ReputationUpdated(account, true, r.featuresDelivered, r.featuresPaid, r.disputesWon, r.disputesLost);
    }

    /// @dev counters: projectsFunded, featuresPaidOnTime, disputesOpened, disputesLost
    function _emitClientRecord(address account) internal {
        ClientRecord storage r = _clientRecords[account];
        emit ReputationUpdated(account, false, r.projectsFunded, r.featuresPaidOnTime, r.disputesOpened, r.disputesLost);
    }

    function _markSettled(
        Project storage p,
        Feature storage f,
        uint256 projectId,
        FeatureState newState
    ) internal {
        f.state = newState;
        p.settledCount += 1;
        if (p.settledCount == p.featureCount) {
            p.state = ProjectState.Completed;
            emit ProjectCompleted(projectId);
        }
    }
}
