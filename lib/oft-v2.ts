// LayerZero V2 OFT bridging for WBTC and WETH
// Uses LZ V2 endpoint: 0x1a44076050125825900e736c501f859c50fE728c
// OFT V2 functions: send(), quoteSend(), quoteOFT()

import { parseUnits, formatUnits, type Address, type Hex, encodeFunctionData, decodeFunctionResult } from 'viem'
import { estimateOftGasLimit } from './oft-gas.ts'

// LZ V2 Endpoint IDs — verified against LayerZero mainnet metadata
// https://metadata.layerzero-api.com/v1/metadata/deployments
export const LZ_V2_EIDS: Record<number, number> = {
  40: 30199,    // Telos
  1: 30101,     // Ethereum
  56: 30102,    // BSC
  43114: 30106, // Avalanche
  8453: 30184,  // Base
  10: 30111,    // OP Mainnet
  42161: 30110, // Arbitrum
  137: 30109,   // Polygon
  534352: 30214, // Scroll
  5000: 30181,  // Mantle
  59144: 30183, // Linea
  1329: 30280,  // Sei
  2222: 30177,  // Kava
  8217: 30150,  // Kaia
  1088: 30151,  // Metis
  1313161554: 30211, // Aurora
  100: 30145,   // Gnosis (was incorrectly 30284 / IOTA)
  1116: 30153,  // Core
  167000: 30290, // Taiko
  169: 30340,   // Manta Pacific
  30: 30333,    // Rootstock
  8822: 30284,  // IOTA EVM
  14: 30295,    // Flare
  80084: 30362, // Berachain (app chain id; LZ lists mainnet as 80094)
  666666666: 30267, // Degen Chain
  1514: 30364, // Story Protocol
  1890: 30309, // Lightlink
  33139: 30312, // ApeChain
  146: 30332,   // Sonic (was incorrectly 30145 / Gnosis)
  1625: 30294,  // Gravity (was incorrectly 30361)
  747: 30336,   // Flow EVM (was incorrectly 30329)
  50: 30365,    // XDC Network (was incorrectly 30327)
  1480: 30370,  // Vana
}

/** Convert UI slippage percent (e.g. 0.5 => 0.5%) into a minimum amount. */
export function applySlippageMin(amount: bigint, slippagePercent: number): bigint {
  if (!Number.isFinite(slippagePercent) || slippagePercent < 0) {
    throw new Error('Invalid slippage')
  }
  // Cap at 50% to avoid accidental zero/negative mins from bad UI state.
  const capped = Math.min(slippagePercent, 50)
  const bps = BigInt(Math.round(capped * 100)) // 0.5% -> 50 bps
  if (bps >= 10000n) return 0n
  return amount * (10000n - bps) / 10000n
}

// OFT V2 token configs on Telos
export interface OftV2Token {
  symbol: string
  name: string
  address: Address          // OFT contract on Telos
  underlyingAddress?: Address // underlying token if adapter pattern
  decimals: number
  sharedDecimals: number
  isStargate?: boolean            // Stargate Hydra OFT (uses same send() interface)
  peers: Record<number, Address>  // chainId → OFT/Pool address on that chain
}

