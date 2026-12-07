import { ArrowLeft } from '@carbon/icons-react';
import { Link, type To } from 'react-router';

import './index.scss';

type DetailBreadcrumbProps = {
  label: string;
  to: To;
  state?: unknown;
};

/** A record page's way back to its one ancestor, as LEXIS names it: "Back to Invoice search". */
const DetailBreadcrumb = ({ label, to, state }: DetailBreadcrumbProps) => (
  <Link className="back-link" to={to} state={state}>
    <ArrowLeft size={16} aria-hidden="true" />
    Back to {label}
  </Link>
);

export default DetailBreadcrumb;
