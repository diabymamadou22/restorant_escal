import React, { useEffect, useState } from 'react';
import { getDoc } from 'firebase/firestore';
import { UtensilsCrossed } from 'lucide-react';
import type { MenuCategory } from '../types';
import { resolveLegacyDishImageUrl } from '../lib/constants';
import { tenantDoc } from '../lib/tenant';
import { useTenantId } from '../lib/TenantContext';
import {
  extractDishImageId,
  getCachedDishImage,
  isDishImageRef,
  setCachedDishImage,
} from '../lib/imageUtils';

interface DishImageProps {
  src?: string;
  alt: string;
  category?: MenuCategory;
  className?: string;
}

const FALLBACK_GRADIENTS: Record<string, string> = {
  Burgers: 'from-[#ECFDF5] to-[#D1FAE5]',
  Plats: 'from-[#F1F5F9] to-[#E2E8F0]',
  Pizzas: 'from-[#FFFBEB] to-[#FEF3C7]',
  Bowls: 'from-[#F0FDF4] to-[#DCFCE7]',
  Desserts: 'from-[#F8FAFC] to-[#E2E8F0]',
  Boissons: 'from-[#F0F9FF] to-[#E0F2FE]',
};

export const DishImage: React.FC<DishImageProps> = ({ src, alt, category = 'Plats', className = '' }) => {
  const tenantId = useTenantId();
  const [failed, setFailed] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() => {
    if (!src) return undefined;
    if (isDishImageRef(src)) {
      return getCachedDishImage(extractDishImageId(src), tenantId);
    }
    return resolveLegacyDishImageUrl(src);
  });

  useEffect(() => {
    setFailed(false);
    if (!src) {
      setResolvedSrc(undefined);
      return;
    }

    if (!isDishImageRef(src)) {
      setResolvedSrc(resolveLegacyDishImageUrl(src));
      return;
    }

    const imageId = extractDishImageId(src);
    if (!imageId) {
      setResolvedSrc(undefined);
      setFailed(true);
      return;
    }

    const cached = getCachedDishImage(imageId, tenantId);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }

    let active = true;
    getDoc(tenantDoc(tenantId, 'menuImages', imageId))
      .then((snap) => {
        if (!active) return;
        const dataUrl = snap.exists() ? (snap.data()?.dataUrl as string | undefined) : undefined;
        if (dataUrl) {
          setCachedDishImage(imageId, dataUrl, tenantId);
          setResolvedSrc(dataUrl);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
    };
  }, [src, tenantId]);

  if (!src || failed || !resolvedSrc) {
    const gradient = FALLBACK_GRADIENTS[category] || FALLBACK_GRADIENTS.Plats;
    return (
      <div
        className={`bg-gradient-to-br ${gradient} flex flex-col items-center justify-center text-[#64748B] select-none ${className}`}
        aria-label={alt}
      >
        <UtensilsCrossed className="w-6 h-6 opacity-50 mb-1" />
        <span className="text-[11px] font-medium tracking-tight opacity-75">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
};
