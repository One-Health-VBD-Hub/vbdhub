'use client';

import { useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  Column,
  ComboBox,
  Grid,
  InlineLoading,
  PaginationNav,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tile
} from '@carbon/react';
import { ArrowRight } from '@carbon/icons-react';
import type { Data, Layout } from 'plotly.js';
import clsx from 'clsx';
import { suggestTaxa } from '@/lib/gbif/taxonomy';
import { useDebounce } from '@/lib/hooks/useDebounce';
import { searchCatalogue } from '@/lib/searchCatalogue';
import type { SearchSourceDb } from '@/types/search';
import { categories, featuredSpecies, sources } from './catalogue';
import Plot from './Plot';
import styles from './explorer.module.scss';

const CoverageMap = dynamic(() => import('@/components/maps/MapLibreMap'), {
  ssr: false,
  loading: () => <InlineLoading className='mt-4' description='Loading map' />
});

type Category = keyof typeof categories;
const categoryKeys = Object.keys(categories) as Category[];
const sourceKeys = Object.keys(sources) as SearchSourceDb[];
const pageSize = 10;
const staleTime = 15 * 60 * 1000;
const heatmapColors = ['#f4f4f4', '#d9fbfb', '#9ef0f0', '#3ddbd9'];
const chartLayout = {
  paper_bgcolor: 'transparent',
  plot_bgcolor: 'transparent',
  font: { family: 'IBM Plex Sans, sans-serif', color: '#393939', size: 12 },
  dragmode: false,
  showlegend: false
} satisfies Partial<Layout>;

