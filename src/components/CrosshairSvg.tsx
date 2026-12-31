import type { CrosshairConfig, HitmarkerFeedback } from '../game/types';

interface CrosshairSvgProps {
  config: CrosshairConfig;
  dynamicSpreadPx?: number;
  hitmarker?: HitmarkerFeedback;
  size?: number;
}

export function CrosshairSvg({
  config,
  dynamicSpreadPx = 0,
  hitmarker,
  size = 96,
}: CrosshairSvgProps) {
  const half = size / 2;
  const gap = config.gap + (config.dynamic ? dynamicSpreadPx : 0);
  const len = config.length;
  const thick = config.thickness;
  const color = config.color;
  const outlineStroke = config.outline ? 'rgba(8, 10, 14, 0.9)' : 'none';

  const hmActive = Boolean(hitmarker && hitmarker.active && hitmarker.intensity > 0.02);
  const hmCrit = Boolean(hitmarker?.isCrit || hitmarker?.isKill);
  const hmColor = hitmarker?.isCrit ? '#ffd02f' : hitmarker?.isKill ? '#ff3b1f' : '#ffffff';
  const hmScale = hmCrit ? 1.32 : 1.05;
  const hmInner = 5 * hmScale;
  const hmOuter = (hmCrit ? 15 : 12) * hmScale;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="overflow-visible"
    >
      {/* 4 Crisp Crosshair Arms */}
      {/* Top */}
      <rect
        x={half - thick / 2}
        y={half - gap - len}
        width={thick}
        height={len}
        fill={color}
        stroke={outlineStroke}
        strokeWidth={config.outline ? 1.2 : 0}
        paintOrder="stroke fill"
      />
      {/* Bottom */}
      <rect
        x={half - thick / 2}
        y={half + gap}
        width={thick}
        height={len}
        fill={color}
        stroke={outlineStroke}
        strokeWidth={config.outline ? 1.2 : 0}
        paintOrder="stroke fill"
      />
      {/* Left */}
      <rect
        x={half - gap - len}
        y={half - thick / 2}
        width={len}
        height={thick}
        fill={color}
        stroke={outlineStroke}
        strokeWidth={config.outline ? 1.2 : 0}
        paintOrder="stroke fill"
      />
      {/* Right */}
      <rect
        x={half + gap}
        y={half - thick / 2}
        width={len}
        height={thick}
        fill={color}
        stroke={outlineStroke}
        strokeWidth={config.outline ? 1.2 : 0}
        paintOrder="stroke fill"
      />

      {/* Optional Center Dot */}
      {config.dot && (
        <rect
          x={half - Math.max(1.5, thick * 0.6)}
          y={half - Math.max(1.5, thick * 0.6)}
          width={Math.max(3, thick * 1.2)}
          height={Math.max(3, thick * 1.2)}
          fill={color}
          stroke={outlineStroke}
          strokeWidth={config.outline ? 1.2 : 0}
          paintOrder="stroke fill"
        />
      )}

      {/* KovaaK's Crisp Diagonal Hitmarker Flash */}
      {hmActive && (
        <g
          opacity={hitmarker!.intensity}
          stroke={hmColor}
          strokeWidth={hmCrit ? 2.6 : 2.0}
          strokeLinecap="square"
        >
          <line x1={half - hmOuter} y1={half - hmOuter} x2={half - hmInner} y2={half - hmInner} />
          <line x1={half + hmOuter} y1={half - hmOuter} x2={half + hmInner} y2={half - hmInner} />
          <line x1={half - hmOuter} y1={half + hmOuter} x2={half - hmInner} y2={half + hmInner} />
          <line x1={half + hmOuter} y1={half + hmOuter} x2={half + hmInner} y2={half + hmInner} />
        </g>
      )}
    </svg>
  );
}