export const OFT_V2_TOKENS: Record<string, OftV2Token> = {
  USDC: {
    symbol: 'USDC',
    name: 'USD Coin',
    address: '0x2086f755A6d9254045C257ea3d382ef854849B0f',  // Stargate Hydra OFT on Telos
    underlyingAddress: '0xF1815bd50389c46847f0Bda824eC8da914045D14', // Bridged USDC (Stargate)
    decimals: 6,
    sharedDecimals: 6,
    isStargate: true,
    peers: {
      1: '0xc026395860Db2d07ee33e05fE50ed7bD583189C7',     // ETH StargatePoolUSDC
      56: '0x962Bd449E630b0d928f308Ce63f1A21F02576057',    // BSC StargatePoolUSDC
      43114: '0x5634c4a5FEd09819E3c46D86A965Dd9447d86e47', // AVAX StargatePoolUSDC
      137: '0x9Aa02D4Fae7F58b8E8f34c66E756cC734DAc7fe4',   // Polygon StargatePoolUSDC
      42161: '0xe8CDF27AcD73a434D661C84887215F7598e7d0d3', // Arb StargatePoolUSDC
      10: '0xcE8CcA271Ebc0533920C83d39F417ED6A0abB7D0',    // OP StargatePoolUSDC
      8453: '0x27a16dc786820B16E5c9028b75B99F6f604b5d26',  // Base StargatePoolUSDC
      534352: '0x3Fc69CC4A842838bCDC9499178740226062b14E4', // Scroll
      5000: '0xAc290Ad4e0c891FDc295ca4F0a6214cf6dC6acDC',   // Mantle
      1313161554: '0x81F6138153d473E8c5EcebD3DC8Cd4903506B075', // Aurora
      1329: '0x45d417612e177672958dC0537C45a8f8d754Ac2E',   // Sei
      1116: '0x2F6F07CDcf3588944Bf4C42aC74ff24bF56e7590',   // Core StargatePoolUSDC
      167000: '0x77C71633C34C3784ede189d74223122422492a0f', // Taiko StargateOFTUSDC
      30: '0xAF54BE5B6eEc24d6BFACf1cce4eaF680A8239398',     // Rootstock StargateOFTUSDC
      8822: '0x8e8539e4CcD69123c623a106773F2b0cbbc58746',    // IOTA StargateOFTUSDC
      14: '0x77C71633C34C3784ede189d74223122422492a0f',      // Flare StargateOFTUSDC
      666666666: '0xAF54BE5B6eEc24d6BFACf1cce4eaF680A8239398', // Degen StargateOFTUSDC
      1890: '0x8EE21165Ecb7562BA716c9549C1dE751282b9B33',      // Lightlink StargateOFTUSDC
      33139: '0x2086f755A6d9254045C257ea3d382ef854849B0f',     // ApeChain StargateOFTUSDC
      // Sonic USDC pool from stargate-v2 sonic-mainnet deployment (not Gnosis)
      146: '0xA272fFe20cFfe769CdFc4b63088DCD2C82a2D8F9',       // Sonic StargatePoolUSDC
      // Flow OFT addresses from stargate-v2 flow-mainnet deployment
      747: '0xAF54BE5B6eEc24d6BFACf1cce4eaF680A8239398',       // Flow StargateOFTUSDC
    },
  },
  USDT: {
    symbol: 'USDT',
    name: 'Tether USD',
    address: '0x3a1293Bdb83bBbDd5Ebf4fAc96605aD2021BbC0f',  // Stargate Hydra OFT on Telos
    underlyingAddress: '0x674843C06FF83502ddb4D37c2E09C01cdA38cbc8', // USDT on Telos
    decimals: 6,
    sharedDecimals: 6,
    isStargate: true,
    peers: {
      1: '0x933597a323Eb81cAe705C5bC29985172fd5A3973',     // ETH StargatePoolUSDT
      56: '0x138EB30f73BC423c6455C53df6D89CB01d9eBc63',    // BSC StargatePoolUSDT
      43114: '0x12dC9256Acc9895B076f6638D628382881e62CeE', // AVAX StargatePoolUSDT
      137: '0xd47b03ee6d86Cf251ee7860FB2ACf9f91B9fD4d7',   // Polygon StargatePoolUSDT
      42161: '0xcE8CcA271Ebc0533920C83d39F417ED6A0abB7D0', // Arb StargatePoolUSDT
      10: '0x19cFCE47eD54a88614648DC3f19A5980097007dD',    // OP StargatePoolUSDT
      5000: '0xB715B85682B731dB9D5063187C450095c91C57FC',   // Mantle
      2222: '0x41A5b0470D96656Fb3e8f68A218b39AdBca3420b',   // Kava
      1088: '0x4dCBFC0249e8d5032F89D6461218a9D2eFff5125',   // Metis
      1329: '0x0dB9afb4C33be43a0a0e396Fd1383B4ea97aB10a',   // Sei
      1116: '0x45f1A95A4D3f3836523F5c83673c797f4d4d263B',   // Core StargatePoolUSDT
      167000: '0x1C10CC06DC6D35970d1D53B2A23c76ef370d4135', // Taiko StargateOFTUSDT
      30: '0xAf5191B0De278C7286d6C7CC6ab6BB8A73bA2Cd6',     // Rootstock StargateOFTUSDT
      8822: '0x77C71633C34C3784ede189d74223122422492a0f',    // IOTA StargateOFTUSDT
      14: '0x1C10CC06DC6D35970d1D53B2A23c76ef370d4135',      // Flare StargateOFTUSDT
      666666666: '0xAf5191B0De278C7286d6C7CC6ab6BB8A73bA2Cd6', // Degen StargateOFTUSDT
      1890: '0x06D538690AF257Da524f25D0CD52fD85b1c2173E',      // Lightlink StargateOFTUSDT
      33139: '0xEb8d955d8Ae221E5b502851ddd78E6C4498dB4f6',     // ApeChain StargateOFTUSDT
      // Sonic has no Stargate USDT deployment in stargate-v2 — do not advertise
      747: '0xAf5191B0De278C7286d6C7CC6ab6BB8A73bA2Cd6',       // Flow StargateOFTUSDT
    },
  },
  WBTC: {
    symbol: 'WBTC',
    name: 'Wrapped BTC',
    address: '0x0555E30da8f98308EdB960aa94C0Db47230d2B9c',
    decimals: 8,
    sharedDecimals: 8,
    peers: {
      1: '0x0555E30da8f98308EdB960aa94C0Db47230d2B9c',     // ETH
      56: '0x0555E30da8f98308EdB960aa94C0Db47230d2B9c',    // BSC
      43114: '0x0555E30da8f98308EdB960aa94C0Db47230d2B9c', // AVAX
      8453: '0x0555E30da8f98308EdB960aa94C0Db47230d2B9c',  // Base
      10: '0xc3f854b2970f8727d28527ece33176fac67fef48',     // OP Mainnet
    },
  },
  ETH: {
    symbol: 'ETH',
    name: 'Ether',
    address: '0xA272fFe20cFfe769CdFc4b63088DCD2C82a2D8F9',  // StargateOFTETH on Telos
    underlyingAddress: '0xBAb93B7ad7fE8692A878B95a8e689423437cc500',
    decimals: 18,
    sharedDecimals: 6,
    isStargate: true,
    peers: {
      1: '0x77b2043768d28E9C9aB44E1aBfC95944bcE57931',     // ETH StargatePoolNative
      8453: '0xdc181Bd607330aeeBEF6ea62e03e5e1Fb4B6F7C7',  // Base StargatePoolNative
      42161: '0xA45B5130f36CDcA45667738e2a258AB09f4A5f7F', // Arb StargatePoolNative
      10: '0xe8CDF27AcD73a434D661C84887215F7598e7d0d3',    // OP StargatePoolNative
      59144: '0x81F6138153d473E8c5EcebD3DC8Cd4903506B075', // Linea StargatePoolNative
      5000: '0x4c1d3Fc3fC3c177c3b633427c2F769276c547463',   // Mantle StargatePoolETH
      534352: '0xC2b638Cb5042c1B3c5d5C969361fB50569840583', // Scroll StargatePoolNative
      30: '0x45f1A95A4D3f3836523F5c83673c797f4d4d263B',     // Rootstock StargateOFTETH
      14: '0x8e8539e4CcD69123c623a106773F2b0cbbc58746',      // Flare StargateOFTETH
      80084: '0xA272fFe20cFfe769CdFc4b63088DCD2C82a2D8F9',    // Berachain StargateOFTETH
      666666666: '0x45f1A95A4D3f3836523F5c83673c797f4d4d263B', // Degen StargateOFTETH
      1890: '0x8731d54E9D02c286767d56ac03e8037C07e01e98',      // Lightlink StargatePoolNative
      33139: '0x28E0f0eed8d6A6a96033feEe8b2D7F32EB5CCc48',     // ApeChain StargateOFTETH
      // Sonic has USDC only in stargate-v2 — do not advertise ETH (was Gnosis pool)
      747: '0x45f1A95A4D3f3836523F5c83673c797f4d4d263B',       // Flow StargateOFTETH
    },
  },
}

