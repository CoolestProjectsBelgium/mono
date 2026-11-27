import React, { useEffect, useRef, useState } from 'react';

interface ScaledHtmlFrameProps {
  /** Complete HTML document (slide or certificate) to show. */
  html: string;
  /** The document's own layout size in CSS pixels; it is scaled to fit the available width. */
  width: number;
  height: number;
  title: string;
  /** Upper bound for the displayed width, in CSS pixels. */
  maxWidth?: number;
}

/**
 * Shows a server-built HTML document the way the device or printer will see
 * it: laid out at its real size, then scaled down to the container width.
 *
 * The documents come from admin-authored Handlebars templates compiled with
 * `noEscape`, so the iframe is fully sandboxed (`sandbox=""`): no scripts,
 * no forms, and a unique origin that cannot reach the AdminJS session.
 */
export const ScaledHtmlFrame: React.FC<ScaledHtmlFrameProps> = ({
  html,
  width,
  height,
  title,
  maxWidth,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return undefined;
    }
    const update = () => setScale(container.clientWidth / width);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        maxWidth: maxWidth ? `${maxWidth}px` : undefined,
        height: `${height * scale}px`,
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      <iframe
        title={title}
        sandbox=""
        srcDoc={html}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          border: 0,
          transform: `scale(${scale})`,
          transformOrigin: 'top left',
          position: 'absolute',
          top: 0,
          left: 0,
        }}
      />
    </div>
  );
};

export default ScaledHtmlFrame;
