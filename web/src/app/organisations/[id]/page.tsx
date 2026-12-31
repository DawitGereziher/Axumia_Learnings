import OrganisationView from '@/components/organisations/OrganisationView';

export default async function OrganisationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrganisationView orgId={id} />;
}
