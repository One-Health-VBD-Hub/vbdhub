'use client';

import { useEffect, useRef, useState } from 'react';
import type { Data, Layout, PlotMouseEvent } from 'plotly.js';

export default function Plot({
  data,
  layout,
  onClick
}: {
  data: Data[];
  layout: Partial<Layout>;
  onClick: (event: PlotMouseEvent) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const parent = container.current;
    if (!parent) return;

    // Give each render its own node so a pending Plotly render can finish safely.
    const chart = document.createElement('div');
    parent.append(chart);
    let cancelled = false;
    let purge: (() => void) | undefined;

    import('plotly.js-cartesian-dist-min')
      .then(async (plotly) => {
        if (cancelled) return;
        purge = () => plotly.purge(chart);
        const plot = await plotly.newPlot(chart, data, layout, {
          responsive: true,
          displayModeBar: false
        });
        if (cancelled) purge();
        else {
          plot.on('plotly_click', onClick);
          setFailed(false);
        }
      })
      .catch(() => {
        purge?.();
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      purge?.();
      chart.remove();
    };
  }, [data, layout, onClick]);

  return (
    <>
      <div
        ref={container}
        aria-hidden='true'
        className='min-w-0 overflow-hidden'
        style={{ minHeight: layout.height }}
      />
      {failed && (
        <p role='status' className='text-sm'>
          The chart could not load. Use the filters and dataset table below.
        </p>
      )}
    </>
  );
}
