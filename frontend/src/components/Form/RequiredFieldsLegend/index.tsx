import RequiredLabel from '@/components/Form/RequiredLabel';

/** The "* Required fields" line under a panel's description and above its first field. */
const RequiredFieldsLegend = () => (
  <p className="required-fields-legend">
    <RequiredLabel>Required fields</RequiredLabel>
  </p>
);

export default RequiredFieldsLegend;
