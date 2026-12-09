/**
 * Shown at once when a route switch starts, so the new screen paints before
 * its data arrives. Layout stays in place; only the content area changes.
 */
export default function ShellLoading() {
  return (
    <section className="db-page-enter" aria-live="polite" aria-busy="true">
      <div className="mb-8 space-y-3">
        <div className="db-shimmer h-9 w-40 rounded-lg" aria-hidden />
        <div className="db-shimmer h-4 w-56 rounded" aria-hidden />
      </div>
      <div className="space-y-3">
        <div className="db-shimmer h-24 w-full rounded-xl" aria-hidden />
        <div className="db-shimmer h-24 w-full rounded-xl" aria-hidden />
        <div className="db-shimmer h-24 w-full rounded-xl" aria-hidden />
      </div>
      <p className="sr-only">Loading screen</p>
    </section>
  );
}
