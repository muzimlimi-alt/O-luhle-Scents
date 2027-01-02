// Phase 5 F5.1 — Chart.js is heavy (~63 KB gzip), renders ONE chart on
// Dashboard, and is only visible after scrolling past the KPI tiles.
// This wrapper loads react-chartjs-2 + chart.js lazily so the initial
// Dashboard payload doesn't include them.
//
// Usage from Dashboard.jsx:
//   <Suspense fallback={<div className="dash-chart" aria-busy="true" />}>
//     <LazyRevenueChart data={revenueChartData} options={...} />
//   </Suspense>
//
// The registration of Chart.js controllers is a module side-effect that
// must run exactly once, before the first <Line> renders. Doing it
// inside this file (instead of at app boot) keeps the registration on
// the lazy-chunk side of the split — nothing in the registration is
// needed until the chart is rendered.
import { useEffect, useState } from 'react';

let registered = false;
let LineComponent = null;

async function load() {
  // Load the two packages in parallel.
  const [{ Line }, chart] = await Promise.all([
    import('react-chartjs-2'),
    import('chart.js'),
  ]);

  if (!registered) {
    const { Chart: ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler } = chart;
    ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Legend, Filler);
    registered = true;
  }
  LineComponent = Line;
  return Line;
}

// Suspense-compatible: throws a promise the first time it's used, then
// returns the cached component on subsequent renders. Simpler to wire
// than React.lazy() because Line is a named export rather than a
// default export.
let loadPromise = null;
function useLineComponent() {
  if (LineComponent) return LineComponent;
  if (!loadPromise) loadPromise = load();
  throw loadPromise;
}

export function LazyRevenueChart(props) {
  const Line = useLineComponent();
  return <Line {...props} />;
}

// Lightweight fallback shown while the chunk is loading. Same height as
// the real chart so the layout doesn't shift when the chart arrives.
export function RevenueChartFallback() {
  const [showHint, setShowHint] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShowHint(true), 800);
    return () => clearTimeout(t);
  }, []);
  return (
    <div
      className="dash-chart"
      aria-busy="true"
      aria-label="Revenue chart loading"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-muted, #888)', fontSize: 14 }}
    >
      {showHint ? 'Loading chart…' : ''}
    </div>
  );
}
