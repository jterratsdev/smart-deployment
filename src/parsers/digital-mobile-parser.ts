type Check = (value: unknown) => boolean;

const string: Check = (value) => typeof value === 'string';
const boolean: Check = (value) => typeof value === 'boolean';
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
const shape =
  (checks: Readonly<Record<string, Check>>): Check =>
  (value) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const fields = value as Record<string, unknown>;
    return (
      Object.keys(fields).every((key) => Object.hasOwn(checks, key)) &&
      Object.entries(checks).every(([key, check]) => check(fields[key]))
    );
  };
const localUrl: Check = (value) => typeof value === 'string' && value.startsWith('/') && !value.startsWith('//');
const appVersion = shape({
  url: (value) => typeof value === 'string' && value.startsWith('https://'),
  version: string,
});
const menuItem = shape({
  name: string,
  targetUrl: localUrl,
  iconDetails: shape({
    source: shape({
      type: (value) => value === 'salesforceAsset',
      salesforceAssetName: (value) => typeof value === 'string' && /^slds-icon:[A-Za-z][\w-]*$/.test(value),
    }),
  }),
});
const body = shape({
  nativeTabMenu: shape({
    branding: shape({ iconTintColor: string, iconTintColorUnselected: string, barTintColor: string }),
    menuItems: (value) => Array.isArray(value) && value.every(menuItem),
  }),
  nativeMobileNavConfig: shape({
    global: shape({ showHamburgerMenu: boolean }),
    ios: shape({ showBackButton: boolean, showHamburgerMenuWithBackButton: boolean }),
  }),
  mobilePublisherAppUpdateConfig: shape({
    enableAppUpdate: boolean,
    forceAppUpdate: boolean,
    minVersion: shape({ ios: appVersion, android: appVersion }),
  }),
});

/** Local navigation edges remain mandatory; native validation checks scalar settings and platform icons. */
export function supportsNativeDigitalMobile(descriptorJson: string, contentJson: string): boolean {
  const type: Check = (value) => value === 'sfdc_cms__mobilePublisherConfig';
  return (
    shape({ apiName: string, type, path: string, parent: optional((value) => value === '') })(
      JSON.parse(descriptorJson)
    ) && shape({ type, title: string, urlName: optional(string), contentBody: body })(JSON.parse(contentJson))
  );
}
