export default function Home() {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12">
      <div className="bg-orb bg-orb-1" aria-hidden="true" />
      <div className="bg-orb bg-orb-2" aria-hidden="true" />

      <div className="relative z-10 w-full max-w-lg rounded-3xl border border-white/10 bg-[#101019]/90 p-8 text-center shadow-2xl sm:p-12">
        <img src="/telos-logo.svg" alt="Telos" className="mx-auto mb-8 h-14 w-14" />
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-telos-cyan">
          Telos Bridge
        </p>
        <h1 className="mb-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
          Maintenance in progress
        </h1>
        <p className="text-base leading-relaxed text-gray-300">
          The bridge is temporarily unavailable while we perform maintenance.
          Please check back later.
        </p>
      </div>
    </main>
  )
}
