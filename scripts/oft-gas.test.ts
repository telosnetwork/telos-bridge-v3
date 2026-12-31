import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseEther } from 'viem'
import { estimateOftGasLimit } from '../lib/oft-gas.ts'
import { executeMstSend, executeOftSend, MST_OFT_ADDRESSES, TLOS_OFT_ADDRESSES } from '../lib/oft.ts'
import { executeOftV2Send, OFT_V2_TOKENS } from '../lib/oft-v2.ts'

const sender = '0x0000000000000000000000000000000000000001'
const recipient = '0x0000000000000000000000000000000000000002'
const nativeFee = parseEther('1')
const feeWithBuffer = nativeFee + nativeFee / 10n
const amount = '10'
const txHash = '0x1234'
const status = () => {}

function mockClients(estimate: bigint | Error, allowance = parseEther('100')) {
  const estimates: Record<string, unknown>[] = []
  const writes: Record<string, unknown>[] = []
  const events: string[] = []
  const publicClient = {
    async readContract(request: { functionName: string }) {
      if (request.functionName === 'allowance') return allowance
      if (request.functionName === 'estimateSendFee') return [nativeFee, 0n]
      throw new Error('Unexpected read: ' + request.functionName)
    },
    async call() {
      return { data: '0x' + nativeFee.toString(16).padStart(64, '0') + '0'.repeat(64) }
    },
    async estimateContractGas(request: Record<string, unknown>) {
      estimates.push(request)
      events.push('estimate')
      if (estimate instanceof Error) throw estimate
      return estimate
    },
    async waitForTransactionReceipt() {
      events.push('receipt')
      return { status: 'success' }
    },
  }
  const walletClient = {
    async writeContract(request: Record<string, unknown>) {
      writes.push(request)
      events.push(String(request.functionName))
      return txHash
    },
  }
  return { publicClient, walletClient, estimates, writes, events }
}

function assertExactEstimate(
  clients: ReturnType<typeof mockClients>,
  gas: bigint,
  value: bigint,
  address: string,
  functionName: string,
) {
  assert.equal(clients.estimates.length, 1)
  const send = clients.writes.at(-1)!
  assert.equal(send.address, address)
  assert.equal(send.functionName, functionName)
  assert.equal(send.account, sender)
  assert.equal(send.value, value)
  assert.deepEqual(send, { ...clients.estimates[0], gas, chain: undefined })
}

test('Telos gas floor exceeds the post-upgrade 519k estimate', async () => {
  assert.equal(await estimateOftGasLimit(async () => 519_000n, 40), 750_000n)
  assert.equal(await estimateOftGasLimit(async () => 800_001n, 40), 1_040_002n)
  assert.equal(await estimateOftGasLimit(async () => 300_000n, 1), 500_000n)
  await assert.rejects(estimateOftGasLimit(async () => 0n, 40), /Invalid/)
})

test('native TLOS sends estimate amount plus buffered LayerZero fee', async () => {
  const clients = mockClients(519_000n)
  const result = await executeOftSend(clients.walletClient, clients.publicClient, 40, 1, amount, sender, recipient, 0.5, status)
  assert.equal(result.txHash, txHash)
  assertExactEstimate(clients, 750_000n, parseEther(amount) + feeWithBuffer, TLOS_OFT_ADDRESSES[40], 'sendFrom')
  assert.equal(clients.writes.length, 1)
})

test('remote ERC20 TLOS sends estimate after approval and attach fee only', async () => {
  const clients = mockClients(600_000n, 0n)
  await executeOftSend(clients.walletClient, clients.publicClient, 1, 40, amount, sender, recipient, 0.5, status)
  assertExactEstimate(clients, 780_000n, feeWithBuffer, TLOS_OFT_ADDRESSES[1], 'sendFrom')
  assert.deepEqual(clients.events, ['approve', 'receipt', 'estimate', 'sendFrom', 'receipt'])
})

test('MST V1 estimates the exact ERC20 send request', async () => {
  const clients = mockClients(519_000n)
  await executeMstSend(clients.walletClient, clients.publicClient, 40, 1, amount, sender, recipient, status)
  assertExactEstimate(clients, 750_000n, feeWithBuffer, MST_OFT_ADDRESSES[40], 'sendFrom')
})

test('OFT V2 estimates the exact send request with the reviewed minimum', async () => {
  const clients = mockClients(900_000n)
  await executeOftV2Send(clients.walletClient, clients.publicClient, 'USDC', 40, 1, amount, sender, recipient, status)
  assertExactEstimate(clients, 1_170_000n, feeWithBuffer, OFT_V2_TOKENS.USDC.address, 'send')
  const args = clients.estimates[0].args as [{ amountLD: bigint; minAmountLD: bigint }]
  assert.equal(args[0].amountLD, 10_000_000n)
  assert.equal(args[0].minAmountLD, 9_950_000n)
})

test('actual rate-limit reverts during estimation prevent a wallet send', async () => {
  const error = new Error('Daily limit exceeded')
  const clients = mockClients(error)
  await assert.rejects(executeOftSend(clients.walletClient, clients.publicClient, 40, 1, amount, sender, recipient, 0.5, status), error)
  assert.equal(clients.writes.length, 0)
})
