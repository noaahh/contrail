import type { ExpoConfig } from 'expo/config';

// A free Apple ID needs a bundle identifier nobody else uses, so all signing comes from the
// environment (see README.md). CONTRAIL_EXTENSIONS=0 leaves the widgets and the Live Activity out,
// for a team that cannot sign them; the app then never mentions them.
const env = process.env;
const bundleIdentifier = env.CONTRAIL_BUNDLE_ID || 'app.contrail.mobile';
const groupIdentifier = env.CONTRAIL_APP_GROUP || `group.${bundleIdentifier}`;
const extensions = env.CONTRAIL_EXTENSIONS !== '0';

const MOTION = 'Contrail uses motion to follow where you point your phone.';
const LOCATION = 'Contrail uses your position to show nearby planes. Far from home it sends coordinates to your own server while you look.';

const config: ExpoConfig = {
  name: 'Contrail',
  slug: 'contrail',
  version: '1.0.0',
  scheme: 'contrail',
  platforms: ['ios', 'web'], // web only for the screenshots, see README.md
  orientation: 'portrait',
  userInterfaceStyle: 'dark',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier,
    appleTeamId: env.CONTRAIL_APPLE_TEAM_ID || undefined,
    supportsTablet: false,
    infoPlist: {
      NSMotionUsageDescription: MOTION,
      NSLocationWhenInUseUsageDescription: LOCATION,
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  // Only for a preview in Expo Go through EAS Update, which goes by the SDK's version.
  ...(env.EAS_PROJECT_ID && { runtimeVersion: { policy: 'sdkVersion' as const }, updates: { url: `https://u.expo.dev/${env.EAS_PROJECT_ID}` } }),
  extra: {
    extensions,
    ...(env.EAS_PROJECT_ID && { eas: { projectId: env.EAS_PROJECT_ID } }),
  },
  plugins: [
    ['expo-location', {
      locationWhenInUsePermission: LOCATION,
      locationAlwaysPermission: false,
      locationAlwaysAndWhenInUsePermission: false,
      motionUsagePermission: MOTION,
      locationFullAccuracyPermission: false, // never asked for: an approximate position is taken as one
    }],
    '@maplibre/maplibre-react-native',
    'expo-asset',
    'expo-sqlite',
    ...(extensions ? [['expo-widgets', {
      groupIdentifier,
      widgets: [
        {
          name: 'NextPass', displayName: 'Next at home', description: 'The next plane worth looking up for.',
          ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'accessoryRectangular', 'accessoryInline'] },
        },
      ],
    }] as [string, unknown]] : []),
  ],
};

export default config;
