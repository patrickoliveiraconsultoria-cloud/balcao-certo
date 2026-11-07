"use client";

import { animate } from "framer-motion";
import { useEffect, useRef, useState } from "react";

/** Conta de 0 até o valor final — dá vida ao número sem fazer a UI piscar a cada refresh. */
export function AnimatedNumber({ value, format }: { value: number; format: (n: number) => string }) {
  const [display, setDisplay] = useState(0);
  const prevValue = useRef(0);

  useEffect(() => {
    const controls = animate(prevValue.current, value, {
      duration: 0.6,
      ease: "easeOut",
      onUpdate: setDisplay,
    });
    prevValue.current = value;
    return () => controls.stop();
  }, [value]);

  return <>{format(display)}</>;
}
