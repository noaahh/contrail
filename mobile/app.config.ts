import type { ExpoConfig } from 'expo/config';

// A free Apple ID needs a bundle identifier nobody else uses, so all signing comes from the
// environment (see README.md). CONTRAIL_EXTENSIONS=0 leaves the widgets and the Live Activity out,
// for a team that cannot sign them; the app then never mentions them.
const env = process.env;
const bundleIdentifier = env.CONTRAIL_BUNDLE_ID || 'app.contrail.mobile';
const groupIdentifier = env.CONTRAIL_APP_GROUP || `group.${bundleIdentifier}`;
const extensions = env.CONTRAIL_EXTENSIONS !== '0';

const MOTION = 'Contrail uses motion to follow where you point your phone.';
const LOCATION = 'Contrail uses your location to find true north. Your sky stays set to home.';

const config: ExpoConfig = {
  name: 'Contrail',
  slug: 'contrail',
  version: '1.0.0',
  scheme: 'contrail',
  platforms: ['ios', 'web'], // web only for the screenshots, see README.md
  orientation: 'portrait',
  userInterfaceStyle: 'dark',
  backgroundColor: '#05070D',
  icon: './assets/icon.png',
  ios: {
    bundleIdentifier,
    appleTeamId: env.CONTRAIL_APPLE_TEAM_ID || undefined,
    supportsTablet: false,
    infoPlist: {
      NSMotionUsageDescription: MOTION,
      NSLocationWhenInUseUsageDescription: LOCATION,
      NSLocationDefaultAccuracyReduced: true, // true north needs no precise position
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  extra: {
    extensions,
    ...(env.EAS_PROJECT_ID && { eas: { projectId: env.EAS_PROJECT_ID } }),
  },
  plugins: [
    ['expo-font', {
      fonts: [
        'node_modules/@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf',
        'node_modules/@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf',
        'node_modules/@expo-google-fonts/space-grotesk/600SemiBold/SpaceGrotesk_600SemiBold.ttf',
      ],
    }],
    ['expo-location', {
      locationWhenInUsePermission: LOCATION,
      locationAlwaysPermission: false,
      locationAlwaysAndWhenInUsePermission: false,
      motionUsagePermission: MOTION,
    }],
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
