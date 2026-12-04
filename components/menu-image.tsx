"use client";

import Image from "next/image";
import { useState } from "react";

export function MenuImage({ src, sizes }: { src: string | null; sizes: string }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);
  if (!src || src === failedSource) {
    return <span aria-hidden="true" className="flex h-full w-full items-center justify-center menu-placeholder text-3xl">☕</span>;
  }

  return <Image src={src} alt="" fill sizes={sizes} className="object-cover" onError={() => setFailedSource(src)} />;
}
