import type { ButtonHTMLAttributes } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost';
};

export function Button({ variant = 'primary', className = '', ...props }: ButtonProps) {
  const base = 'rounded px-3 py-2 text-sm font-medium transition disabled:opacity-50';
  const styles =
    variant === 'primary'
      ? 'bg-black text-white hover:bg-gray-800'
      : variant === 'danger'
        ? 'text-red-600 hover:text-red-800'
        : 'underline';
  return <button className={`${base} ${styles} ${className}`} {...props} />;
}
