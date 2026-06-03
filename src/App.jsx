import { useEffect, useState } from 'react';
import { parseEther, formatEther } from 'ethers';
import { getContracts, getReadContracts, getSigner } from './eth';
import { NFT_ADDR, MARKET_ADDR } from './config';
import './App.css';

function ipfsToHttp(uri) {
  if (!uri) return '';
  if (uri.startsWith('ipfs://')) return `https://ipfs.io/ipfs/${uri.slice(7)}`;
  return uri;
}

export default function App() {
  // ── Wallet ──
  const [account, setAccount]   = useState('');
  const [chainOk, setChainOk]   = useState(false);

  // ── Contract addresses (persisted in localStorage) ──
  const [nftAddr,    setNftAddr]    = useState(() => localStorage.getItem('apex_nft_addr')    || NFT_ADDR);
  const [marketAddr, setMarketAddr] = useState(() => localStorage.getItem('apex_market_addr') || MARKET_ADDR);

  // ── Settings panel ──
  const [showSettings,    setShowSettings]    = useState(false);
  const [draftNftAddr,    setDraftNftAddr]    = useState(nftAddr);
  const [draftMarketAddr, setDraftMarketAddr] = useState(marketAddr);

  // ── NFT gallery ──
  const [myNFTs,      setMyNFTs]      = useState([]);
  const [loadingNFTs, setLoadingNFTs] = useState(false);

  // ── Stats ──
  const [total, setTotal] = useState(0);

  // ── Action forms ──
  const [mintURI,       setMintURI]       = useState('');
  const [listTokenId,   setListTokenId]   = useState('');
  const [listPrice,     setListPrice]     = useState('');
  const [buyId,         setBuyId]         = useState('');
  const [listing,       setListing]       = useState(null);
  const [transferTokenId, setTransferTokenId] = useState('');
  const [transferTo,    setTransferTo]    = useState('');

  // ─── Init ────────────────────────────────────────────────────────────────
  useEffect(() => {
    connectWallet();
    if (window.ethereum) {
      window.ethereum.on('accountsChanged', () => window.location.reload());
      window.ethereum.on('chainChanged',    () => window.location.reload());
    }
  }, []);

  useEffect(() => {
    if (account) loadMyNFTs(nftAddr, marketAddr);
  }, [account, nftAddr]);

  // ─── Wallet ───────────────────────────────────────────────────────────────
  async function connectWallet() {
    try {
      const signer  = await getSigner();
      const addr    = await signer.getAddress();
      const network = await signer.provider.getNetwork();
      setAccount(addr);
      setChainOk(Number(network.chainId) === 11155111);
      const { nft } = await getReadContracts({ nftAddr, marketAddr });
      setTotal(Number(await nft.totalMinted()));
    } catch (e) { console.error(e); }
  }

  async function disconnectWallet() {
    try {
      // wallet_revokePermissions is supported on MetaMask >= 11
      await window.ethereum.request({
        method: 'wallet_revokePermissions',
        params: [{ eth_accounts: {} }],
      });
    } catch (e) {
      console.warn('wallet_revokePermissions not supported — clearing local state only', e);
    }
    setAccount('');
    setChainOk(false);
    setMyNFTs([]);
    setTotal(0);
  }

  // ─── NFT gallery ──────────────────────────────────────────────────────────
  async function loadMyNFTs(na = nftAddr, ma = marketAddr) {
    if (!account) return;
    setLoadingNFTs(true);
    setMyNFTs([]);
    try {
      const { nft } = await getReadContracts({ nftAddr: na, marketAddr: ma });
      const tot = Number(await nft.totalMinted());
      setTotal(tot);

      // Collect owned token IDs
      const owned = [];
      for (let id = 1; id <= tot; id++) {
        try {
          const owner = await nft.ownerOf(id);
          if (owner.toLowerCase() === account.toLowerCase()) {
            const uri = await nft.tokenURI(id);
            owned.push({ tokenId: id, uri });
          }
        } catch { /* burned or non-existent */ }
      }

      // Fetch metadata in parallel
      const withMeta = await Promise.all(
        owned.map(async (item) => {
          try {
            const res  = await fetch(ipfsToHttp(item.uri));
            const meta = await res.json();
            return { ...item, meta };
          } catch {
            return { ...item, meta: null };
          }
        })
      );
      setMyNFTs(withMeta);
    } catch (e) {
      console.error('loadMyNFTs error:', e);
    } finally {
      setLoadingNFTs(false);
    }
  }

  // ─── Settings ─────────────────────────────────────────────────────────────
  function openSettings() {
    setDraftNftAddr(nftAddr);
    setDraftMarketAddr(marketAddr);
    setShowSettings(true);
  }

  function saveSettings() {
    localStorage.setItem('apex_nft_addr',    draftNftAddr);
    localStorage.setItem('apex_market_addr', draftMarketAddr);
    setNftAddr(draftNftAddr);
    setMarketAddr(draftMarketAddr);
    setShowSettings(false);
    if (account) loadMyNFTs(draftNftAddr, draftMarketAddr);
  }

  function resetSettings() {
    setDraftNftAddr(NFT_ADDR);
    setDraftMarketAddr(MARKET_ADDR);
  }

  // ─── Contract actions ────────────────────────────────────────────────────
  async function mint() {
    if (!mintURI) return alert('Set tokenURI (ipfs://...) first');
    const { nft } = await getContracts({ nftAddr, marketAddr });
    const tx = await nft.mintTo(account, mintURI);
    await tx.wait();
    const newTotal = Number(await nft.totalMinted());
    setTotal(newTotal);
    setMintURI('');
    alert(`Minted! Total minted: ${newTotal}`);
    loadMyNFTs();
  }

  async function approveAll() {
    const { nft, market } = await getContracts({ nftAddr, marketAddr });
    const tx = await nft.setApprovalForAll(await market.getAddress(), true);
    await tx.wait();
    alert('Marketplace approved for all your NFTs');
  }

  async function list() {
    if (!listTokenId || !listPrice) return;
    const { market } = await getContracts({ nftAddr, marketAddr });
    const tx = await market.listItem(nftAddr, BigInt(listTokenId), parseEther(listPrice));
    await tx.wait();
    setListTokenId('');
    setListPrice('');
    alert('Listed!');
  }

  async function fetchListing() {
    if (!buyId) return;
    const { market } = await getContracts({ nftAddr, marketAddr });
    const L = await market.getListing(BigInt(buyId));
    setListing({
      seller:  L.seller,
      nft:     L.nft,
      tokenId: Number(L.tokenId),
      price:   formatEther(L.price),
      active:  L.active,
    });
  }

  async function buy() {
    if (!buyId) return;
    const { market } = await getContracts({ nftAddr, marketAddr });
    const L = await market.getListing(BigInt(buyId));
    if (!L.active) return alert('Listing inactive');
    const tx = await market.buy(BigInt(buyId), { value: L.price });
    await tx.wait();
    alert('Purchased!');
    loadMyNFTs();
  }

  async function transferNFT() {
    if (!transferTokenId || !transferTo) return alert('Enter token ID and recipient address');
    try {
      const { nft } = await getContracts({ nftAddr, marketAddr });
      const tx = await nft['safeTransferFrom(address,address,uint256)'](
        account, transferTo, BigInt(transferTokenId)
      );
      await tx.wait();
      setTransferTokenId('');
      setTransferTo('');
      alert('NFT transferred!');
      loadMyNFTs();
    } catch (e) {
      alert('Transfer failed: ' + (e?.message || e));
    }
  }

  // ─── Render ───────────────────────────────────────────────────────────────
  return (
    <div>

      {/* ── Navbar ── */}
      <nav className="navbar">
        <div className="navbar-inner">
          <div className="nav-brand">
            <span className="brand-icon">◆</span>
            <span className="brand-name">ApexNFT</span>
            <span className="brand-network">Sepolia</span>
          </div>

          <div className="nav-wallet">
            {account ? (
              <>
                <div className="wallet-badge">
                  <span className="wallet-dot" />
                  <span>{account.slice(0, 6)}…{account.slice(-4)}</span>
                </div>
                <span className={`chain-badge ${chainOk ? 'ok' : 'error'}`}>
                  {chainOk ? '✓ Sepolia' : '✗ Wrong network'}
                </span>
                <button className="btn-icon" onClick={disconnectWallet} title="Disconnect wallet">⏻</button>
              </>
            ) : (
              <button className="btn-connect" onClick={connectWallet}>Connect Wallet</button>
            )}
            <button className="btn-icon" onClick={openSettings} title="Contract settings">⚙</button>
          </div>
        </div>
      </nav>

      {/* ── Settings drawer ── */}
      {showSettings && (
        <div className="settings-overlay" onClick={() => setShowSettings(false)}>
          <div className="settings-panel" onClick={e => e.stopPropagation()}>
            <div className="settings-header">
              <h3>Contract Settings</h3>
              <button className="btn-icon" onClick={() => setShowSettings(false)}>✕</button>
            </div>
            <p className="settings-desc">
              Override contract addresses. Values persist in localStorage and take
              effect immediately after saving.
            </p>
            <hr className="settings-divider" />
            <div className="field-group">
              <label>NFT Contract Address</label>
              <input
                className="input mono"
                value={draftNftAddr}
                onChange={e => setDraftNftAddr(e.target.value)}
                spellCheck={false}
              />
            </div>
            <div className="field-group">
              <label>Marketplace Contract Address</label>
              <input
                className="input mono"
                value={draftMarketAddr}
                onChange={e => setDraftMarketAddr(e.target.value)}
                spellCheck={false}
              />
            </div>
            <div className="btn-row">
              <button className="btn-secondary" onClick={resetSettings}>Reset to defaults</button>
              <button className="btn-primary" onClick={saveSettings}>Save & Apply</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Hero ── */}
      <div className="hero">
        <h1>Sepolia NFT Marketplace</h1>
        <p>Mint, list, and trade NFTs on the Sepolia testnet powered by ERC-721.</p>
        <div className="stat-strip">
          <div className="stat-pill">
            <span className="stat-label">Total Minted</span>
            <span className="stat-value">{total}</span>
          </div>
          <div className="stat-pill">
            <span className="stat-label">Your NFTs</span>
            <span className="stat-value">{myNFTs.length}</span>
          </div>
        </div>
      </div>

      {/* ── Action cards ── */}
      <main className="main-grid">

        {/* Mint */}
        <div className="card">
          <div className="card-header">
            <h2>Mint NFT</h2>
            <span className="badge-owner">Owner only</span>
          </div>
          <p className="card-desc">
            Mint a new token to your wallet. Provide an IPFS metadata URI that
            follows the OpenSea metadata standard.
          </p>
          <div className="field-group">
            <label>Metadata URI</label>
            <input
              className="input"
              placeholder="ipfs://..."
              value={mintURI}
              onChange={e => setMintURI(e.target.value)}
            />
          </div>
          <button className="btn-primary" onClick={mint} disabled={!account}>
            Mint NFT
          </button>
        </div>

        {/* List */}
        <div className="card">
          <div className="card-header"><h2>List for Sale</h2></div>
          <p className="card-desc">
            Approve the marketplace contract then list your NFT at a fixed ETH price.
          </p>
          <div className="field-row">
            <div className="field-group">
              <label>Token ID</label>
              <input
                className="input"
                placeholder="1"
                value={listTokenId}
                onChange={e => setListTokenId(e.target.value)}
              />
            </div>
            <div className="field-group">
              <label>Price (ETH)</label>
              <input
                className="input"
                placeholder="0.01"
                value={listPrice}
                onChange={e => setListPrice(e.target.value)}
              />
            </div>
          </div>
          <div className="btn-row">
            <button className="btn-secondary" onClick={approveAll} disabled={!account}>
              Approve Marketplace
            </button>
            <button className="btn-primary" onClick={list} disabled={!account}>
              List
            </button>
          </div>
        </div>

        {/* Buy */}
        <div className="card">
          <div className="card-header"><h2>Buy NFT</h2></div>
          <p className="card-desc">
            Enter a listing ID to preview details and purchase at the listed price.
          </p>
          <div className="field-group">
            <label>Listing ID</label>
            <div className="input-action">
              <input
                className="input"
                placeholder="0"
                value={buyId}
                onChange={e => { setBuyId(e.target.value); setListing(null); }}
              />
              <button className="btn-ghost" onClick={fetchListing} disabled={!account}>Fetch</button>
            </div>
          </div>
          {listing && (
            <div className="listing-preview">
              <div className="listing-row">
                <span>Seller</span>
                <span className="mono">{listing.seller.slice(0, 8)}…{listing.seller.slice(-6)}</span>
              </div>
              <div className="listing-row">
                <span>Token ID</span>
                <span>{listing.tokenId}</span>
              </div>
              <div className="listing-row">
                <span>Price</span>
                <span className="price">{listing.price} ETH</span>
              </div>
              <div className="listing-row">
                <span>Status</span>
                <span className={listing.active ? 'status-active' : 'status-inactive'}>
                  {listing.active ? '● Active' : '○ Inactive'}
                </span>
              </div>
            </div>
          )}
          <button
            className="btn-primary"
            onClick={buy}
            disabled={!listing?.active}
          >
            {listing ? `Buy for ${listing.price} ETH` : 'Buy NFT'}
          </button>
        </div>

        {/* Transfer */}
        <div className="card">
          <div className="card-header"><h2>Transfer NFT</h2></div>
          <p className="card-desc">
            Send an NFT you own directly to another wallet address on Sepolia.
          </p>
          <div className="field-group">
            <label>Token ID</label>
            <input
              className="input"
              placeholder="1"
              value={transferTokenId}
              onChange={e => setTransferTokenId(e.target.value)}
            />
          </div>
          <div className="field-group">
            <label>Recipient Address</label>
            <input
              className="input mono"
              placeholder="0x..."
              value={transferTo}
              onChange={e => setTransferTo(e.target.value)}
            />
          </div>
          <button className="btn-outline" onClick={transferNFT} disabled={!account}>
            Transfer
          </button>
        </div>

      </main>

      {/* ── NFT Gallery ── */}
      <section className="gallery-section">
        <div className="gallery-header">
          <div>
            <h2 className="gallery-title">My Collection</h2>
            <p className="gallery-sub">
              {account
                ? `${account.slice(0, 6)}…${account.slice(-4)}`
                : 'Connect your wallet to see your NFTs'}
            </p>
          </div>
          {account && (
            <button
              className={`btn-refresh ${loadingNFTs ? 'spinning' : ''}`}
              onClick={() => loadMyNFTs()}
              disabled={loadingNFTs}
              title="Refresh collection"
            >
              ⟳
            </button>
          )}
        </div>

        {!account && (
          <div className="gallery-empty">
            <div className="empty-icon">◆</div>
            <p>Connect your wallet to view your NFT collection.</p>
          </div>
        )}

        {account && loadingNFTs && (
          <div className="gallery-loading">
            <div className="spinner" />
            <p>Scanning {total} token{total !== 1 ? 's' : ''}…</p>
          </div>
        )}

        {account && !loadingNFTs && myNFTs.length === 0 && (
          <div className="gallery-empty">
            <div className="empty-icon">◆</div>
            <p>No NFTs found in this wallet.</p>
          </div>
        )}

        {myNFTs.length > 0 && (
          <div className="nft-grid">
            {myNFTs.map(({ tokenId, uri, meta }) => (
              <div key={tokenId} className="nft-card">
                <div className="nft-img-wrap">
                  {meta?.image
                    ? <img
                        src={ipfsToHttp(meta.image)}
                        alt={meta?.name || `#${tokenId}`}
                        className="nft-img"
                      />
                    : <div className="nft-img-placeholder">◆</div>
                  }
                </div>
                <div className="nft-info">
                  <div className="nft-name">{meta?.name || `Token #${tokenId}`}</div>
                  <div className="nft-id">#{tokenId}</div>
                  {meta?.description && (
                    <p className="nft-desc">{meta.description}</p>
                  )}
                  {meta?.attributes?.length > 0 && (
                    <div className="nft-attrs">
                      {meta.attributes.map((a, i) => (
                        <span key={i} className="nft-attr">
                          <span className="attr-type">{a.trait_type}</span>
                          <span className="attr-val">{a.value}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="nft-actions">
                    <button
                      className="btn-nft-action"
                      onClick={() => {
                        setListTokenId(String(tokenId));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      List
                    </button>
                    <button
                      className="btn-nft-action outline"
                      onClick={() => {
                        setTransferTokenId(String(tokenId));
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Transfer
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <footer className="footer">
        ApexNFT · Built on{' '}
        <a href="https://sepolia.etherscan.io" target="_blank" rel="noreferrer">Sepolia</a>
        {' '}· Powered by ApexDevs
      </footer>

    </div>
  );
}
