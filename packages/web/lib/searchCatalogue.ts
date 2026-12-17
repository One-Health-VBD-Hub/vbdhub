import type { SearchRequestBody, SearchResults } from '@/types/search';

export async function searchCatalogue(
  body: SearchRequestBody,
  signal?: AbortSignal
): Promise<SearchResults> {
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/search-new`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  if (!response.ok) throw new Error(`Catalogue search failed (${response.status})`);
  return response.json();
}