// Stargate quoteOFT ABI
const STARGATE_QUOTE_OFT_ABI = [
  {
    name: 'quoteOFT',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        name: '_sendParam', type: 'tuple',
        components: [
          { name: 'dstEid', type: 'uint32' },
          { name: 'to', type: 'bytes32' },
          { name: 'amountLD', type: 'uint256' },
          { name: 'minAmountLD', type: 'uint256' },
          { name: 'extraOptions', type: 'bytes' },
          { name: 'composeMsg', type: 'bytes' },
          { name: 'oftCmd', type: 'bytes' },
        ],
      },
    ],
    outputs: [
      { name: 'oftLimit', type: 'tuple', components: [
        { name: 'minAmountLD', type: 'uint256' },
        { name: 'maxAmountLD', type: 'uint256' },
      ]},
      { name: 'oftFeeDetails', type: 'tuple[]', components: [
        { name: 'feeAmountLD', type: 'int256' },
        { name: 'description', type: 'string' },
      ]},
      { name: 'oftReceipt', type: 'tuple', components: [
        { name: 'amountSentLD', type: 'uint256' },
        { name: 'amountReceivedLD', type: 'uint256' },
      ]},
    ],
  },
] as const

// LZ V2 OFT ABI
const OFT_V2_ABI = [
  {
    name: 'quoteSend',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      {
        name: '_sendParam', type: 'tuple',
        components: [
          { name: 'dstEid', type: 'uint32' },
          { name: 'to', type: 'bytes32' },
          { name: 'amountLD', type: 'uint256' },
          { name: 'minAmountLD', type: 'uint256' },
          { name: 'extraOptions', type: 'bytes' },
          { name: 'composeMsg', type: 'bytes' },
          { name: 'oftCmd', type: 'bytes' },
        ],
      },
      { name: '_payInLzToken', type: 'bool' },
    ],
    outputs: [
      {
        name: 'msgFee', type: 'tuple',
        components: [
          { name: 'nativeFee', type: 'uint256' },
          { name: 'lzTokenFee', type: 'uint256' },
        ],
      },
      {
        name: 'oftReceipt', type: 'tuple',
        components: [
          { name: 'amountSentLD', type: 'uint256' },
          { name: 'amountReceivedLD', type: 'uint256' },
        ],
      },
    ],
  },
  {
    name: 'send',
    type: 'function',
    stateMutability: 'payable',
    inputs: [
      {
        name: '_sendParam', type: 'tuple',
        components: [
          { name: 'dstEid', type: 'uint32' },
          { name: 'to', type: 'bytes32' },
          { name: 'amountLD', type: 'uint256' },
          { name: 'minAmountLD', type: 'uint256' },
          { name: 'extraOptions', type: 'bytes' },
          { name: 'composeMsg', type: 'bytes' },
          { name: 'oftCmd', type: 'bytes' },
        ],
      },
      {
        name: '_fee', type: 'tuple',
        components: [
          { name: 'nativeFee', type: 'uint256' },
          { name: 'lzTokenFee', type: 'uint256' },
        ],
      },
      { name: '_refundAddress', type: 'address' },
    ],
    outputs: [
      {
        name: 'msgReceipt', type: 'tuple',
        components: [
          { name: 'guid', type: 'bytes32' },
          { name: 'nonce', type: 'uint64' },
          { name: 'fee', type: 'tuple', components: [
            { name: 'nativeFee', type: 'uint256' },
            { name: 'lzTokenFee', type: 'uint256' },
          ]},
        ],
      },
      {
        name: 'oftReceipt', type: 'tuple',
        components: [
          { name: 'amountSentLD', type: 'uint256' },
          { name: 'amountReceivedLD', type: 'uint256' },
        ],
      },
    ],
  },
] as const

