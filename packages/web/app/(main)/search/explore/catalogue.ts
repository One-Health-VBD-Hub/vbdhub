import type { SearchCategory, SearchSourceDb } from '@/types/search';

// GBIF backbone keys used by Find Data's taxonomy filter.
export const featuredSpecies = [
  { id: 2182588, name: 'Ixodes ricinus' },
  { id: 2183432, name: 'Dermacentor reticulatus' },
  { id: 1652991, name: 'Culex pipiens' },
  { id: 1652274, name: 'Aedes vexans' }
];

export const categories = {
  occurrence: 'Occurrence',
  abundance: 'Abundance',
  traits: 'Traits',
  epidemiology: 'Epidemiology'
} satisfies Partial<Record<SearchCategory, string>>;

export const sources = {
  gbif: { label: 'GBIF', color: '#005d5d' },
  vecdyn: { label: 'VecDyn', color: '#0043ce' },
  vectraits: { label: 'VecTraits', color: '#6929c4' },
  hub: { label: 'VBD Hub', color: '#9f1853' },
  proteomexchange: { label: 'ProteomeXchange', color: '#8a3800' }
} satisfies Record<SearchSourceDb, { label: string; color: string }>;
