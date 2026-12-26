import React from 'react';

interface DishPlaceholderProps {
  label: string;
  className?: string;
}

/**
 * Plain labeled placeholder rendered when no verified matching photo exists
 * for a dish or restaurant cuisine, avoiding misleading food photography.
 */
export const DishPlaceholder: React.FC<DishPlaceholderProps> = ({ label, className = '' }) => (
  <div
    className={`flex items-center justify-center bg-paper p-2 text-center text-ink-muted ${className}`}
    role="img"
    aria-label={label}
  >
    <span className="line-clamp-3 text-[10px] font-medium leading-tight">{label}</span>
  </div>
);
