// Estimate the exact source transaction after quoting fees and confirming approvals.
// Telos OFT rate-limit counter writes can require more than the old 500k gas cap,
// particularly when the counter is initialized or rolled over.
export async function estimateOftGasLimit(
  estimate: () => Promise<bigint>,
  fromChain: number,
): Promise<bigint> {
  // Do not hide estimation reverts (e.g. an actual rate-limit or balance failure).
  const estimatedGas = await estimate()
  if (estimatedGas <= 0n) throw new Error('Invalid source transaction gas estimate')

  // 30% headroom, rounded up; retain a floor for state changes before inclusion.
  const bufferedGas = (estimatedGas * 130n + 99n) / 100n
  const minimumGas = fromChain === 40 ? 750_000n : 500_000n
  return bufferedGas > minimumGas ? bufferedGas : minimumGas
}
