import { test } from '../harness/fixtures';
import { DEMO_APP } from '../harness/profile-matrix';
import { VARIANTS } from '../harness/registry';
import { unmarked, workLink } from './studio-marks-public';

// Public pages carry no Studio marker (Studio v1.1, §5.4.2): Demo's sample, its work page,
// and the sample in every registered composition. Demo's local frame renders the markers, and
// studio-marks-public.spec.ts reads the owner's site.

const DEMO = { type: 'profile', description: 'demo' };

test.use({ appOptions: DEMO_APP });

test(
  "public pages carry no Studio marker or address: Demo's /sample, its work page, and /sample?variant= with a work page for each registered id, in HTML and RSC",
  { annotation: [{ type: 'route', description: '/sample' }, DEMO] },
  async ({ request }) => {
    const sample = await unmarked(request, '/sample');
    await unmarked(request, workLink(sample, '/sample'));
    for (const { manifest } of VARIANTS) {
      const home = await unmarked(request, `/sample?variant=${manifest.id}`);
      await unmarked(request, `${workLink(home, '/sample')}?variant=${manifest.id}`);
    }
  },
);
