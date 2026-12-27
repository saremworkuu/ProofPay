import { BrowserProvider, getAddress, isAddress, verifyMessage } from 'ethers';

export function shortenWallet(address: string, chars = 4): string {
  if (!address) return '';
  if (address.length < chars * 2 + 4) return address;
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

export function normalizeAddress(address: string): string {
  try {
    return getAddress(address);
  } catch {
    return address;
  }
}

export function isValidWalletAddress(address: string): boolean {
  return isAddress(address.trim());
}

export function buildLoginMessage(wallet: string, nonce: string): string {
  return [
    'ProofPay Sign-In (Testnet)',
    '',
    'Sign this message to prove you own this wallet address.',
    'This action does not send a transaction or cost any gas.',
    '',
    `Wallet: ${wallet}`,
    `Nonce: ${nonce}`,
    `Issued At: ${new Date().toISOString()}`,
  ].join('\n');
}

export function generateNonce(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function hasInjectedWallet(): boolean {
  return typeof window !== 'undefined' && Boolean((window as EthereumWindow).ethereum);
}

interface EthereumProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface EthereumWindow extends Window {
  ethereum?: EthereumProvider;
}

interface RpcErrorLike {
  code?: number | string;
  message?: string;
}

export function getWalletErrorMessage(err: unknown): string {
  const rpcErr = err as RpcErrorLike | null;
  const code = rpcErr?.code;
  const msg =
    err instanceof Error
      ? err.message
      : typeof rpcErr?.message === 'string'
      ? rpcErr.message
      : '';

  if (code === 4001 || code === 'ACTION_REJECTED') {
    return 'Connection or signature was cancelled in your wallet.';
  }
  if (code === -32002) {
    return 'A wallet request is already open. Check your wallet extension popup.';
  }
  if (
    msg.toLowerCase().includes('failed to connect to metamask') ||
    msg.toLowerCase().includes('metamask')
  ) {
    return isEmbeddedIframe()
      ? 'MetaMask cannot connect inside this embedded preview window. Unlock MetaMask and open the app in its own tab, or pick a testnet demo account below to continue.'
      : 'Could not connect to MetaMask. Make sure the extension is unlocked and reload the page.';
  }
  return msg || 'Unable to connect wallet. Try one of the testnet demo accounts below.';
}

export async function connectInjectedWallet(): Promise<{
  wallet: string;
  networkName: string;
}> {
  const eth = (window as EthereumWindow).ethereum;
  if (!eth) {
    throw new Error('No browser wallet detected. Use one of the testnet demo accounts below.');
  }

  let accounts: string[];
  try {
    accounts = (await eth.request({ method: 'eth_requestAccounts' })) as string[];
  } catch (err) {
    throw new Error(getWalletErrorMessage(err));
  }

  if (!accounts || accounts.length === 0) {
    throw new Error('Wallet connection was cancelled.');
  }

  let networkName = 'Sepolia Testnet';
  try {
    const provider = new BrowserProvider(eth);
    const network = await provider.getNetwork();
    networkName =
      network.name === 'unknown' ? `Chain ${network.chainId.toString()}` : network.name;
  } catch {
    networkName = 'Unknown network';
  }

  return {
    wallet: getAddress(accounts[0]),
    networkName,
  };
}

export async function signLoginMessageWithInjectedWallet(
  message: string
): Promise<{ signature: string; recoveredWallet: string }> {
  const eth = (window as EthereumWindow).ethereum;
  if (!eth) {
    throw new Error('No browser wallet detected.');
  }
  try {
    const provider = new BrowserProvider(eth);
    const signer = await provider.getSigner();
    const signature = await signer.signMessage(message);
    const recoveredWallet = verifyMessage(message, signature);
    return { signature, recoveredWallet };
  } catch (err) {
    throw new Error(getWalletErrorMessage(err));
  }
}

export function createDemoSignature(wallet: string, message: string): string {
  // Deterministic preview-only signature string clearly marked as testnet demo mode.
  let hash = 0;
  const seed = `${wallet}:${message}`;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const hex = hash.toString(16).padStart(8, '0').repeat(8);
  return `0x${hex.slice(0, 64)}demo`;
}
