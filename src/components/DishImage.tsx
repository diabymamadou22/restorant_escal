import React, { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';
import type { MenuCategory } from '../types';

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
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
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
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
};
