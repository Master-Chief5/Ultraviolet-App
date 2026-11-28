import { Page, PageSection, Glass } from '@/ui';

/** Placeholder — replaced by the real screen. */
export default function WelcomePage() {
  return (
    <Page eyebrow="Selah" title="Welcome">
      <PageSection>
        <Glass pad={24}>
          <p className="muted">This screen is being built.</p>
        </Glass>
      </PageSection>
    </Page>
  );
}