const ERC20_ABI = [
  { name: 'approve', type: 'function', stateMutability: 'nonpayable',
    inputs: [{ name: 'spender', type: 'address' }, { name: 'amount', type: 'uint256' }],
    outputs: [{ name: '', type: 'bool' }] },
  { name: 'allowance', type: 'function', stateMutability: 'view',
    inputs: [{ name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }] },
] as const

function addressToBytes32(addr: Address): Hex {
  return ('0x' + addr.slice(2).toLowerCase().padStart(64, '0')) as Hex
}

export function isOftV2Route(token: string, fromChain: number, toChain: number): boolean {
  const config = OFT_V2_TOKENS[token]
  if (!config) return false
  // Stargate tokens: any chain with a pool can send to any other chain with a pool
  if (config.isStargate) {
    const fromHasPool = fromChain === 40 || !!config.peers[fromChain]
    const toHasPool = toChain === 40 || !!config.peers[toChain]
    return fromHasPool && toHasPool && !!LZ_V2_EIDS[fromChain] && !!LZ_V2_EIDS[toChain]
  }
  // Non-Stargate OFTs (WBTC): still require Telos on one side
  if (fromChain === 40) return !!config.peers[toChain] && !!LZ_V2_EIDS[toChain]
  if (toChain === 40) return !!config.peers[fromChain] && !!LZ_V2_EIDS[fromChain]
  return false
}

