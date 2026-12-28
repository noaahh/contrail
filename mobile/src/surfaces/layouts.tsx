import { HStack, Image, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { accessibilityHidden, activityBackgroundTint, containerBackground, font, foregroundStyle, frame, lineLimit, minimumScaleFactor, monospacedDigit, multilineTextAlignment, padding, privacySensitive, widgetURL } from '@expo/ui/swift-ui/modifiers';
import { createLiveActivity, createWidget, type LiveActivityEnvironment, type WidgetEnvironment } from 'expo-widgets';
import { UNCONFIGURED, type ActivityProps, type WidgetProps } from './words';

// The SwiftUI side of both. Each function runs alone in the extension: it is compiled to a string,
// so it may use nothing declared outside it but @expo/ui (surfaces.test.ts runs that string).
// Loaded only where the native module exists (index.ts); Expo Go has neither.
export const FindActivity = createLiveActivity<ActivityProps>('FindPlane', (p: ActivityProps, env: LiveActivityEnvironment) => {
  'widget';
  const amber = foregroundStyle('#FFC46B'), ink = foregroundStyle('#F5F3FB'), soft = foregroundStyle('#CDC9E2'), stale = !!env.isStale;
  const name = `${p.home ? 'Home' : 'Here'} · ${p.name}`;
  // It counts down to the opening and stops there; never up.
  const timer = (size: number, width: number) => (
    <Text timerInterval={{ lower: new Date(Math.min(p.from, p.at - 1000)), upper: new Date(p.at) }} countsDown modifiers={[font({ size, weight: 'semibold' }), monospacedDigit(), amber, multilineTextAlignment('trailing'), frame({ width, alignment: 'trailing' }), lineLimit(1)]} />
  );
  const plane = (size: number) => <Image systemName="airplane" size={size} color="#FFC46B" modifiers={[accessibilityHidden()]} />;
  const place = <Image systemName={p.home ? 'house.fill' : 'location.fill'} size={13} color="#FFC46B" />;
  const words = stale ? (
    <VStack alignment="leading" spacing={2}>
      <Text modifiers={[font({ textStyle: 'subheadline' }), ink]}>{`Estimated for ${p.time}`}</Text>
      <Text modifiers={[font({ textStyle: 'footnote' }), soft]}>Open to check</Text>
    </VStack>
  ) : (
    <VStack alignment="leading" spacing={2}>
      <Text modifiers={[font({ textStyle: 'subheadline' }), ink, privacySensitive()]}>{p.where}</Text>
      <Text modifiers={[font({ textStyle: 'footnote' }), soft]}>{`Est. ${p.time} · Open to check`}</Text>
      {p.note ? <Text modifiers={[font({ textStyle: 'footnote' }), soft]}>{p.note}</Text> : null}
    </VStack>
  );
  const title = <Text modifiers={[font({ textStyle: 'headline' }), ink, lineLimit(1), privacySensitive()]}>{stale ? p.name : name}</Text>;
  return {
    banner: (
      <HStack alignment="top" spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#16142B')]}>
        {plane(20)}
        <VStack alignment="leading" spacing={4}>{title}{words}</VStack>
        <Spacer minLength={0} />
        {stale ? null : timer(24, 72)}
      </HStack>
    ),
    compactLeading: stale ? plane(14) : <HStack spacing={4}>{place}<Text modifiers={[font({ textStyle: 'footnote', weight: 'semibold' }), ink]}>{p.short}</Text></HStack>,
    compactTrailing: stale ? <Text modifiers={[font({ size: 14, weight: 'semibold' }), monospacedDigit(), amber]}>{p.time}</Text> : timer(14, 44),
    minimal: stale ? plane(13) : place,
    expandedLeading: <HStack spacing={8} modifiers={[padding({ leading: 4 })]}>{plane(18)}{title}</HStack>,
    expandedTrailing: stale ? null : timer(20, 64),
    expandedBottom: <HStack>{words}<Spacer minLength={0} /></HStack>,
  };
});

export const NextPass = createWidget<WidgetProps>('NextPass', (p: WidgetProps, env: WidgetEnvironment) => {
  'widget';
  const family = env.widgetFamily, color = env.widgetRenderingMode === 'fullColor' || env.widgetRenderingMode == null, pass = p.kind === 'pass';
  // Monochrome on the lock screen and tinted: then the system colours it.
  const tone = (c: string, level: 'primary' | 'secondary') => foregroundStyle(color ? c : { type: 'hierarchical', style: level });
  const ink = tone('#F5F3FB', 'primary'), soft = tone('#CDC9E2', 'secondary'), amber = tone('#FFC46B', 'primary');
  const fit = [lineLimit(1), minimumScaleFactor(0.75)], back = containerBackground('#16142B', 'widget'), link = widgetURL(p.url);
  if (family === 'accessoryInline') return <Text modifiers={[link]}>{p.inline}</Text>;
  if (family === 'accessoryRectangular') {
    return (
      <VStack alignment="leading" spacing={1} modifiers={[frame({ maxWidth: 9999, alignment: 'leading' }), containerBackground('#00000000', 'widget'), link]}>
        <Text modifiers={[font({ textStyle: 'headline' }), ...fit]}>{p.rect}</Text>
        {p.line ? <Text modifiers={[font({ textStyle: 'footnote' }), ...fit]}>{p.line}</Text> : null}
        {p.asOf ? <Text modifiers={[font({ textStyle: 'footnote' }), foregroundStyle({ type: 'hierarchical', style: 'secondary' }), ...fit]}>{p.asOf}</Text> : null}
      </VStack>
    );
  }
  if (!pass) {
    return (
      <VStack alignment="leading" spacing={4} modifiers={[frame({ maxWidth: 9999, maxHeight: 9999, alignment: 'leading' }), back, link]}>
        <Image systemName="airplane" size={18} color="#FFC46B" modifiers={[accessibilityHidden()]} />
        <Text modifiers={[font({ textStyle: 'headline' }), ink, minimumScaleFactor(0.8)]}>{p.title}</Text>
        {p.line ? <Text modifiers={[font({ textStyle: 'footnote' }), soft]}>{p.line}</Text> : null}
      </VStack>
    );
  }
  const wide = family === 'systemMedium';
  const left = (
    <VStack alignment="leading" spacing={3}>
      <Text modifiers={[font({ textStyle: 'footnote' }), soft, ...fit]}>{p.title}</Text>
      <Text modifiers={[font({ size: 28, weight: 'semibold' }), monospacedDigit(), amber, lineLimit(1), minimumScaleFactor(0.55)]}>{p.time}</Text>
      <Text modifiers={[font({ textStyle: 'headline' }), ink, ...fit]}>{p.line}</Text>
      {wide ? null : <Text modifiers={[font({ textStyle: 'subheadline' }), ink, ...fit]}>{p.short}</Text>}
      <Spacer minLength={0} />
      <Text modifiers={[font({ textStyle: 'caption' }), soft, ...fit]}>{p.asOf}</Text>
    </VStack>
  );
  if (!wide) return <HStack modifiers={[back, link]}>{left}<Spacer minLength={0} /></HStack>;
  return (
    <HStack alignment="top" spacing={16} modifiers={[back, link]}>
      {left}
      <Spacer minLength={0} />
      <VStack alignment="trailing" spacing={4}>
        <Text modifiers={[font({ textStyle: 'subheadline' }), ink, multilineTextAlignment('trailing')]}>{p.where}</Text>
        {p.route ? <Text modifiers={[font({ textStyle: 'subheadline' }), soft, multilineTextAlignment('trailing')]}>{p.route}</Text> : null}
      </VStack>
    </HStack>
  );
}, UNCONFIGURED);
