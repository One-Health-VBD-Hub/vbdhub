import type { Metadata } from 'next';
import Link from 'next/link';
import { Breadcrumb, BreadcrumbItem } from '@carbon/react';
import Heading from '@/components/Heading';
import EvidenceExplorer from './EvidenceExplorer';

export const metadata: Metadata = {
  title: 'Vector Evidence Explorer - VBD Hub',
  description:
    'Explore dataset counts and reported coverage by species in VBD Hub.',
  alternates: { canonical: '/search/explore' }
};

export default function ExplorePage() {
  return (
    <main id='main-content' className='-mx-4 mt-20 max-w-6xl sm:mx-auto sm:mt-24'>
      <header className='mb-6 px-4 sm:px-0'>
        <Breadcrumb noTrailingSlash>
          <BreadcrumbItem>
            <Link href='/search'>Find Data</Link>
          </BreadcrumbItem>
          <BreadcrumbItem isCurrentPage>Evidence Explorer</BreadcrumbItem>
        </Breadcrumb>
        <div className='mt-5'>
          <Heading link={false}>Vector Evidence Explorer</Heading>
        </div>
      </header>
      <EvidenceExplorer />
    </main>
  );
}
