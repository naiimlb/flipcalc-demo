import Link from "next/link";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type LucideIcon } from "./Icon";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

const BASE =
  "inline-flex min-h-control select-none items-center justify-center gap-2 rounded-control px-4 text-body font-medium transition-colors duration-[var(--dur-fast)] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50";
const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:brightness-110",
  secondary: "border border-hairline-strong bg-surface text-fg hover:bg-surface-2",
  ghost: "text-muted hover:bg-surface-2 hover:text-fg",
  danger: "border border-danger/40 bg-transparent text-danger hover:bg-danger/10",
};

/** Classes d'un bouton (pour un lien ou tout autre élément). */
export const buttonClass = (variant: ButtonVariant = "secondary", full = false) => `${BASE} ${VARIANT[variant]}${full ? " w-full" : ""}`;

type Common = { variant?: ButtonVariant; full?: boolean; icon?: LucideIcon; children?: ReactNode };

export function Button({ variant = "secondary", full, icon, children, className = "", type = "button", ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={`${buttonClass(variant, full)} ${className}`} {...rest}>
      {icon && <Icon icon={icon} />}
      {children}
    </button>
  );
}

export function ButtonLink({ variant = "secondary", full, icon, children, className = "", href, ...rest }: Common & { href: string } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  return (
    <Link href={href} className={`${buttonClass(variant, full)} ${className}`} {...rest}>
      {icon && <Icon icon={icon} />}
      {children}
    </Link>
  );
}

/** Bouton carré avec une icône seule (le libellé accessible est obligatoire). */
export function IconButton({ icon, label, className = "", type = "button", ...rest }: { icon: LucideIcon; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex size-[var(--control-h)] shrink-0 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50 ${className}`}
      {...rest}
    >
      <Icon icon={icon} size={20} />
    </button>
  );
}

/** Lien carré avec une icône seule (même aspect qu'un IconButton). */
export function IconLink({ icon, label, href, className = "" }: { icon: LucideIcon; label: string; href: string; className?: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className={`inline-flex size-[var(--control-h)] shrink-0 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface-2 hover:text-fg ${className}`}
    >
      <Icon icon={icon} size={20} />
    </Link>
  );
}
