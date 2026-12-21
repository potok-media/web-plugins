// Explicit test-user decision. Never grant a new permission just because
// a bundle requested it.
export const reviewedPermissions = [
  'storage', 'http-proxy', 'http-direct', 'ui-notifications', 'navigation',
  'custom-css', 'playback', 'slots', 'streams', 'timers',
];
