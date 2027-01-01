import { composePages } from '@portfolio/kit/sections';
import { CaseStudyPage } from './case-study';
import { HomePage } from './home';

// Lens: the reader says why they came, and one grid of the record lights the
// path that fits. The reasons are native radios in a form that docks under
// the hero, before a choice and after it; every lit record and the staged
// Keep or Clear are CSS over that form's state (:has), so the page works
// with no script at all, and nothing a choice shows takes room of its own,
// so the record being read stays where it is.

const Lens = composePages({ HomePage, CaseStudyPage });

export default Lens;