export function getOftV2Chains(token: string): number[] {
  const config = OFT_V2_TOKENS[token]
  if (!config) return []
  return Object.keys(config.peers).map(Number)
}

// Get the contract address to call on a given source chain
export function getOftV2SourceAddress(token: string, fromChain: number): Address {
  const config = OFT_V2_TOKENS[token]
  if (!config) throw new Error(`Unknown OFT V2 token: ${token}`)
  if (fromChain === 40) return config.address  // Telos contract
  return config.peers[fromChain]               // Remote chain contract (Stargate pool or OFT)
}

export function getAvailableOftV2Tokens(fromChain: number, toChain: number): string[] {
  return Object.keys(OFT_V2_TOKENS).filter(sym => isOftV2Route(sym, fromChain, toChain))
}

export interface OftV2QuoteResult {
  nativeFee: bigint
  nativeFeeFormatted: string
  amountReceived: bigint
  amountReceivedFormatted: string
  feeEstimated: boolean
}

export async function quoteOftV2Send(
  publicClient: any,
  token: string,
  fromChain: number,
  toChain: number,
  amount: string,
  toAddress: Address,
  slippagePercent: number = 0.5,
): Promise<OftV2QuoteResult> {
  const config = OFT_V2_TOKENS[token]
  if (!config) throw new Error(`Unknown OFT V2 token: ${token}`)
  const dstEid = LZ_V2_EIDS[toChain]
  if (!dstEid) throw new Error('Unsupported destination chain')

  const sourceAddress = getOftV2SourceAddress(token, fromChain)
  const amountLD = parseUnits(amount, config.decimals)
  const toBytes32 = addressToBytes32(toAddress)

  const sendParam = {
    dstEid,
    to: toBytes32,
    amountLD,
    // Quote path may use a loose floor; execution enforces the user-selected min.
    minAmountLD: applySlippageMin(amountLD, Math.max(slippagePercent, 1)),
    extraOptions: '0x' as Hex,
    composeMsg: '0x' as Hex,
    oftCmd: '0x' as Hex, // taxi mode (empty = taxi)
  }

  try {
    // For Stargate tokens, use quoteOFT first to get accurate received amount
    let amountReceived = amountLD
    if (config.isStargate) {
      try {
        const oftQuote = await publicClient.readContract({
          address: sourceAddress,
          abi: STARGATE_QUOTE_OFT_ABI,
          functionName: 'quoteOFT',
          args: [sendParam],
        }) as any
        amountReceived = oftQuote[2]?.amountReceivedLD || oftQuote.oftReceipt?.amountReceivedLD || amountLD
        // Keep quote min aligned to user slippage against the quoted receive amount
        sendParam.minAmountLD = applySlippageMin(amountReceived, slippagePercent)
      } catch { /* fall through to quoteSend */ }
    }

    // Use raw eth_call because some OFT contracts return only MessagingFee (2 words)
    // while others return MessagingFee + OFTReceipt (4 words)
    const calldata = encodeFunctionData({
      abi: OFT_V2_ABI,
      functionName: 'quoteSend',
      args: [sendParam, false],
    })

    const rawResult = await publicClient.call({
      to: sourceAddress,
      data: calldata,
    })

    if (!rawResult.data || rawResult.data.length < 130) {
      throw new Error('Invalid quoteSend response')
    }

    // Parse raw response — first 2 words are always nativeFee and lzTokenFee
    const data = rawResult.data.slice(2) // remove 0x
    const nativeFee = BigInt('0x' + data.slice(0, 64))

    // If response has 4+ words, words 3-4 are amountSentLD and amountReceivedLD
    if (!config.isStargate && data.length >= 256) {
      const receivedLD = BigInt('0x' + data.slice(192, 256))
      if (receivedLD > 0n) amountReceived = receivedLD
    }

    return {
      nativeFee,
      nativeFeeFormatted: formatUnits(nativeFee, 18),
      amountReceived,
      amountReceivedFormatted: formatUnits(amountReceived, config.decimals),
      feeEstimated: false,
    }
  } catch (e) {
    // Direction-aware fallback fees in source chain native currency
    const FALLBACK_FEES: Record<number, bigint> = {
      40: parseUnits('20', 18),       // from Telos (TLOS)
      1: parseUnits('0.005', 18),     // from Ethereum (ETH)
      8453: parseUnits('0.001', 18),  // from Base (ETH)
      42161: parseUnits('0.001', 18), // from Arbitrum (ETH)
      10: parseUnits('0.001', 18),    // from Optimism (ETH)
      56: parseUnits('0.01', 18),     // from BSC (BNB)
      137: parseUnits('0.5', 18),     // from Polygon (MATIC)
      43114: parseUnits('0.1', 18),   // from Avalanche (AVAX)
    }
    const nativeFee = FALLBACK_FEES[fromChain] || parseUnits('0.01', 18)
    return {
      nativeFee,
      nativeFeeFormatted: formatUnits(nativeFee, 18),
      amountReceived: amountLD,
      amountReceivedFormatted: amount,
      feeEstimated: true,
    }
  }
}

