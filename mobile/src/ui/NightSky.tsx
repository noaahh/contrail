import { Canvas, Circle, LinearGradient, Path, Rect, Skia, vec } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';

// The sky before there is one to show: faint stars over a made up ridge. Only on Connect.
export function NightSky() {
  const { width, height } = useWindowDimensions();
  const { stars, hills } = useMemo(() => {
    let s = 83;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647, base = height * 0.8;
    const stars = Array.from({ length: 150 }, () => { const y = r() * base; return { x: r() * width, y, r: 0.3 + r() * 0.7, a: r() * 0.8 * (1 - y / base) }; });
    const hills = [0, 1, 2, 3].map((k) => {
      const p = Skia.PathBuilder.Make().moveTo(0, height);
      let z = 0;
      for (let x = 0; x <= width + 3; x += 3) { z = 0.87 * z + 3 * r() - 1.5; p.lineTo(x, base + 22 * k + 13 * Math.sin(x / 47 + k * 2) + 7 * Math.cos(x / 23 + k) + z); }
      return p.lineTo(width + 3, height).close().build();
    });
    return { stars, hills };
  }, [width, height]);
  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Rect x={0} y={0} width={width} height={height}><LinearGradient start={vec(0, 0)} end={vec(0, height * 0.83)} colors={['#030711', '#0b1429', '#15223a', '#262c48']} positions={[0, 0.52, 0.85, 1]} /></Rect>
      {stars.map((p, i) => <Circle key={i} cx={p.x} cy={p.y} r={p.r} color="white" opacity={p.a} />)}
      {hills.map((p, i) => <Path key={i} path={p} color={['#1c2336', '#151c2c', '#0f1625', '#090e1b'][i]} />)}
    </Canvas>
  );
}
