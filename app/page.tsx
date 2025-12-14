"use client";

import { useState, useEffect } from 'react';
import { ethers } from 'ethers';

// Update these with your deployed addresses
const SEPOLIA_CONFIG = require('../lib/sepolia-config.json')

const BOUNDARIES = {
  targetLTV: { min: 10, max: 80, default: 70 },
  stopLoss: { min: 80, max: 95, default: 85 },
  borrowStep: { min: 10, max: 1000, default: 50 },
  minLiquidity: { min: 100, max: 10000, default: 1000 },
  maxSlippage: { min: 0.1, max: 5, default: 1 }
};

export default function DefiLeverageApp() {
  const [provider, setProvider] = useState(null);
  const [signer, setSigner] = useState(null);
  const [account, setAccount] = useState('');
  const [chainId, setChainId] = useState(0);
  const [events, setEvents] = useState([]);
  const [userState, setUserState] = useState(null);
  const [activeTab, setActiveTab] = useState('position');
  const [isConnected, setIsConnected] = useState(false);
  const [hasStrategy, setHasStrategy] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  
  // Balances
  const [wethBalance, setWethBalance] = useState('0');
  const [usdcBalance, setUsdcBalance] = useState('0');
  
  // Strategy parameters
  const [targetLTV, setTargetLTV] = useState(BOUNDARIES.targetLTV.default);
  const [stopLoss, setStopLoss] = useState(BOUNDARIES.stopLoss.default);
  const [borrowStep, setBorrowStep] = useState(BOUNDARIES.borrowStep.default);
  const [minLiquidity, setMinLiquidity] = useState(BOUNDARIES.minLiquidity.default);
  const [maxSlippage, setMaxSlippage] = useState(BOUNDARIES.maxSlippage.default);
  const [collateralAmount, setCollateralAmount] = useState(1);

  useEffect(() => {
    checkWalletConnection();
  }, []);

  useEffect(() => {
    if (isConnected && provider && account) {
      loadBalances();
      loadUserState();
      loadUserStrategy();
      listenForEvents();
    }
  }, [isConnected, provider, account]);

  const checkWalletConnection = async () => {
    if (typeof window.ethereum !== 'undefined') {
      try {
        const accounts = await window.ethereum.request({ method: 'eth_accounts' });
        if (accounts.length > 0) {
          connectWallet();
        }
      } catch (error) {
        console.error('Error checking wallet:', error);
      }
    }
  };

  const connectWallet = async () => {
    if (typeof window.ethereum === 'undefined') {
      addEvent('❌ Please install MetaMask');
      return;
    }

    try {
      const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
      const web3Provider = new ethers.BrowserProvider(window.ethereum);
      const web3Signer = await web3Provider.getSigner();
      const network = await web3Provider.getNetwork();
      
      if (Number(network.chainId) !== SEPOLIA_CONFIG.chainId) {
        try {
          await window.ethereum.request({
            method: 'wallet_switchEthereumChain',
            params: [{ chainId: `0x${SEPOLIA_CONFIG.chainId.toString(16)}` }],
          });
        } catch (switchError) {
          if (switchError.code === 4902) {
            addEvent('❌ Please add Sepolia network to MetaMask');
          }
          return;
        }
      }

      setProvider(web3Provider);
      setSigner(web3Signer);
      setAccount(accounts[0]);
      setChainId(Number(network.chainId));
      setIsConnected(true);
      
      addEvent('✅ Connected to Sepolia');

      // Listen for account changes
      window.ethereum.on('accountsChanged', handleAccountsChanged);
      window.ethereum.on('chainChanged', handleChainChanged);
    } catch (error) {
      addEvent('❌ Connection failed: ' + error.message);
    }
  };

  const handleAccountsChanged = (accounts) => {
    if (accounts.length === 0) {
      disconnectWallet();
    } else {
      setAccount(accounts[0]);
      addEvent('🔄 Account changed');
    }
  };

  const handleChainChanged = () => {
    window.location.reload();
  };

  const disconnectWallet = () => {
    setProvider(null);
    setSigner(null);
    setAccount('');
    setIsConnected(false);
    setHasStrategy(false);
    setUserState(null);
    addEvent('👋 Disconnected');
  };

  const loadBalances = async () => {
    if (!provider || !account) return;

    try {
      const wethContract = new ethers.Contract(
        SEPOLIA_CONFIG.weth,
        ['function balanceOf(address) view returns (uint256)'],
        provider
      );
      const usdcContract = new ethers.Contract(
        SEPOLIA_CONFIG.usdc,
        ['function balanceOf(address) view returns (uint256)'],
        provider
      );

      const wethBal = await wethContract.balanceOf(account);
      const usdcBal = await usdcContract.balanceOf(account);

      setWethBalance(Number(ethers.formatEther(wethBal)).toFixed(4));
      setUsdcBalance(Number(ethers.formatUnits(usdcBal, 6)).toFixed(2));
    } catch (error) {
      console.error('Error loading balances:', error);
    }
  };

  const loadUserState = async () => {
    if (!provider || !account) return;

    try {
      const helper = new ethers.Contract(
        SEPOLIA_CONFIG.loopOriginHelper,
        ['function getUserAccountData(address) view returns (uint256, uint256, uint256, uint256)'],
        provider
      );

      const [collateral, debt, availBorrow, ltv] = await helper.getUserAccountData(account);
      
      setUserState({
        collateral: Number(ethers.formatEther(collateral)).toFixed(4),
        debt: Number(ethers.formatUnits(debt, 6)).toFixed(2),
        availableBorrow: Number(ethers.formatUnits(availBorrow, 6)).toFixed(2),
        ltv: (Number(ltv) / 100).toFixed(1),
        healthFactor: debt > 0 ? ((Number(collateral) * 2000 * 10000) / Number(debt)).toFixed(1) : '∞'
      });
    } catch (error) {
      console.error('Error loading user state:', error);
    }
  };

  const loadUserStrategy = async () => {
    if (!provider || !account) return;

    try {
      const helper = new ethers.Contract(
        SEPOLIA_CONFIG.loopOriginHelper,
        ['function getStrategy(address) view returns (uint256, uint256, uint256, uint256, uint256, bool)'],
        provider
      );

      const strategy = await helper.getStrategy(account);
      
      if (strategy[5]) {
        setHasStrategy(true);
        setTargetLTV(Number(strategy[0]) / 100);
        setStopLoss(Number(strategy[1]) / 100);
        setMinLiquidity(Number(ethers.formatUnits(strategy[2], 6)));
        setBorrowStep(Number(ethers.formatUnits(strategy[3], 6)));
        setMaxSlippage(Number(strategy[4]) / 100);
      } else {
        setHasStrategy(false);
      }
    } catch (error) {
      setHasStrategy(false);
    }
  };

  const listenForEvents = () => {
    if (!provider) return;

    // Listen to origin StateUpdated events
    const helper = new ethers.Contract(
      SEPOLIA_CONFIG.loopOriginHelper,
      [
        'event OptedIn(address indexed user, uint256 initialCollateral)',
        'event StateUpdated(address indexed user, uint256 collateral, uint256 debt, uint256 currentLTV, uint256 availableLiquidity, uint256 oraclePrice, uint256 targetLTV, uint256 stopLoss, uint256 borrowStep, uint256 minLiquidity, uint256 maxSlippage, bool active)'
      ],
      provider
    );

    // Listen to executor events (informational only)
    const executor = new ethers.Contract(
      SEPOLIA_CONFIG.loopExecutor,
      [
        'event LoopStepExecuted(address indexed user, uint256 borrowed, uint256 supplied)',
        'event LoopCompleted(address indexed user, string reason)'
      ],
      provider
    );

    helper.on('OptedIn', (user, amount) => {
      if (user.toLowerCase() === account.toLowerCase()) {
        addEvent(`✅ Opted in with ${ethers.formatEther(amount)} WETH`);
        addEvent(`🚀 Reactive Network will start looping automatically`);
        loadUserState();
        loadUserStrategy();
      }
    });

    helper.on('StateUpdated', (user, collateral, debt, ltv) => {
      if (user.toLowerCase() === account.toLowerCase()) {
        addEvent(`📊 State: LTV ${(Number(ltv)/100).toFixed(2)}%`);
        loadUserState();
      }
    });

    executor.on('LoopStepExecuted', (user, borrowed, supplied) => {
      if (user.toLowerCase() === account.toLowerCase()) {
        addEvent(`⚡ Loop executed: ${ethers.formatUnits(borrowed, 6)} USDC → ${ethers.formatEther(supplied)} WETH`);
      }
    });

    executor.on('LoopCompleted', (user, reason) => {
      if (user.toLowerCase() === account.toLowerCase()) {
        addEvent(`✅ Loop completed: ${reason}`);
        setHasStrategy(false);
      }
    });

    addEvent('👂 Monitoring Sepolia events...');
  };

  const addEvent = (message) => {
    setEvents(prev => [`[${new Date().toLocaleTimeString()}] ${message}`, ...prev.slice(0, 49)]);
  };

  const handleFaucetWETH = async () => {
    if (!signer) return;
    setIsLoading(true);
    
    try {
      const weth = new ethers.Contract(
        SEPOLIA_CONFIG.weth,
        ['function faucet(uint256)'],
        signer
      );
      
      addEvent('💧 Claiming 10 WETH from faucet...');
      const tx = await weth.faucet(ethers.parseEther('10'));
      await tx.wait();
      
      addEvent('✅ Claimed 10 WETH');
      await loadBalances();
    } catch (error) {
      addEvent('❌ Faucet error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFaucetUSDC = async () => {
    if (!signer) return;
    setIsLoading(true);
    
    try {
      const usdc = new ethers.Contract(
        SEPOLIA_CONFIG.usdc,
        ['function faucet(uint256)'],
        signer
      );
      
      addEvent('💧 Claiming 10,000 USDC from faucet...');
      const tx = await usdc.faucet(ethers.parseUnits('10000', 6));
      await tx.wait();
      
      addEvent('✅ Claimed 10,000 USDC');
      await loadBalances();
    } catch (error) {
      addEvent('❌ Faucet error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleOptIn = async () => {
    if (!signer) return;
    
    if (targetLTV >= stopLoss) {
      addEvent('❌ Target LTV must be less than Stop Loss');
      return;
    }
    
    setIsLoading(true);
    
    try {
      addEvent('📝 Approving WETH...');
      
      const weth = new ethers.Contract(
        SEPOLIA_CONFIG.weth,
        ['function approve(address, uint256) returns (bool)'],
        signer
      );
      
      const amount = ethers.parseEther(collateralAmount.toString());
      const tx1 = await weth.approve(SEPOLIA_CONFIG.loopOriginHelper, amount);
      await tx1.wait();
      
      addEvent('✅ WETH approved');
      addEvent('📝 Opting in with strategy...');
      
      const helper = new ethers.Contract(
        SEPOLIA_CONFIG.loopOriginHelper,
        ['function optIn(uint256, uint256, uint256, uint256, uint256, uint256)'],
        signer
      );
      
      const tx2 = await helper.optIn(
        amount,
        Math.floor(targetLTV * 100),
        Math.floor(stopLoss * 100),
        ethers.parseUnits(borrowStep.toString(), 6),
        ethers.parseUnits(minLiquidity.toString(), 6),
        Math.floor(maxSlippage * 100)
      );
      
      addEvent('⏳ Waiting for confirmation...');
      await tx2.wait();
      
      addEvent('✅ Successfully opted in!');
      addEvent('🤖 Reactive Network will start looping automatically');
      addEvent('📡 Watch the Monitor tab for loop execution events');
      
      await loadUserState();
      await loadUserStrategy();
      await loadBalances();
    } catch (error) {
      addEvent('❌ Error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCrashPrice = async () => {
    if (!signer) return;
    setIsLoading(true);
    try {
      const oracle = new ethers.Contract(SEPOLIA_CONFIG.oracle, ['function setPrice(uint256)'], signer);
      const tx = await oracle.setPrice(1400e8);
      await tx.wait();
      addEvent('💥 Price crashed to $1,400');
    } catch (error) {
      addEvent('❌ Error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestorePrice = async () => {
    if (!signer) return;
    setIsLoading(true);
    try {
      const oracle = new ethers.Contract(SEPOLIA_CONFIG.oracle, ['function setPrice(uint256)'], signer);
      const tx = await oracle.setPrice(2000e8);
      await tx.wait();
      addEvent('✅ Price restored to $2,000');
    } catch (error) {
      addEvent('❌ Error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDrainLiquidity = async () => {
    if (!signer) return;
    setIsLoading(true);
    try {
      const pool = new ethers.Contract(SEPOLIA_CONFIG.lendingPool, ['function setAvailableLiquidity(uint256)'], signer);
      const tx = await pool.setAvailableLiquidity(100e6);
      await tx.wait();
      addEvent('⚠️ Pool drained to 100 USDC');
    } catch (error) {
      addEvent('❌ Error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRestoreLiquidity = async () => {
    if (!signer) return;
    setIsLoading(true);
    try {
      const pool = new ethers.Contract(SEPOLIA_CONFIG.lendingPool, ['function setAvailableLiquidity(uint256)'], signer);
      const tx = await pool.setAvailableLiquidity(1000000e6);
      await tx.wait();
      addEvent('✅ Liquidity restored to 1M USDC');
    } catch (error) {
      addEvent('❌ Error: ' + error.message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0e1a] text-white">
      {/* Header */}
      <header className="border-b border-cyan-500/20 bg-black/40 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="text-3xl font-black bg-gradient-to-r from-cyan-400 to-purple-400 bg-clip-text text-transparent">
                LASNA
              </div>
              <div className="text-xs font-mono text-cyan-400/70 uppercase">
                Leverage Automation
              </div>
            </div>
            
            <div className="flex items-center gap-4">
              {isConnected ? (
                <>
                  <div className="flex items-center gap-2 px-4 py-2 rounded-lg border border-green-500/30 bg-green-500/5">
                    <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
                    <div className="text-xs font-mono text-green-400">SEPOLIA</div>
                  </div>
                  <div className="text-xs font-mono text-gray-400">
                    {account.slice(0, 6)}...{account.slice(-4)}
                  </div>
                  <button
                    onClick={disconnectWallet}
                    className="px-4 py-2 rounded-lg border border-red-500/30 bg-red-500/5 text-red-400 text-xs font-mono hover:bg-red-500/10 transition"
                  >
                    Disconnect
                  </button>
                </>
              ) : (
                <button
                  onClick={connectWallet}
                  className="px-6 py-2 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 font-bold text-sm transition"
                >
                  Connect Wallet
                </button>
              )}
            </div>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Wallet Balances & Faucet */}
        {isConnected && (
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-cyan-500/20 rounded-xl p-4 bg-black/40">
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-mono text-gray-400">WETH Balance</div>
                <div className="text-2xl font-bold text-cyan-400">{wethBalance}</div>
              </div>
              <button
                onClick={handleFaucetWETH}
                disabled={isLoading}
                className="w-full py-2 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-400 text-sm font-mono transition disabled:opacity-50"
              >
                💧 Claim 10 WETH
              </button>
            </div>

            <div className="border border-purple-500/20 rounded-xl p-4 bg-black/40">
              <div className="flex items-center justify-between mb-3">
                <div className="text-sm font-mono text-gray-400">USDC Balance</div>
                <div className="text-2xl font-bold text-purple-400">{usdcBalance}</div>
              </div>
              <button
                onClick={handleFaucetUSDC}
                disabled={isLoading}
                className="w-full py-2 rounded-lg bg-purple-600/20 hover:bg-purple-600/30 border border-purple-500/30 text-purple-400 text-sm font-mono transition disabled:opacity-50"
              >
                💧 Claim 10,000 USDC
              </button>
            </div>
          </div>
        )}

        {/* Tabs */}
        <div className="flex gap-2 mb-8 overflow-x-auto">
          {[
            { id: 'position', label: 'Position', icon: '◆' },
            { id: 'strategy', label: 'Strategy', icon: '⚙' },
            { id: 'scenarios', label: 'Stress Tests', icon: '⚡' },
            { id: 'monitor', label: 'Monitor', icon: '◉' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`
                px-5 py-3 rounded-lg font-mono text-xs uppercase tracking-wider transition-all whitespace-nowrap
                ${activeTab === tab.id 
                  ? 'bg-gradient-to-r from-cyan-500/20 to-blue-500/20 border border-cyan-500/50 text-cyan-400' 
                  : 'border border-gray-700/50 text-gray-400 hover:border-cyan-500/30'
                }
              `}
            >
              <span className="mr-2">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </div>

        {!isConnected ? (
          <div className="text-center py-20">
            <div className="text-6xl mb-6">🔌</div>
            <div className="text-2xl font-bold mb-2">Connect Your Wallet</div>
            <div className="text-gray-400 mb-8">Connect to Sepolia to start using LASNA</div>
            <button
              onClick={connectWallet}
              className="px-8 py-4 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 font-bold text-lg transition"
            >
              Connect Wallet
            </button>
          </div>
        ) : (
          <>
            {/* Position Tab */}
            {activeTab === 'position' && userState && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {[
                    { label: 'Collateral', value: userState.collateral, unit: 'WETH', gradient: 'from-cyan-400 to-cyan-300' },
                    { label: 'Debt', value: userState.debt, unit: 'USDC', gradient: 'from-purple-400 to-purple-300' },
                    { label: 'Avail Borrow', value: userState.availableBorrow, unit: 'USDC', gradient: 'from-blue-400 to-blue-300' },
                    { label: 'LTV', value: userState.ltv, unit: '%', gradient: 'from-green-400 to-green-300' },
                    { label: 'Health', value: userState.healthFactor, unit: '', gradient: 'from-emerald-400 to-emerald-300' }
                  ].map((stat) => (
                    <div key={stat.label} className="border border-gray-800/50 rounded-xl p-4 bg-black/40">
                      <div className="text-[10px] font-mono text-gray-400 uppercase mb-1.5">
                        {stat.label}
                      </div>
                      <div className="flex items-baseline gap-1.5">
                        <div className={`text-xl font-bold bg-gradient-to-r ${stat.gradient} bg-clip-text text-transparent`}>
                          {stat.value}
                        </div>
                        {stat.unit && (
                          <div className="text-xs font-mono text-gray-400">
                            {stat.unit}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {hasStrategy ? (
                  <div className="border border-green-500/30 rounded-lg p-6 bg-gradient-to-br from-green-500/5 to-transparent">
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-3 h-3 bg-green-400 rounded-full animate-pulse"></div>
                      <div className="font-bold text-green-400 text-lg">Fully Automated</div>
                    </div>
                    <div className="text-sm text-gray-300 space-y-2">
                      <p>✅ Reactive Network is monitoring your position on-chain</p>
                      <p>✅ Loops execute automatically when conditions are met</p>
                      <p>✅ Stops automatically at target LTV or stop-loss</p>
                      <p className="text-xs text-gray-400 mt-3">No manual intervention needed - everything happens automatically via Reactive callbacks</p>
                    </div>
                  </div>
                ) : (
                  <div className="border border-yellow-500/30 rounded-lg p-4 bg-yellow-500/5">
                    <div className="text-yellow-400 font-bold mb-2">⚠️ No Active Strategy</div>
                    <div className="text-sm text-yellow-200/80">
                      Go to Strategy tab to configure parameters and opt in. Once opted in, looping happens completely automatically.
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-blue-500/20 rounded-xl p-4 bg-gradient-to-br from-blue-500/5 to-transparent backdrop-blur-sm">
                    <div className="flex items-start gap-3">
                      <div className="w-7 h-7 rounded-lg bg-blue-500/20 flex items-center justify-center text-blue-400 flex-shrink-0 text-sm">ℹ</div>
                      <div>
                        <div className="font-bold text-blue-400 mb-1 text-sm">Zero Manual Intervention</div>
                        <div className="text-xs text-gray-400 leading-relaxed">
                          After opting in, Reactive Network handles everything: reads state, computes optimal borrow amounts, checks slippage, and executes loops automatically.
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="border border-purple-500/20 rounded-xl p-4 bg-gradient-to-br from-purple-500/5 to-transparent backdrop-blur-sm">
                    <div className="flex items-start gap-3">
                      <div className="w-7 h-7 rounded-lg bg-purple-500/20 flex items-center justify-center text-purple-400 flex-shrink-0 text-sm">⚡</div>
                      <div>
                        <div className="font-bold text-purple-400 mb-1 text-sm">Gas-Efficient Computation</div>
                        <div className="text-xs text-gray-400 leading-relaxed">
                          All heavy computation (LTV calculations, slippage checks, liquidity validation) happens off-chain in ReactVM with zero gas cost.
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Strategy Tab */}
            {activeTab === 'strategy' && (
              <div className="space-y-6">
                <div className="border border-gray-800/50 rounded-xl p-6 bg-black/40">
                  {!hasStrategy && (
                    <div className="mb-6">
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-sm font-mono text-gray-300">Collateral (WETH)</label>
                        <div className="text-lg font-bold text-cyan-400">{collateralAmount.toFixed(2)}</div>
                      </div>
                      <input
                        type="range"
                        min="0.1"
                        max="10"
                        step="0.1"
                        value={collateralAmount}
                        onChange={(e) => setCollateralAmount(parseFloat(e.target.value))}
                        className="w-full"
                      />
                    </div>
                  )}

                  <div className="space-y-5">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-sm font-mono">Target LTV</label>
                        <div className="text-lg font-bold text-cyan-400">{targetLTV}%</div>
                      </div>
                      <input
                        type="range"
                        min={BOUNDARIES.targetLTV.min}
                        max={BOUNDARIES.targetLTV.max}
                        value={targetLTV}
                        onChange={(e) => setTargetLTV(parseInt(e.target.value))}
                        className="w-full"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-sm font-mono">Stop Loss</label>
                        <div className="text-lg font-bold text-red-400">{stopLoss}%</div>
                      </div>
                      <input
                        type="range"
                        min={BOUNDARIES.stopLoss.min}
                        max={BOUNDARIES.stopLoss.max}
                        value={stopLoss}
                        onChange={(e) => setStopLoss(parseInt(e.target.value))}
                        className="w-full"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-sm font-mono">Borrow Step (USDC)</label>
                        <div className="text-lg font-bold text-purple-400">{borrowStep}</div>
                      </div>
                      <input
                        type="range"
                        min={BOUNDARIES.borrowStep.min}
                        max={BOUNDARIES.borrowStep.max}
                        step="10"
                        value={borrowStep}
                        onChange={(e) => setBorrowStep(parseInt(e.target.value))}
                        className="w-full"
                      />
                    </div>

                    <button
                      onClick={handleOptIn}
                      disabled={!isConnected || hasStrategy || isLoading}
                      className="w-full py-4 rounded-lg font-bold bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 transition disabled:opacity-50"
                    >
                      {isLoading ? '⏳ Processing...' : hasStrategy ? '✅ Strategy Active' : '▶ Opt In & Start Auto-Loop'}
                    </button>
                    
                    {!hasStrategy && (
                      <div className="border border-cyan-500/20 rounded-lg p-4 bg-cyan-500/5 mt-3">
                        <div className="text-cyan-400 font-bold text-sm mb-2">How it works:</div>
                        <div className="text-xs text-gray-300 space-y-1">
                          <p>1. You opt in → Contract emits StateUpdated event</p>
                          <p>2. Reactive Network sees event → executes first loop</p>
                          <p>3. After each step → Origin emits new StateUpdated</p>
                          <p>4. Reactive checks conditions → continues or stops</p>
                          <p className="text-cyan-400/70 mt-2">✨ Fully automated - no manual triggers needed!</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Scenarios Tab */}
            {activeTab === 'scenarios' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-red-500/20 rounded-lg p-5 bg-red-500/5">
                  <div className="font-bold text-red-400 mb-4">Price Oracle</div>
                  <div className="space-y-3">
                    <button
                      onClick={handleCrashPrice}
                      disabled={isLoading}
                      className="w-full py-3 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 text-red-400 transition disabled:opacity-50"
                    >
                      💥 Crash to $1,400
                    </button>
                    <button
                      onClick={handleRestorePrice}
                      disabled={isLoading}
                      className="w-full py-3 rounded-lg bg-green-600/20 hover:bg-green-600/30 border border-green-500/30 text-green-400 transition disabled:opacity-50"
                    >
                      ✅ Restore to $2,000
                    </button>
                  </div>
                </div>

                <div className="border border-orange-500/20 rounded-lg p-5 bg-orange-500/5">
                  <div className="font-bold text-orange-400 mb-4">Liquidity Pool</div>
                  <div className="space-y-3">
                    <button
                      onClick={handleDrainLiquidity}
                      disabled={isLoading}
                      className="w-full py-3 rounded-lg bg-orange-600/20 hover:bg-orange-600/30 border border-orange-500/30 text-orange-400 transition disabled:opacity-50"
                    >
                      ⚠️ Drain to 100 USDC
                    </button>
                    <button
                      onClick={handleRestoreLiquidity}
                      disabled={isLoading}
                      className="w-full py-3 rounded-lg bg-green-600/20 hover:bg-green-600/30 border border-green-500/30 text-green-400 transition disabled:opacity-50"
                    >
                      ✅ Restore to 1M USDC
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Monitor Tab */}
            {activeTab === 'monitor' && (
              <div className="border border-gray-800/50 rounded-xl bg-black/40">
                <div className="border-b border-gray-800/50 p-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold">Event Stream</h2>
                    <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-green-500/10 border border-green-500/20">
                      <div className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse"></div>
                      <div className="text-xs font-mono text-green-400">Live</div>
                    </div>
                  </div>
                </div>

                <div className="p-4">
                  <div className="space-y-2 max-h-[600px] overflow-y-auto">
                    {events.length === 0 ? (
                      <div className="text-center py-16 text-gray-500">
                        <div className="text-4xl mb-4">◯</div>
                        <div className="text-sm font-mono">Awaiting events...</div>
                      </div>
                    ) : (
                      events.map((event, i) => (
                        <div 
                          key={i}
                          className="border border-gray-800/50 rounded-lg p-3 bg-gray-900/50"
                        >
                          <div className="font-mono text-sm text-gray-300">
                            {event}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}