export async function executeOftV2Send(
  walletClient: any,
  publicClient: any,
  token: string,
  fromChain: number,
  toChain: number,
  amount: string,
  fromAddress: Address,
  toAddress: Address,
  onStatus: (msg: string) => void,
  slippagePercent: number = 0.5,
  /**
   * Amount the user reviewed in the quote UI (`quote.amountReceived`).
   * Execution never signs a weaker minimum than this floor after slippage.
   */
  reviewedAmountReceived?: bigint,
): Promise<{ txHash: Hex }> {
  const config = OFT_V2_TOKENS[token]
  if (!config) throw new Error(`Unknown OFT V2 token: ${token}`)
  const dstEid = LZ_V2_EIDS[toChain]
  if (!dstEid) throw new Error('Unsupported destination chain')

  const sourceAddress = getOftV2SourceAddress(token, fromChain)
  const amountLD = parseUnits(amount, config.decimals)
  const toBytes32 = addressToBytes32(toAddress)

  // User-reviewed floor: never lower minAmountLD below this after a re-quote.
  const reviewedFloor = reviewedAmountReceived && reviewedAmountReceived > 0n
    ? reviewedAmountReceived
    : amountLD
  const minAmountLD = applySlippageMin(reviewedFloor, slippagePercent)

  // Refresh fee quote only. Do not let a worse market quote weaken the signed min.
  onStatus('Getting fee quote...')
  const quote = await quoteOftV2Send(
    publicClient, token, fromChain, toChain, amount, toAddress, slippagePercent,
  )
  if (quote.amountReceived < minAmountLD) {
    throw new Error(
      'Quoted receive amount fell below your reviewed minimum. Please requote and try again.',
    )
  }
  const feeWithBuffer = quote.nativeFee + quote.nativeFee / 10n

  // Check and set ERC20 approval — approve the source contract to spend tokens
  // For Stargate pools on remote chains, the pool contract IS the token (or needs approval on underlying)
  const tokenToApprove = fromChain === 40
    ? (config.underlyingAddress || config.address)  // On Telos, approve underlying token
    : sourceAddress  // On remote chains, the Stargate pool handles its own token

  // StargatePoolNative.token() is address(0). send() takes the bridged ETH in msg.value
  // together with the LZ fee. Sending fee-only reverts Stargate_InvalidAmount().
  const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'
  let nativePool = false

  if (fromChain !== 40 && config.isStargate) {
    try {
      const underlyingToken = await publicClient.readContract({
        address: sourceAddress,
        abi: [{ name: 'token', type: 'function', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] }],
        functionName: 'token',
      }) as Address
      nativePool = !underlyingToken || underlyingToken.toLowerCase() === ZERO_ADDRESS
      if (!nativePool) {
        onStatus('Checking token approval...')
        const allowance = await publicClient.readContract({
          address: underlyingToken,
          abi: ERC20_ABI,
          functionName: 'allowance',
          args: [fromAddress, sourceAddress],
        }) as bigint
        if (allowance < amountLD) {
          onStatus(`Approve ${config.symbol} spend...`)
          const approveTx = await walletClient.writeContract({
            address: underlyingToken,
            abi: ERC20_ABI,
            functionName: 'approve',
            args: [sourceAddress, amountLD],
            chain: undefined,
            account: fromAddress,
          })
          await publicClient.waitForTransactionReceipt({ hash: approveTx })
          onStatus('Approved! Sending bridge...')
        }
      }
    } catch {
      // token() missing: native ETH pool, or OFT that does not need approval
      nativePool = config.symbol === 'ETH'
    }
  } else {
    onStatus('Checking token approval...')
    const allowance = await publicClient.readContract({
      address: tokenToApprove,
      abi: ERC20_ABI,
      functionName: 'allowance',
      args: [fromAddress, sourceAddress],
    }) as bigint
    if (allowance < amountLD) {
      onStatus(`Approve ${config.symbol} spend...`)
      const approveTx = await walletClient.writeContract({
        address: tokenToApprove,
        abi: ERC20_ABI,
        functionName: 'approve',
        args: [sourceAddress, amountLD],
        chain: undefined,
        account: fromAddress,
      })
      await publicClient.waitForTransactionReceipt({ hash: approveTx })
      onStatus('Approved! Sending bridge...')
    }
  }

  const value = nativePool ? amountLD + feeWithBuffer : feeWithBuffer

  // Execute send
  const sendRequest = {
    address: sourceAddress,
    abi: OFT_V2_ABI,
    functionName: 'send',
    args: [
      {
        dstEid,
        to: toBytes32,
        amountLD,
        minAmountLD,
        extraOptions: '0x' as Hex,
        composeMsg: '0x' as Hex,
        oftCmd: '0x' as Hex, // empty = taxi mode (immediate for Stargate)
      },
      { nativeFee: feeWithBuffer, lzTokenFee: 0n },
      fromAddress,
    ],
    value,
    account: fromAddress,
  }

  onStatus('Estimating source transaction gas...')
  const gas = await estimateOftGasLimit(
    () => publicClient.estimateContractGas(sendRequest), fromChain,
  )
  onStatus('Confirm bridge in wallet...')
  const txHash = await walletClient.writeContract({ ...sendRequest, gas, chain: undefined })

  onStatus('Transaction submitted, waiting for confirmation...')
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash })
  if (receipt.status !== 'success') {
    throw new Error(`Source transaction reverted on-chain: ${txHash}`)
  }
  onStatus(`Source transaction confirmed. Waiting for LayerZero delivery... Track at layerzeroscan.com/tx/${txHash}`)

  return { txHash }
}