export default function EvidenceExplorer() {
  const [taxon, setTaxon] = useState<(typeof featuredSpecies)[number] | null>(
    featuredSpecies[0] ?? null
  );
  const [input, setInput] = useState('');
  const [category, setCategory] = useState<Category | ''>('');
  const [source, setSource] = useState<SearchSourceDb | ''>('');
  const [page, setPage] = useState(1);

  const searchTerm = input.trim() === taxon?.name ? '' : input.trim();
  const debouncedTerm = useDebounce(searchTerm, 150);
  const suggestions = useQuery({
    queryKey: ['evidence-species-suggestions', debouncedTerm],
    queryFn: ({ signal }) => suggestTaxa(debouncedTerm, signal, 'SPECIES'),
    enabled: debouncedTerm.length >= 2 && debouncedTerm === searchTerm,
    staleTime
  });
  const species =
    taxon && !featuredSpecies.some(({ id }) => id === taxon.id)
      ? [...featuredSpecies, taxon]
      : featuredSpecies;
  const speciesItems =
    searchTerm.length >= 2
      ? (debouncedTerm === searchTerm ? (suggestions.data ?? []) : []).map(
          ({ key, canonicalName, scientificName }) => ({
            id: key,
            name: canonicalName ?? scientificName
          })
        )
      : species;
  const sourceDb = source ? [source] : undefined;
  const taxonomyGbifIds = taxon ? [taxon.id] : featuredSpecies.map(({ id }) => id);
  const comparedSpeciesIds = species.map(({ id }) => id);
  const filters = {
    taxonomyGbifIds,
    category: category ? [category] : categoryKeys,
    sourceDb,
    page,
    limit: pageSize
  };
  const counts = useQuery({
    queryKey: ['evidence-counts', sourceDb, comparedSpeciesIds],
    staleTime,
    retry: false,
    queryFn: ({ signal }) =>
      Promise.all(
        comparedSpeciesIds.map((id) =>
          Promise.all(
            categoryKeys.map(async (type) => {
              const result = await searchCatalogue(
                {
                  taxonomyGbifIds: [id],
                  category: [type],
                  sourceDb,
                  limit: 1
                },
                signal
              );
              return result.meta.total;
            })
          )
        )
      )
  });
  const results = useQuery({
    queryKey: ['evidence-results', filters],
    staleTime,
    retry: false,
    queryFn: ({ signal }) => searchCatalogue(filters, signal)
  });

  const matched = results.data?.items ?? [];
  const dated = matched.flatMap((dataset) => {
    if (!dataset.temporalStart || !dataset.temporalEnd) return [];
    const start = Number(dataset.temporalStart.slice(0, 4));
    const end = Number(dataset.temporalEnd.slice(0, 4));
    return start > 0 && end >= start ? [{ ...dataset, start, end }] : [];
  });
  const missingDates = matched.length - dated.length;
  const matrix = counts.data ?? [];
  const maxCount = Math.max(1, ...matrix.flat());
  const speciesIndex = species.findIndex(({ id }) => id === taxon?.id);
  const categoryIndex = category ? categoryKeys.indexOf(category) : -1;

  const heatmap: Data = {
    type: 'heatmap',
    x: categoryKeys.map((key) => categories[key]),
    y: species.map(({ name }) => name),
    z: matrix,
    zmin: 0,
    zmax: maxCount,
    // Spread the shades logarithmically while keeping the plotted values as counts.
    colorscale: heatmapColors.map((color, index): [number, string] => [
      index === heatmapColors.length - 1
        ? 1
        : Math.expm1((Math.log1p(maxCount) * index) / (heatmapColors.length - 1)) / maxCount,
      color
    ]),
    texttemplate: '%{z:,d}',
    textfont: { color: '#161616', size: 16 },
    xgap: 4,
    ygap: 4,
    showscale: false,
    hovertemplate: '<i>%{y}</i><br>%{x} · %{z:,d} datasets<extra></extra>'
  };

  // Plotly supports per-bar bases, which the current TypeScript declarations omit.
  const timeline: Data & { base: number[]; width: number } = {
    type: 'bar',
    orientation: 'h',
    y: dated.map(({ id }) => id),
    // Centre each coverage bar on the included calendar years.
    base: dated.map(({ start }) => start - 0.5),
    x: dated.map(({ start, end }) => end - start + 1),
    marker: { color: dated.map((dataset) => sources[dataset.sourceDb].color) },
    width: 0.55,
    hovertext: dated.map(
      (dataset) =>
        `${dataset.title}<br>${sources[dataset.sourceDb].label} · ${dataset.start}–${dataset.end}`
    ),
    hovertemplate: '%{hovertext}<extra></extra>'
  };

  const params = new URLSearchParams();
  params.set('taxonomy', taxonomyGbifIds.join(','));
  params.set('category', category || categoryKeys.join(','));
  if (source) params.set('sourceDb', source);

  return (
    <Grid fullWidth withRowGap className={styles.workspace}>
      <Column sm={4} md={3} lg={5} className={styles.filter}>
        <ComboBox
          id='evidence-species'
          titleText='Species'
          placeholder='Search scientific names'
          items={speciesItems}
          selectedItem={taxon}
          itemToString={(item) => item?.name ?? ''}
          shouldFilterItem={() => true}
          onInputChange={setInput}
          onChange={({ selectedItem }) => {
            setTaxon(selectedItem ?? null);
            setInput('');
            setPage(1);
          }}
        />
        {searchTerm.length >= 2 && debouncedTerm === searchTerm && !speciesItems.length && (
          <p role='status' className={clsx('mt-1 text-xs', styles.description)}>
            {suggestions.isError
              ? 'Could not search GBIF. Try again.'
              : suggestions.isFetching
                ? 'Searching GBIF…'
                : 'No species found.'}
          </p>
        )}
      </Column>
      <Column sm={4} md={3} lg={5} className={styles.filter}>
        <Select
          id='evidence-category'
          labelText='Evidence type'
          value={category}
          onChange={(event) => {
            setCategory(event.target.value as Category | '');
            setPage(1);
          }}
        >
          <SelectItem value='' text='All evidence types' />
          {categoryKeys.map((key) => (
            <SelectItem key={key} value={key} text={categories[key]} />
          ))}
        </Select>
      </Column>
      <Column sm={4} md={2} lg={6} className={styles.filter}>
        <Select
          id='evidence-source'
          labelText='Repository'
          value={source}
          onChange={(event) => {
            setSource(event.target.value as SearchSourceDb | '');
            setPage(1);
          }}
        >
          <SelectItem value='' text='All repositories' />
          {sourceKeys.map((key) => (
            <SelectItem key={key} value={key} text={sources[key].label} />
          ))}
        </Select>
      </Column>

      <Column
        as='section'
        aria-labelledby='evidence-heatmap'
        className='min-w-0'
        sm={4}
        md={8}
        lg={7}
      >
        <Tile className={styles.panel}>
          <h2 id='evidence-heatmap' className='text-xl font-medium'>
            Evidence by species
          </h2>
          <p className={clsx('mt-1 text-sm', styles.description)}>
            Compare featured species and your selection. Select a count to filter the results.
          </p>
          {counts.isPending && (
            <InlineLoading className='mt-4' description='Loading dataset counts' />
          )}
          {counts.isError && (
            <Button kind='ghost' size='sm' onClick={() => counts.refetch()}>
              Could not load counts. Retry
            </Button>
          )}
          {counts.data && (
            <>
              <Plot
                data={[heatmap]}
                layout={{
                  ...chartLayout,
                  height: 232 + (species.length - featuredSpecies.length) * 44,
                  margin: { l: 92, r: 2, t: 36, b: 8 },
                  xaxis: {
                    type: 'category',
                    side: 'top',
                    fixedrange: true,
                    tickfont: { size: 10 }
                  },
                  yaxis: {
                    type: 'category',
                    autorange: 'reversed',
                    fixedrange: true,
                    tickfont: { size: 11 },
                    tickmode: 'array',
                    tickvals: species.map(({ name }) => name),
                    ticktext: species.map(
                      ({ name }) => `<i>${name.replace(/^(\w)\w+ /, '$1. ')}</i>`
                    )
                  },
                  shapes:
                    speciesIndex === -1 && categoryIndex === -1
                      ? []
                      : [
                          {
                            type: 'rect',
                            x0: categoryIndex === -1 ? -0.48 : categoryIndex - 0.48,
                            x1:
                              categoryIndex === -1
                                ? categoryKeys.length - 0.52
                                : categoryIndex + 0.48,
                            y0: speciesIndex === -1 ? -0.48 : speciesIndex - 0.48,
                            y1: speciesIndex === -1 ? species.length - 0.52 : speciesIndex + 0.48,
                            line: { color: '#005d5d', width: 2 }
                          }
                        ]
                }}
                onClick={({ points: [point] }) => {
                  const type = categoryKeys.find((key) => categories[key] === point?.x);
                  const selected = species.find(({ name }) => name === point?.y);
                  if (type && selected) {
                    setCategory(type);
                    setTaxon(selected);
                    setInput('');
                    setPage(1);
                  }
                }}
              />
              <ul className='sr-only' aria-label='Dataset counts by species'>
                {species.map(({ id, name }, row) => (
                  <li key={id}>
                    {name}.{' '}
                    {categoryKeys
                      .map((key, column) => `${categories[key]} ${matrix[row]?.[column]}`)
                      .join(', ')}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Tile>
      </Column>

      <Column
        as='section'
        aria-labelledby='coverage-timeline'
        className='min-w-0'
        sm={4}
        md={8}
        lg={9}
      >
        <Tile className={styles.panel}>
          <h2 id='coverage-timeline' className='text-xl font-medium'>
            Reported coverage
          </h2>
          <p className={clsx('mt-1 text-sm', styles.description)}>
            Reported years for datasets on this page. Select a bar to find its record.
          </p>
          {results.isPending && <InlineLoading className='mt-4' description='Loading coverage' />}
          {results.data &&
            (dated.length > 0 ? (
              <>
                <Plot
                  data={[timeline]}
                  layout={{
                    ...chartLayout,
                    height: Math.max(232, dated.length * 24 + 46),
                    margin: { l: 123, r: 12, t: 12, b: 30 },
                    xaxis: {
                      range: [
                        Math.min(...dated.map(({ start }) => start)) - 1,
                        Math.max(...dated.map(({ end }) => end)) + 1
                      ],
                      nticks: 5,
                      tickformat: 'd',
                      fixedrange: true,
                      gridcolor: '#e0e0e0'
                    },
                    yaxis: {
                      type: 'category',
                      autorange: 'reversed',
                      fixedrange: true,
                      tickmode: 'array',
                      tickvals: dated.map(({ id }) => id),
                      ticktext: dated.map(({ title }) =>
                        title.length > 21 ? `${title.slice(0, 20).trimEnd()}…` : title
                      ),
                      tickfont: { size: 10 }
                    }
                  }}
                  onClick={({ points: [point] }) =>
                    document.getElementById(`evidence-row-${point?.y}`)?.focus()
                  }
                />
                <ul
                  aria-label='Timeline repositories'
                  className='mt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs'
                >
                  {sourceKeys
                    .filter((key) => dated.some((dataset) => dataset.sourceDb === key))
                    .map((key) => (
                      <li key={key} className='flex items-center gap-2'>
                        <span
                          aria-hidden='true'
                          className='h-2.5 w-2.5'
                          style={{ background: sources[key].color }}
                        />
                        {sources[key].label}
                      </li>
                    ))}
                </ul>
              </>
            ) : (
              <p className={clsx('my-6 text-sm', styles.description)}>
                {matched.length
                  ? 'The catalogue has no complete date ranges for these records.'
                  : 'Try a different species, evidence type or repository.'}
              </p>
            ))}
        </Tile>
      </Column>

      <Column
        as='section'
        aria-labelledby='matching-datasets'
        className='min-w-0'
        sm={4}
        md={8}
        lg={16}
      >
        <div className='flex flex-wrap items-center justify-between gap-2 bg-(--cds-layer) px-4 py-3'>
          <div>
            <h2 id='matching-datasets' className='text-xl font-medium'>
              Matching datasets
            </h2>
            {results.data && (
              <p className={clsx('mt-1 text-sm', styles.description)} role='status'>
                {results.data.meta.total.toLocaleString()} matching{' '}
                {results.data.meta.total === 1 ? 'dataset' : 'datasets'}
                {missingDates > 0 &&
                  ` · ${missingDates} on this page without a complete date range`}
              </p>
            )}
          </div>
          <Button
            as={Link}
            href={`/search${params.size ? `?${params}` : ''}`}
            kind='ghost'
            size='sm'
            renderIcon={ArrowRight}
          >
            Open in Find Data
          </Button>
        </div>
        {results.isError && (
          <Button kind='ghost' size='sm' onClick={() => results.refetch()}>
            Could not load datasets. Retry
          </Button>
        )}
        {results.data && (
          <div
            className='overflow-x-auto'
            role='region'
            aria-labelledby='matching-datasets'
            tabIndex={0}
          >
            <Table size='sm' aria-labelledby='matching-datasets'>
              <TableHead>
                <TableRow>
                  <TableHeader scope='col'>Dataset</TableHeader>
                  <TableHeader scope='col'>Evidence type</TableHeader>
                  <TableHeader scope='col'>Repository</TableHeader>
                  <TableHeader scope='col'>Coverage years</TableHeader>
                </TableRow>
              </TableHead>
              <TableBody>
                {matched.map((dataset) => (
                  <TableRow
                    key={dataset.id}
                    id={`evidence-row-${dataset.id}`}
                    tabIndex={-1}
                    className='scroll-mt-20 focus:outline-2 focus:-outline-offset-2 focus:outline-[#005d5d]'
                  >
                    <TableCell>
                      <Link
                        className='text-(--cds-link-primary) hover:underline'
                        href={`/datasets/${dataset.sourceDb}-${encodeURIComponent(dataset.sourceKey)}`}
                        prefetch={false}
                      >
                        {dataset.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      {categories[dataset.category as Category] ?? dataset.category}
                    </TableCell>
                    <TableCell>{sources[dataset.sourceDb].label}</TableCell>
                    <TableCell>
                      {dataset.temporalStart || dataset.temporalEnd
                        ? `${dataset.temporalStart?.slice(0, 4) ?? '…'}–${dataset.temporalEnd?.slice(0, 4) ?? '…'}`
                        : 'Not reported'}
                    </TableCell>
                  </TableRow>
                ))}
                {matched.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>No datasets match these filters.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
        {results.data && results.data.meta.totalPages > 1 && (
          <PaginationNav
            className='mt-4'
            page={page - 1}
            totalItems={Math.min(results.data.meta.totalPages, Math.floor(10_000 / pageSize))}
            itemsShown={4}
            onChange={(index) => setPage(index + 1)}
          />
        )}
      </Column>
      <Column as='section' aria-labelledby='coverage-map' className='min-w-0' sm={4} md={8} lg={16}>
        <Tile className={styles.panel}>
          <h2 id='coverage-map' className='text-xl font-medium'>
            Geographic coverage
          </h2>
          <p className={clsx('mt-1 mb-4 text-sm', styles.description)}>
            Shows locations across all result pages. GBIF contributes occurrence records. Other
            repositories show dataset locations where available.
          </p>
          <CoverageMap
            embedded
            gbifTaxa={species
              .filter(({ id }) => taxonomyGbifIds.includes(id))
              .map(({ id, name }) => ({ key: String(id), name }))}
            categories={filters.category}
            sourceDbs={sourceDb}
          />
        </Tile>
      </Column>
    </Grid>
  );
}
